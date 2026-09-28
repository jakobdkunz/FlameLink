import * as rv from "./_returnValidators";
import { exportFactsPageResult, exportPageResult, getSectionExportFactsPage, getSectionExportPage } from "./_export";
import { MAX_POLL_ANSWERS, MAX_SECTION_INSTRUCTORS, MAX_WORD_CLOUD_ANSWERS, takeRequired } from "./_bounded";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { getEasternDayBounds } from "./_tz";
import {
  LtiLaunchClaimsSchema,
  normalizeLtiRole,
  resolveCourseContext,
  resolveNamesAndRolesService,
} from "../../packages/lti-core/src/claims";
import {
  assertIdentityEmailMatchesUser,
  findUserByEmail,
  getUserByIdentityLink,
  normalizeEmail,
  readCanvasToolPlatformGuid,
  resolveCanvasInstitutionKey,
  upsertIdentityLink,
} from "./_identity";
import { nameUpdate } from "./_identityPolicy";
import { checkAndIncrementRateLimit } from "./_rateLimit";
import { requireCanvasSessionForSection, requireGatewaySessionForSection } from "./_canvasAuth";
import {
  checkInStudentWithAttendanceCode,
  getAttendanceStatusForSection,
  resetAttendanceForSection,
  setAttendancePausedForSection,
  startOrRotateAttendanceForSection,
} from "./_attendanceCore";
import {
  adjustActiveEnrollmentCount,
  adjustLiveAttendanceCountersForEnrollmentChange,
  getActiveEnrollmentCount,
  refreshActiveEnrollmentCount,
} from "./_attendanceAggregates";
import {
  computeAbsenceTotalsForStudents,
  getActiveClassDaysForSection,
  getAttendanceSummaryRows,
  invalidateAttendanceSummary,
  resolveAttendanceCell,
  warmAttendanceSummaryRows,
} from "./_attendanceSummaries";
import { updateManualAttendanceForClassDay } from "./_manualAttendance";
import { getHistoryRosterIndex, getHistoryRosterPage } from "./_historyRoster";
import {
  closeActivitySession,
  heartbeatActivitySession,
  startBiblePassageSession,
  startPollSession,
  startWordCloudSession,
  submitPollAnswer,
  submitWordCloudAnswer,
  togglePollResultsForSession,
  updateBiblePassageSession,
} from "./_activities";

function env(name: string) {
  const value = process.env[name];
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return undefined;
}

function base64UrlToBytes(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  const binary = atob(`${padded}${"=".repeat(padLength)}`);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function base64UrlToString(value: string) {
  return new TextDecoder().decode(base64UrlToBytes(value));
}

async function verifyJwtWithJwks(idToken: string, jwksUrl: string) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid LTI token");
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = JSON.parse(base64UrlToString(encodedHeader)) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported LTI token algorithm");
  }

  const jwksResponse = await fetch(jwksUrl, { method: "GET" });
  if (!jwksResponse.ok) {
    throw new Error("Unable to fetch Canvas signing keys");
  }
  const jwks = (await jwksResponse.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid);
  if (!jwk) {
    throw new Error("Canvas signing key not found");
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Crypto unavailable in Convex runtime");
  }
  const publicKey = await subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const verified = await subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    base64UrlToBytes(encodedSignature),
    new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
  );
  if (!verified) {
    throw new Error("Invalid LTI token signature");
  }

  return JSON.parse(base64UrlToString(encodedPayload)) as Record<string, unknown>;
}

async function verifyGatewayLaunchProof(idToken: string, signedAt: number, proof: string) {
  const secret = env("LTI_GATEWAY_SESSION_SECRET");
  if (!secret || !Number.isSafeInteger(signedAt) || Math.abs(Date.now() - signedAt) > 60_000) {
    throw new Error("Canvas gateway proof is missing or expired");
  }
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "HMAC", key, base64UrlToBytes(proof),
    new TextEncoder().encode(`canvas-launch:v1:${signedAt}:${idToken}`),
  );
  if (!valid) throw new Error("Invalid Canvas gateway proof");
}

function approvedCanvasDeployments() {
  return (env("LTI_ALLOWED_DEPLOYMENT_IDS") ?? "").split(",").map(id => id.trim()).filter(Boolean);
}

function splitDisplayName(displayName: string) {
  const clean = displayName.trim();
  if (!clean) return { firstName: "", lastName: "" };
  const parts = clean.split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "" };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

async function ensureCanvasEmailAvailableForUser(
  ctx: MutationCtx,
  email: string,
  userId: Id<"users">
) {
  const userWithEmail = await findUserByEmail(ctx, email);
  if (userWithEmail && userWithEmail._id !== userId) {
    throw new Error("Canvas email is already linked to a different user account");
  }
}

async function upsertCanvasUser(
  ctx: MutationCtx,
  claims: {
    iss: string;
    sub: string;
    email?: string;
    name?: string;
    given_name?: string;
    family_name?: string;
  },
  role: "TEACHER" | "STUDENT",
  params: {
    institutionKey: string;
    deploymentId?: string;
    courseId?: string;
  }
): Promise<Doc<"users">> {
  const tokenIdentifier = `canvas:${claims.iss}:${claims.sub}`;
  const email = normalizeEmail(claims.email);
  if (!email) {
    throw new Error(
      "Canvas did not provide an email address. Set the LTI privacy level to Public and ensure Canvas users have primary email addresses."
    );
  }
  const givenName = claims.given_name?.trim();
  const familyName = claims.family_name?.trim();
  const displayName = claims.name?.trim() || [givenName, familyName].filter(Boolean).join(" ");
  const { firstName: fallbackFirstName, lastName: fallbackLastName } = splitDisplayName(displayName);
  const firstName = givenName || fallbackFirstName;
  const lastName = familyName || fallbackLastName;

  let user: Doc<"users"> | null = null;
  let matchedByCanvasIdentity = false;
  const existingLink = await getUserByIdentityLink(ctx, "canvas", claims.iss, claims.sub);
  if (existingLink) {
    user = existingLink.user;
    matchedByCanvasIdentity = true;
  }

  if (!user) {
    user = await findUserByEmail(ctx, email);
  }

  if (!user) {
    user = await ctx.db
      .query("users")
      .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenIdentifier))
      .first();
    if (user) {
      matchedByCanvasIdentity = true;
    }
  }

  if (!user) {
    const id = await ctx.db.insert("users", {
      email,
      firstName: "",
      lastName: "",
      ...nameUpdate({ firstName: "", lastName: "" }, { firstName, lastName, source: "canvas" }),
      role,
      tokenIdentifier,
    });
    const created = await ctx.db.get(id);
    if (!created) {
      throw new Error("Failed to create Canvas user");
    }
    await upsertIdentityLink(ctx, created._id, {
      provider: "canvas",
      institutionKey: params.institutionKey,
      issuer: claims.iss,
      subject: claims.sub,
      email,
      emailVerified: true,
      canvasDeploymentId: params.deploymentId,
      canvasCourseId: params.courseId,
    });
    return created;
  }

  const patch: Partial<Omit<Doc<"users">, "_id">> = {};
  if (matchedByCanvasIdentity && user.email !== email) {
    await ensureCanvasEmailAvailableForUser(ctx, email, user._id);
  } else {
    assertIdentityEmailMatchesUser(user, email);
  }
  if (user.tokenIdentifier !== tokenIdentifier) patch.tokenIdentifier = tokenIdentifier;
  if (email && user.email !== email) patch.email = email;
  Object.assign(patch, nameUpdate(user, { firstName, lastName, source: "canvas" }));
  if (role === "TEACHER" && user.role !== "TEACHER") patch.role = "TEACHER";
  if (role === "STUDENT" && user.role !== "STUDENT" && user.role !== "TEACHER") patch.role = "STUDENT";
  if (Object.keys(patch).length > 0) {
    await ctx.db.patch(user._id, patch);
    user = (await ctx.db.get(user._id)) ?? user;
  }
  await upsertIdentityLink(ctx, user._id, {
    provider: "canvas",
    institutionKey: params.institutionKey,
    issuer: claims.iss,
    subject: claims.sub,
    email,
    emailVerified: true,
    canvasDeploymentId: params.deploymentId,
    canvasCourseId: params.courseId,
  });
  return user;
}

async function ensureSectionInstructor(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  instructorId: Id<"users">,
  source: "canvas" | "manual" = "canvas"
) {
  const existing = await ctx.db
    .query("sectionInstructors")
    .withIndex("by_section_instructor", (q) =>
      q.eq("sectionId", sectionId).eq("instructorId", instructorId)
  )
    .first();
  if (existing) {
    const patch: Partial<Pick<Doc<"sectionInstructors">, "removedAt" | "source">> = {};
    if (existing.removedAt !== undefined) {
      patch.removedAt = undefined;
    }
    if (existing.source !== source) {
      patch.source = source;
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch(existing._id, patch);
    }
    return existing._id;
  }
  return await ctx.db.insert("sectionInstructors", {
    sectionId,
    instructorId,
    createdAt: Date.now(),
    source,
  });
}

async function ensureCanvasPlaceholderInstructor(
  ctx: MutationCtx,
  institutionKey: string,
  courseId: string,
  courseTitle: string
): Promise<Doc<"users">> {
  const tokenIdentifier = `canvas-system:${institutionKey}:${courseId}`;
  const existing = await ctx.db
    .query("users")
    .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenIdentifier))
    .first();
  if (existing) return existing;

  const id = await ctx.db.insert("users", {
    email: `canvas-course-${courseId}@flamelink.local`,
    firstName: "Canvas",
    lastName: "Course Owner",
    role: "TEACHER",
    institutionKey,
    tokenIdentifier,
  });
  const created = await ctx.db.get(id);
  if (!created) {
    throw new Error(`Failed to create placeholder instructor for ${courseTitle}`);
  }
  return created;
}

async function softRemoveSectionInstructor(ctx: MutationCtx, sectionId: Id<"sections">, instructorId: Id<"users">) {
  const existing = await ctx.db
    .query("sectionInstructors")
    .withIndex("by_section_instructor", (q) =>
      q.eq("sectionId", sectionId).eq("instructorId", instructorId)
    )
    .first();
  if (!existing || existing.removedAt !== undefined) return;
  await ctx.db.patch(existing._id, { removedAt: Date.now() });
}

async function ensureEnrollment(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">
) {
  const existing = await ctx.db
    .query("enrollments")
    .withIndex("by_section_student", (q) =>
      q.eq("sectionId", sectionId).eq("studentId", studentId)
    )
    .first();
  if (existing) {
    if (existing.removedAt !== undefined) {
      await ctx.db.patch(existing._id, { removedAt: undefined });
      await adjustActiveEnrollmentCount(ctx, sectionId, 1);
      await adjustLiveAttendanceCountersForEnrollmentChange(ctx, sectionId, studentId, 1);
      await invalidateAttendanceSummary(ctx, sectionId, studentId);
    }
    return existing._id;
  }
  const enrollmentId = await ctx.db.insert("enrollments", {
    sectionId,
    studentId,
    createdAt: Date.now(),
  });
  await adjustActiveEnrollmentCount(ctx, sectionId, 1);
  await adjustLiveAttendanceCountersForEnrollmentChange(ctx, sectionId, studentId, 1);
  return enrollmentId;
}

function isCanvasPlaceholderInstructor(user: Doc<"users"> | null) {
  return user?.tokenIdentifier?.startsWith("canvas-system:") ?? false;
}

async function softRemoveEnrollment(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">
) {
  const existing = await ctx.db
    .query("enrollments")
    .withIndex("by_section_student", (q) =>
      q.eq("sectionId", sectionId).eq("studentId", studentId)
    )
    .first();
  if (!existing || existing.removedAt !== undefined) return;
  await ctx.db.patch(existing._id, { removedAt: Date.now() });
  await adjustActiveEnrollmentCount(ctx, sectionId, -1);
  await adjustLiveAttendanceCountersForEnrollmentChange(ctx, sectionId, studentId, -1);
  await invalidateAttendanceSummary(ctx, sectionId, studentId);
}

async function getSectionInstructorSnapshot(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">,
  options: { includeStudents: boolean }
) {
  const section = await ctx.db.get(sectionId);
  if (!section) return null;

  const activeInstructorRows = options.includeStudents
    ? await takeRequired(ctx.db
        .query("sectionInstructors")
        .withIndex("by_section_removedAt", (q) =>
          q.eq("sectionId", sectionId).eq("removedAt", undefined)
        ), MAX_SECTION_INSTRUCTORS, "Canvas section instructors")
    : [];
  const activeInstructorIds = options.includeStudents
    ? Array.from(
        new Set([
          section.teacherId,
          ...activeInstructorRows.map((row) => row.instructorId),
        ])
      )
    : [];
  const instructorDocs = (await Promise.all(activeInstructorIds.map((id) => ctx.db.get(id)))).filter(
    Boolean
  ) as Array<Doc<"users">>;
  const instructors = instructorDocs.map((doc) => ({
    id: doc._id,
    firstName: doc.firstName,
    lastName: doc.lastName,
    email: doc.email,
    isPrimary: doc._id === section.teacherId,
  }));

  const enrollments = options.includeStudents
    ? await ctx.db
        .query("enrollments")
        .withIndex("by_section_removedAt", (q) =>
          q.eq("sectionId", sectionId).eq("removedAt", undefined)
        )
        .take(12)
    : [];
  const studentIds = enrollments.map((enrollment) => enrollment.studentId);
  const studentDocs = (await Promise.all(studentIds.map((id) => ctx.db.get(id)))).filter(Boolean) as Array<Doc<"users">>;
  const students = studentDocs.map((doc) => ({
    id: doc._id,
    firstName: doc.firstName,
    lastName: doc.lastName,
    email: doc.email,
  }));

  return {
    section: {
      id: section._id,
      title: section.title,
      gradient: section.gradient ?? "gradient-1",
      source: section.source ?? "manual",
      canvasCourseId: section.canvasCourseId ?? null,
      canvasCourseLabel: section.canvasCourseLabel ?? null,
      canvasCourseCode: section.canvasCourseCode ?? null,
      canvasDeploymentId: section.canvasDeploymentId ?? null,
      canvasInstitutionKey: section.canvasInstitutionKey ?? null,
      canvasContextMembershipsUrl: section.canvasContextMembershipsUrl ?? null,
      canvasRosterSyncedAt: section.canvasRosterSyncedAt ?? null,
      permittedAbsences: section.permittedAbsences ?? null,
      permittedAbsencesMode: section.permittedAbsencesMode ?? null,
      policyTimesPerWeek: section.policyTimesPerWeek ?? null,
      policyDuration: section.policyDuration ?? null,
    },
    instructors,
    students,
    studentCount: options.includeStudents
      ? await getActiveEnrollmentCount(ctx, section)
      : section.activeEnrollmentCount ?? 0,
    instructorCount: instructors.length,
  };
}

export const upsertCanvasLaunchSection = mutation({
  returns: v.object({ sectionId: v.id("sections"), title: v.string(), created: v.boolean() }),
  args: { idToken: v.string(), signedAt: v.number(), gatewayProof: v.string() },
  handler: async (ctx, args) => {
    await verifyGatewayLaunchProof(args.idToken, args.signedAt, args.gatewayProof);
    const jwksUrl = env("LTI_JWKS_URL");
    const issuer = env("LTI_EXPECTED_ISSUER");
    const audience = env("LTI_CLIENT_ID");
    const approvedDeployments = approvedCanvasDeployments();
    if (jwksUrl && (!issuer || !audience || approvedDeployments.length === 0)) {
      throw new Error("Canvas issuer, client ID, and approved deployment IDs are required");
    }
    const payload = jwksUrl
      ? await verifyJwtWithJwks(args.idToken, jwksUrl)
      : (() => {
          if (env("LTI_ALLOW_UNSIGNED_LAUNCH_TOKENS") !== "true") {
            throw new Error("LTI_JWKS_URL is required unless unsigned launch tokens are explicitly enabled");
          }
          return JSON.parse(base64UrlToString(args.idToken.split(".")[1] ?? ""));
        })();
    const claims = LtiLaunchClaimsSchema.parse(payload);
    if (jwksUrl) {
      const expiry = typeof payload.exp === "number" ? payload.exp : 0;
      if (expiry <= Date.now() / 1000) throw new Error("Canvas launch token has expired");
      const deploymentId = claims["https://purl.imsglobal.org/spec/lti/claim/deployment_id"];
      if (!deploymentId || !approvedDeployments.includes(deploymentId)) throw new Error("Canvas deployment is not approved");
    }
    if (issuer && claims.iss !== issuer) {
      throw new Error("Invalid Canvas issuer");
    }
    const audienceList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (audience && !audienceList.includes(audience)) {
      throw new Error("Invalid Canvas audience");
    }
    const context = resolveCourseContext(claims);
    const role = normalizeLtiRole(claims["https://purl.imsglobal.org/spec/lti/claim/roles"]);
    const deploymentId = claims["https://purl.imsglobal.org/spec/lti/claim/deployment_id"];
    const nrps = resolveNamesAndRolesService(claims);
    const institutionKey = resolveCanvasInstitutionKey({
      issuer: claims.iss,
      toolPlatformGuid: readCanvasToolPlatformGuid(claims),
    });

    const user = await upsertCanvasUser(ctx, {
      iss: claims.iss,
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      given_name: claims.given_name,
      family_name: claims.family_name,
    }, role === "teacher" ? "TEACHER" : "STUDENT", {
      institutionKey,
      deploymentId,
      courseId: context.courseId,
    });

    const existingSection = await ctx.db
      .query("sections")
      .withIndex("by_canvasCourseId", (q) => q.eq("canvasCourseId", context.courseId))
      .first();

    let section = existingSection;
    if (!section) {
      const courseTitle = context.courseTitle || context.courseLabel || `Canvas course ${context.courseId}`;
      const initialInstructor =
        role === "teacher"
          ? user
          : await ensureCanvasPlaceholderInstructor(ctx, institutionKey, context.courseId, courseTitle);
      const sectionId = await ctx.db.insert("sections", {
        title: courseTitle,
        gradient: "gradient-1",
        teacherId: initialInstructor._id,
        source: "canvas",
        canvasIssuer: claims.iss,
        canvasInstitutionKey: institutionKey,
        canvasCourseId: context.courseId,
        canvasCourseLabel: context.courseLabel,
        canvasCourseCode: context.courseLabel || context.courseTitle,
        canvasDeploymentId: deploymentId,
        canvasContextMembershipsUrl: nrps?.context_memberships_url,
        activeEnrollmentCount: 0,
        attendanceSummaryRevision: 0,
      });
      if (role === "teacher") {
        await ensureSectionInstructor(ctx, sectionId as Id<"sections">, user._id, "canvas");
      } else {
        await ensureEnrollment(ctx, sectionId as Id<"sections">, user._id);
      }
      const created = await ctx.db.get(sectionId);
      if (!created) throw new Error("Failed to create Canvas section");
      return {
        sectionId: created._id,
        title: created.title,
        created: true as const,
      };
    }

    if (section.archivedAt !== undefined) {
      throw new Error("This course is archived. An instructor must restore it before launching it from Canvas.");
    }
    const patch: Partial<Omit<Doc<"sections">, "_id">> = {};
    if (!section.source || section.source !== "canvas") patch.source = "canvas";
    if (section.canvasIssuer !== claims.iss) patch.canvasIssuer = claims.iss;
    if (section.canvasInstitutionKey !== institutionKey) patch.canvasInstitutionKey = institutionKey;
    if (context.courseTitle && section.title !== context.courseTitle) patch.title = context.courseTitle;
    if (context.courseLabel && section.canvasCourseLabel !== context.courseLabel) patch.canvasCourseLabel = context.courseLabel;
    if (section.canvasCourseCode !== (context.courseLabel || context.courseTitle) && (context.courseLabel || context.courseTitle)) {
      patch.canvasCourseCode = context.courseLabel || context.courseTitle;
    }
    if (section.canvasDeploymentId !== deploymentId) patch.canvasDeploymentId = deploymentId;
    if (nrps?.context_memberships_url && section.canvasContextMembershipsUrl !== nrps.context_memberships_url) {
      patch.canvasContextMembershipsUrl = nrps.context_memberships_url;
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch(section._id, patch);
      section = (await ctx.db.get(section._id)) ?? section;
    }

    if (role === "teacher") {
      const currentPrimary = await ctx.db.get(section.teacherId);
      if (isCanvasPlaceholderInstructor(currentPrimary)) {
        await ctx.db.patch(section._id, { teacherId: user._id });
        section = (await ctx.db.get(section._id)) ?? section;
      }
      await ensureSectionInstructor(ctx, section._id, user._id, "canvas");
    } else {
      await ensureEnrollment(ctx, section._id, user._id);
    }

    return {
      sectionId: section._id,
      title: section.title,
      created: false as const,
    };
  },
});

const CANVAS_ROSTER_BATCH_SIZE = 50;
const CANVAS_ROSTER_RECONCILE_PAGE_SIZE = 100;

async function requireCanvasRosterSyncSection(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  canvasSessionToken: string,
  syncId?: string,
) {
  await requireGatewaySessionForSection(ctx, {
    sectionId,
    canvasSessionToken,
    role: "teacher",
  });
  const section = await ctx.db.get(sectionId);
  if (!section || section.source !== "canvas" || !section.canvasIssuer) {
    throw new Error("Canvas section not found");
  }
  if (syncId !== undefined && section.canvasRosterSyncId !== syncId) {
    throw new Error("Canvas roster sync was superseded. Please try again.");
  }
  return section as Doc<"sections"> & { canvasIssuer: string };
}

export const beginCanvasRosterSync = mutation({
  returns: v.object({ ok: v.literal(true) }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    syncId: v.string(),
  },
  handler: async (ctx, args) => {
    const section = await requireCanvasRosterSyncSection(ctx, args.sectionId, args.canvasSessionToken);
    if (!args.syncId) throw new Error("Canvas roster sync ID required");
    await ctx.db.patch(section._id, { canvasRosterSyncId: args.syncId });
    return { ok: true as const };
  },
});

export const syncCanvasRosterBatch = mutation({
  returns: v.object({ instructorIds: v.array(v.id("users")), studentIds: v.array(v.id("users")) }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    syncId: v.string(),
    members: v.array(
      v.object({
        status: v.optional(v.string()),
        user_id: v.string(),
        roles: v.array(v.string()),
        name: v.optional(v.string()),
        given_name: v.optional(v.string()),
        family_name: v.optional(v.string()),
        email: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    if (args.members.length === 0 || args.members.length > CANVAS_ROSTER_BATCH_SIZE) {
      throw new Error(`Canvas roster batches must contain 1-${CANVAS_ROSTER_BATCH_SIZE} members`);
    }
    const section = await requireCanvasRosterSyncSection(ctx, args.sectionId, args.canvasSessionToken, args.syncId);
    const institutionKey =
      section.canvasInstitutionKey ??
      resolveCanvasInstitutionKey({
        issuer: section.canvasIssuer,
      });

    const activeMembers = args.members.filter((member) => {
      const status = (member.status || "Active").toLowerCase();
      return status === "active";
    });

    const activeInstructorIds = new Set<Id<"users">>();
    const activeStudentIds = new Set<Id<"users">>();

    for (const member of activeMembers) {
      const role = normalizeLtiRole(member.roles);
      const user = await upsertCanvasUser(
        ctx,
        {
          iss: section.canvasIssuer,
          sub: member.user_id,
          email: member.email,
          name: member.name,
          given_name: member.given_name,
          family_name: member.family_name,
        },
        role === "teacher" ? "TEACHER" : "STUDENT",
        {
          institutionKey,
          deploymentId: section.canvasDeploymentId,
          courseId: section.canvasCourseId,
        }
      );

      if (role === "teacher") {
        activeInstructorIds.add(user._id);
        await ensureSectionInstructor(ctx, section._id, user._id, "canvas");
      } else {
        activeStudentIds.add(user._id);
        await ensureEnrollment(ctx, section._id, user._id);
      }
    }

    return {
      instructorIds: Array.from(activeInstructorIds),
      studentIds: Array.from(activeStudentIds),
    };
  },
});

export const finishCanvasRosterSyncPage = mutation({
  returns: v.object({
    continueCursor: v.string(),
    isDone: v.boolean(),
    studentCount: v.optional(v.number()),
    instructorCount: v.optional(v.number()),
  }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    syncId: v.string(),
    cursor: v.union(v.string(), v.null()),
    activeStudentIds: v.array(v.id("users")),
    activeInstructorIds: v.array(v.id("users")),
    chosenPrimaryInstructor: v.union(v.id("users"), v.null()),
  },
  handler: async (ctx, args) => {
    const section = await requireCanvasRosterSyncSection(ctx, args.sectionId, args.canvasSessionToken, args.syncId);
    const activeStudentIds = new Set(args.activeStudentIds);
    const activeInstructorIds = new Set(args.activeInstructorIds);
    if (activeInstructorIds.size === 0 && activeStudentIds.size === 0) {
      throw new Error("Canvas roster sync returned no active members");
    }

    const currentEnrollments = await ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", section._id))
      .paginate({ numItems: CANVAS_ROSTER_RECONCILE_PAGE_SIZE, cursor: args.cursor });
    for (const enrollment of currentEnrollments.page) {
      if (activeStudentIds.has(enrollment.studentId)) {
        if (enrollment.removedAt !== undefined) {
          await ctx.db.patch(enrollment._id, { removedAt: undefined });
          await adjustActiveEnrollmentCount(ctx, section._id, 1);
          await adjustLiveAttendanceCountersForEnrollmentChange(ctx, section._id, enrollment.studentId, 1);
          await invalidateAttendanceSummary(ctx, section._id, enrollment.studentId);
        }
        continue;
      }
      if (enrollment.removedAt === undefined) {
        await softRemoveEnrollment(ctx, section._id, enrollment.studentId);
      }
    }
    if (!currentEnrollments.isDone) {
      return { continueCursor: currentEnrollments.continueCursor, isDone: false };
    }

    const currentInstructorRows = await takeRequired(ctx.db
      .query("sectionInstructors")
      .withIndex("by_section", (q) => q.eq("sectionId", section._id)),
      MAX_SECTION_INSTRUCTORS, "Canvas section instructors");
    for (const row of currentInstructorRows) {
      if (activeInstructorIds.has(row.instructorId)) {
        if (row.removedAt !== undefined) {
          await ctx.db.patch(row._id, { removedAt: undefined, source: "canvas" });
        }
        continue;
      }
      if (row.source !== "canvas") continue;
      if (row.removedAt === undefined) {
        await softRemoveSectionInstructor(ctx, section._id, row.instructorId);
      }
    }
    await refreshActiveEnrollmentCount(ctx, section._id);

    const refreshedSection = await ctx.db.get(section._id);
    if (args.chosenPrimaryInstructor && !activeInstructorIds.has(args.chosenPrimaryInstructor)) {
      throw new Error("Primary instructor was not part of the Canvas roster");
    }
    if (refreshedSection && args.chosenPrimaryInstructor && refreshedSection.teacherId !== args.chosenPrimaryInstructor) {
      const primaryStillActive = activeInstructorIds.has(refreshedSection.teacherId);
      if (!primaryStillActive) {
        await ctx.db.patch(refreshedSection._id, { teacherId: args.chosenPrimaryInstructor });
      }
    }

    await ctx.db.patch(section._id, { canvasRosterSyncedAt: Date.now(), canvasRosterSyncId: undefined });
    return {
      continueCursor: currentEnrollments.continueCursor,
      isDone: true,
      studentCount: activeStudentIds.size,
      instructorCount: activeInstructorIds.size,
    };
  },
});

export const getCanvasCourseSnapshot = query({
  returns: rv.canvasCourseSnapshot,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { session } = await requireGatewaySessionForSection(ctx, args);
    const snapshot = await getSectionInstructorSnapshot(ctx, args.sectionId, {
      includeStudents: session.role === "teacher",
    });
    if (!snapshot) return null;
    return {
      ...snapshot,
      sessionRole: session.role,
      sessionName: session.name ?? null,
      sessionEmail: session.email ?? null,
      sessionCourseTitle: session.courseTitle ?? null,
      sessionCourseLabel: session.courseLabel ?? null,
      launchedAt: session.launchedAt,
    };
  },
});

export const updateCanvasSectionSettings = mutation({
  returns: v.object({ ok: v.literal(true) }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    title: v.optional(v.string()),
    gradient: v.optional(v.string()),
    permittedAbsences: v.optional(v.number()),
    clearPermittedAbsences: v.optional(v.boolean()),
    permittedAbsencesMode: v.optional(v.union(v.literal("policy"), v.literal("custom"))),
    policyTimesPerWeek: v.optional(v.number()),
    policyDuration: v.optional(v.union(v.literal("semester"), v.literal("8week"))),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "settings:write:section",
    });

    const safe: Partial<Doc<"sections">> = {};
    if (args.title !== undefined) {
      const title = args.title.trim();
      if (title.length === 0 || title.length > 200) throw new Error("Title must be 1-200 chars");
      safe.title = title;
    }
    if (args.gradient !== undefined) {
      const gradient = args.gradient.trim();
      if (gradient.length === 0 || gradient.length > 100) throw new Error("Invalid gradient");
      safe.gradient = gradient;
    }
    if (args.permittedAbsences !== undefined) {
      const count = Number(args.permittedAbsences);
      if (!Number.isFinite(count) || count < 0 || count > 60) throw new Error("Permitted absences must be 0-60");
      safe.permittedAbsences = Math.floor(count);
    }
    if (args.permittedAbsencesMode !== undefined) safe.permittedAbsencesMode = args.permittedAbsencesMode;
    if (args.policyTimesPerWeek !== undefined) {
      const count = Number(args.policyTimesPerWeek);
      if (!Number.isFinite(count) || count < 1 || count > 3) throw new Error("policyTimesPerWeek must be 1, 2, or 3");
      safe.policyTimesPerWeek = Math.floor(count);
    }
    if (args.policyDuration !== undefined) safe.policyDuration = args.policyDuration;

    if (args.clearPermittedAbsences) {
      await ctx.db.patch(args.sectionId, {
        ...safe,
        permittedAbsences: undefined,
        permittedAbsencesMode: undefined,
        policyTimesPerWeek: undefined,
        policyDuration: undefined,
      } as Partial<Doc<"sections">>);
      return { ok: true as const };
    }
    await ctx.db.patch(args.sectionId, safe);
    return { ok: true as const };
  },
});

export const getCanvasAttendanceStatus = query({
  returns: rv.attendanceStatusResponse,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      scope: "attendance:read:section",
    });
    return await getAttendanceStatusForSection(ctx, args.sectionId);
  },
});

export const startCanvasAttendance = mutation({
  returns: rv.canvasStartAttendanceResponse,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:write:section",
    });

    const classDay = await startOrRotateAttendanceForSection(ctx, {
      sectionId: args.sectionId,
    });

    return {
      classDayId: classDay._id,
      ...(await getAttendanceStatusForSection(ctx, args.sectionId)),
    };
  },
});

export const setCanvasAttendancePaused = mutation({
  returns: rv.attendanceStatusResponse,
  args: {
    sectionId: v.id("sections"),
    paused: v.boolean(),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:write:section",
    });

    await setAttendancePausedForSection(ctx, {
      sectionId: args.sectionId,
      paused: args.paused,
    });
    return await getAttendanceStatusForSection(ctx, args.sectionId);
  },
});

export const resetCanvasAttendance = mutation({
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
  },
  returns: v.object({
    classDayId: v.union(v.id("classDays"), v.null()),
    attendanceRecordsDeleted: v.number(),
    manualChangesDeleted: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:write:section",
    });
    return await resetAttendanceForSection(ctx, args.sectionId);
  },
});

export const checkInCanvasAttendance = mutation({
  returns: rv.checkInResult,
  args: {
    sectionId: v.id("sections"),
    attendanceCode: v.string(),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "student",
      scope: "attendance:check_in:self",
    });
    if (user.role !== "STUDENT") throw new ConvexError("Only students can check in.");
    return await checkInStudentWithAttendanceCode(ctx, {
      studentId: user._id,
      attendanceCode: args.attendanceCode,
      sectionId: args.sectionId,
      rateLimitKey: `canvas-checkin:${args.sectionId}`,
    });
  },
});

function normalizeHistoryPage(offset: number, limit: number, maxLimit: number) {
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
  const requestedLimit = Number.isFinite(limit) ? Math.floor(limit) : maxLimit;
  const safeLimit = Math.max(1, Math.min(maxLimit, requestedLimit));
  return { offset: safeOffset, limit: safeLimit };
}

async function getCanvasSectionHistoryForSection(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  offset: number,
  limit: number,
  options: {
    studentOffset?: number;
    studentLimit?: number;
    studentSearch?: string;
    maxStudentLimit?: number;
    studentIds?: Id<"users">[];
    includeAbsenceTotals?: boolean;
    latest?: boolean;
    newestFirst?: boolean;
  } = {}
) {
  const now = Date.now();
  const allClassDays = await getActiveClassDaysForSection(ctx, sectionId);
  const totalDays = allClassDays.length;
  const effectiveOffset = options.newestFirst
    ? Math.max(0, offset)
    : options.latest
      ? Math.max(0, totalDays - limit)
      : Math.max(0, Math.min(offset, Math.max(0, totalDays - limit)));
  const orderedDays = options.newestFirst ? allClassDays.reverse() : allClassDays;
  const pageForDisplay = orderedDays.slice(effectiveOffset, effectiveOffset + limit);
  const rosterPage = await getHistoryRosterPage(ctx, {
    sectionId,
    studentOffset: options.studentOffset,
    studentLimit: options.studentLimit,
    studentSearch: options.studentSearch,
    maxStudentLimit: options.maxStudentLimit,
    studentIds: options.studentIds,
  });
  const students = rosterPage.students;
  const enrollmentByStudent = rosterPage.enrollmentByStudent;
  const visibleCells = pageForDisplay.flatMap((classDay) =>
    students.map((student) => ({ classDayId: classDay._id as Id<"classDays">, studentId: student._id as Id<"users"> }))
  );

  const [attendanceRecords, manualChanges] = visibleCells.length > 0
    ? await Promise.all([
        Promise.all(
          visibleCells.map(({ classDayId, studentId }) =>
            ctx.db
              .query("attendanceRecords")
              .withIndex("by_classDay_student", (q) => q.eq("classDayId", classDayId).eq("studentId", studentId))
              .first()
          )
        ).then((records) => records.filter((record): record is Doc<"attendanceRecords"> => Boolean(record))),
        Promise.all(
          visibleCells.map(({ classDayId, studentId }) =>
            ctx.db
              .query("manualStatusChanges")
              .withIndex("by_classDay_student", (q) => q.eq("classDayId", classDayId).eq("studentId", studentId))
              .first()
          )
        ).then((changes) => changes.filter((change): change is Doc<"manualStatusChanges"> => Boolean(change))),
      ])
    : [[], []];

  const teacherIds = Array.from(new Set(manualChanges.map((change) => change.teacherId as Id<"users">)));
  const teacherDocs = (await Promise.all(teacherIds.map((id) => ctx.db.get(id))))
    .filter((teacher): teacher is Doc<"users"> => Boolean(teacher));
  const teacherNameById = new Map<Id<"users">, string>(
    teacherDocs.map((teacher) => [teacher._id as Id<"users">, `${teacher.firstName} ${teacher.lastName}`])
  );

  const attendanceMap = new Map<string, Doc<"attendanceRecords">>();
  for (const record of attendanceRecords) attendanceMap.set(`${record.classDayId}-${record.studentId}`, record as Doc<"attendanceRecords">);
  const manualChangeMap = new Map<string, Doc<"manualStatusChanges">>();
  for (const change of manualChanges) manualChangeMap.set(`${change.classDayId}-${change.studentId}`, change as Doc<"manualStatusChanges">);

  const absencesByStudentId = options.includeAbsenceTotals
    ? await computeAbsenceTotalsForStudents(
        ctx,
        sectionId,
        students.map((student) => student._id as Id<"users">),
        now
      )
    : new Map<string, number>();

  return {
    students: students.map((student) => ({
      id: student._id,
      firstName: student.firstName,
      lastName: student.lastName,
      email: student.email,
      ...(options.includeAbsenceTotals
        ? { totalAbsences: absencesByStudentId.get(String(student._id)) || 0 }
        : {}),
    })),
    days: pageForDisplay.map((classDay) => ({
      id: classDay._id,
      date: new Date(getEasternDayBounds(classDay.date as number).startMs).toISOString().split("T")[0],
      attendanceCode: classDay.attendanceCode,
    })),
    records: students.map((student) => ({
      studentId: student._id,
      records: pageForDisplay.map((classDay) => {
        const key = `${classDay._id}-${student._id}`;
        const manual = manualChangeMap.get(key);
        const resolved = resolveAttendanceCell({
          classDay,
          enrollment: enrollmentByStudent.get(student._id) ?? null,
          attendance: attendanceMap.get(key) ?? null,
          manual: manual ?? null,
          now,
        });
        return {
          classDayId: classDay._id,
          studentId: student._id,
          status: resolved.status,
          originalStatus: resolved.originalStatus,
          isManual: resolved.isManual,
          manualChange: resolved.isManual && manual
            ? {
                status: manual.status,
                teacherName: teacherNameById.get(manual.teacherId) || "Instructor",
                createdAt: manual.createdAt,
              }
            : undefined,
        };
      }),
    })),
    totalDays,
    totalStudents: rosterPage.totalStudents,
    offset: effectiveOffset,
    limit,
    studentOffset: rosterPage.studentOffset,
    studentLimit: rosterPage.studentLimit,
    studentSearch: rosterPage.studentSearch,
  };
}

export const getCanvasSectionHistory = query({
  returns: rv.sectionHistory,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    offset: v.number(),
    limit: v.number(),
    latest: v.optional(v.boolean()),
    studentOffset: v.optional(v.number()),
    studentLimit: v.optional(v.number()),
    studentSearch: v.optional(v.string()),
    studentIds: v.optional(v.array(v.id("users"))),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    const page = normalizeHistoryPage(args.offset, args.limit, 60);
    return await getCanvasSectionHistoryForSection(ctx, args.sectionId, page.offset, page.limit, {
      studentOffset: args.studentOffset,
      studentLimit: args.studentLimit,
      studentSearch: args.studentSearch,
      studentIds: args.studentIds,
      latest: args.latest,
    });
  },
});

export const getCanvasSectionHistoryRosterIndex = query({
  returns: rv.historyRosterIndex,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    return await getHistoryRosterIndex(ctx, args.sectionId);
  },
});

export const getCanvasSectionAttendanceSummaries = query({
  returns: rv.attendanceSummaries,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    studentIds: v.array(v.id("users")),
    currentDayStart: v.number(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    const rows = await getAttendanceSummaryRows(
      ctx,
      args.sectionId,
      args.studentIds,
      args.currentDayStart,
    );
    return {
      summaries: rows.map((row) => ({
        studentId: row.studentId,
        totalAbsences: row.totalAbsences,
        computedAt: row.computedAt,
      })),
    };
  },
});

export const warmCanvasSectionAttendanceSummaries = mutation({
  returns: rv.attendanceSummaries,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    studentIds: v.array(v.id("users")),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    return {
      summaries: await warmAttendanceSummaryRows(ctx, args.sectionId, args.studentIds),
    };
  },
});

export const getCanvasStudentHistory = query({
  returns: rv.studentHistory,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    offset: v.number(),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "student",
      scope: "attendance:read:self",
    });
    const section = await ctx.db.get(args.sectionId);
    const page = normalizeHistoryPage(args.offset, args.limit, 60);
    const sectionHistory = await getCanvasSectionHistoryForSection(ctx, args.sectionId, page.offset, page.limit, {
      studentIds: [user._id as Id<"users">],
      studentLimit: 1,
      includeAbsenceTotals: true,
      newestFirst: true,
    });
    const studentRecords = sectionHistory.records.find((record) => String(record.studentId) === String(user._id));
    const total = sectionHistory.students.find((student) => String(student.id) === String(user._id))?.totalAbsences ?? 0;
    return {
      sections: [{ id: args.sectionId, title: section?.title ?? "Course" }],
      days: sectionHistory.days.map((day) => ({ date: day.date })),
      records: [{
        sectionId: args.sectionId,
        byDate: Object.fromEntries(
          sectionHistory.days.map((day, index: number) => {
            const record = studentRecords?.records?.[index];
            return [
              day.date,
              record
                ? {
                    status: record.status,
                    originalStatus: record.originalStatus,
                    isManual: record.isManual,
                    manualChange: record.manualChange ?? null,
                  }
                : {
                    status: "BLANK",
                    originalStatus: "BLANK",
                    isManual: false,
                    manualChange: null,
                  },
            ];
          })
        ),
      }],
      totals: [{ sectionId: args.sectionId, total }],
      totalDays: sectionHistory.totalDays,
      offset: sectionHistory.offset,
      limit: page.limit,
    };
  },
});

export const exportCanvasSectionHistory = query({
  returns: exportPageResult,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    return getSectionExportPage(ctx, args.sectionId, args.cursor);
  },
});

export const exportCanvasSectionHistoryFacts = query({
  returns: exportFactsPageResult,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    studentId: v.id("users"),
    attendanceCursor: v.union(v.string(), v.null()),
    manualCursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:read:section",
    });
    return getSectionExportFactsPage(ctx, args.sectionId, args.studentId, args.attendanceCursor, args.manualCursor);
  },
});

export const updateCanvasManualStatus = mutation({
  returns: v.object({ ok: v.literal(true) }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    classDayId: v.id("classDays"),
    studentId: v.id("users"),
    status: v.union(
      v.literal("PRESENT"),
      v.literal("ABSENT"),
      v.literal("EXCUSED"),
      v.literal("NOT_JOINED"),
      v.literal("BLANK")
    ),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "attendance:write:section",
    });
    const classDay = await ctx.db.get(args.classDayId);
    if (!classDay || classDay.sectionId !== args.sectionId) {
      throw new Error("Class day not found");
    }
    await updateManualAttendanceForClassDay(ctx, {
      classDay,
      studentId: args.studentId,
      teacherId: user._id,
      status: args.status,
    });
    return { ok: true as const };
  },
});

export const startCanvasWordCloud = mutation({
  returns: v.id("wordCloudSessions"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    prompt: v.string(),
    showPromptToStudents: v.optional(v.boolean()),
    allowMultipleAnswers: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    return await startWordCloudSession(ctx, {
      sectionId: args.sectionId,
      teacherId: user._id,
      prompt: args.prompt,
      showPromptToStudents: args.showPromptToStudents,
      allowMultipleAnswers: args.allowMultipleAnswers,
    });
  },
});

export const startCanvasPoll = mutation({
  returns: v.id("pollSessions"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    prompt: v.string(),
    options: v.array(v.string()),
    showResults: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    return await startPollSession(ctx, {
      sectionId: args.sectionId,
      teacherId: user._id,
      prompt: args.prompt,
      options: args.options,
      showResults: args.showResults,
    });
  },
});

export const startCanvasBiblePassage = mutation({
  returns: v.id("biblePassageSessions"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    reference: v.string(),
    translationId: v.string(),
    translationName: v.string(),
    text: v.string(),
    versesJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    return await startBiblePassageSession(ctx, {
      sectionId: args.sectionId,
      teacherId: user._id,
      reference: args.reference,
      translationId: args.translationId,
      translationName: args.translationName,
      text: args.text,
      versesJson: args.versesJson,
    });
  },
});

export const updateCanvasBiblePassage = mutation({
  returns: v.id("biblePassageSessions"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("biblePassageSessions"),
    reference: v.string(),
    translationId: v.string(),
    translationName: v.string(),
    text: v.string(),
    versesJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    return await updateBiblePassageSession(ctx, {
      sectionId: args.sectionId,
      sessionId: args.sessionId,
      reference: args.reference,
      translationId: args.translationId,
      translationName: args.translationName,
      text: args.text,
      versesJson: args.versesJson,
    });
  },
});

export const getCanvasActiveInteractive = query({
  returns: rv.activeInteractive,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    tick: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "student",
      scope: "activities:read:section",
    });
    const now = Date.now();
    const staleMs = 30 * 1000;
    const activeWordCloud = await ctx.db
      .query("wordCloudSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    const activePoll = await ctx.db
      .query("pollSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    const activeBible = await ctx.db
      .query("biblePassageSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    const candidates = [
      activeWordCloud ? { kind: "wordcloud" as const, session: activeWordCloud as Doc<"wordCloudSessions"> } : null,
      activePoll ? { kind: "poll" as const, session: activePoll as Doc<"pollSessions"> } : null,
      activeBible ? { kind: "bible" as const, session: activeBible as Doc<"biblePassageSessions"> } : null,
    ].filter((value): value is NonNullable<typeof value> => Boolean(value))
      .filter(({ session }) => now - ((session.instructorLastSeenAt as number | undefined) ?? session.createdAt) <= staleMs)
      .sort((a, b) =>
        (b.session.createdAt - a.session.createdAt) ||
        ((b.session.instructorLastSeenAt ?? b.session.createdAt) -
          (a.session.instructorLastSeenAt ?? a.session.createdAt))
      );
    const top = candidates[0];
    if (!top) return null;
    if (top.kind === "wordcloud") {
      const existing = await ctx.db
        .query("wordCloudAnswers")
        .withIndex("by_session_student", (q) => q.eq("sessionId", top.session._id).eq("studentId", user._id))
        .first();
      return {
        kind: "wordcloud" as const,
        sessionId: top.session._id,
        sectionId: top.session.sectionId,
        prompt: top.session.prompt,
        showPromptToStudents: top.session.showPromptToStudents,
        allowMultipleAnswers: top.session.allowMultipleAnswers,
        hasSubmitted: Boolean(existing),
      };
    }
    if (top.kind === "bible") {
      const bibleSession = top.session as Doc<"biblePassageSessions">;
      return {
        kind: "bible" as const,
        sessionId: bibleSession._id,
        sectionId: bibleSession.sectionId,
        reference: bibleSession.reference,
        translationId: bibleSession.translationId,
        translationName: bibleSession.translationName,
        text: bibleSession.text,
        versesJson: bibleSession.versesJson,
      };
    }
    const pollSession = top.session as Doc<"pollSessions">;
    const existing = await ctx.db
      .query("pollAnswers")
      .withIndex("by_session_student", (q) => q.eq("sessionId", pollSession._id).eq("studentId", user._id))
      .first();
    let options: string[] = [];
    try {
      options = JSON.parse(String(pollSession.optionsJson ?? "[]")) as string[];
    } catch {
      options = [];
    }
    return {
      kind: "poll" as const,
      sessionId: pollSession._id,
      sectionId: pollSession.sectionId,
      prompt: String(pollSession.prompt || ""),
      options,
      showResults: pollSession.showResults,
      hasSubmitted: Boolean(existing),
    };
  },
});

export const getCanvasBibleSession = query({
  returns: rv.bibleSessionDoc,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("biblePassageSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Bible passage session not found");
    return session;
  },
});

export const submitCanvasWordCloudAnswer = mutation({
  returns: v.id("wordCloudAnswers"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("wordCloudSessions"),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "student",
      scope: "activities:submit:self",
    });
    return await submitWordCloudAnswer(ctx, {
      sessionId: args.sessionId,
      studentId: user._id,
      text: args.text,
      expectedSectionId: args.sectionId,
    });
  },
});

export const submitCanvasPollAnswer = mutation({
  returns: v.id("pollAnswers"),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("pollSessions"),
    optionIdx: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "student",
      scope: "activities:submit:self",
    });
    return await submitPollAnswer(ctx, {
      sessionId: args.sessionId,
      studentId: user._id,
      optionIdx: args.optionIdx,
      expectedSectionId: args.sectionId,
    });
  },
});

export const getCanvasWordCloudResults = query({
  returns: rv.wordCloudResults,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("wordCloudSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      scope: ["activities:manage:section", "activities:read:section"],
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Word cloud session not found");
    const answers = await takeRequired(ctx.db.query("wordCloudAnswers").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)), MAX_WORD_CLOUD_ANSWERS, "Canvas word-cloud answers");
    const counts = new Map<string, number>();
    for (const answer of answers) counts.set(answer.text, (counts.get(answer.text) || 0) + 1);
    return {
      session,
      results: Array.from(counts.entries()).map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count),
      totalAnswers: answers.length,
    };
  },
});

export const getCanvasPollResults = query({
  returns: rv.pollResults,
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("pollSessions"),
  },
  handler: async (ctx, args) => {
    const { session: canvasSession } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      scope: ["activities:manage:section", "activities:read:section"],
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Poll session not found");
    if (canvasSession.role === "student" && !session.showResults) throw new Error("Forbidden");
    const answers = await takeRequired(ctx.db.query("pollAnswers").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)), MAX_POLL_ANSWERS, "Canvas poll answers");
    const options = JSON.parse(String(session.optionsJson ?? "[]")) as string[];
    const countsByOption = new Map<number, number>();
    for (const answer of answers) {
      countsByOption.set(answer.optionIdx, (countsByOption.get(answer.optionIdx) ?? 0) + 1);
    }
    return {
      session,
      results: options.map((option, index) => ({
        option,
        count: countsByOption.get(index) ?? 0,
      })),
      totalAnswers: answers.length,
    };
  },
});

export const heartbeatCanvasActivity = mutation({
  returns: v.object({ ok: v.boolean() }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    kind: v.union(v.literal("wordcloud"), v.literal("poll"), v.literal("bible")),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    await heartbeatActivitySession(ctx, {
      kind: args.kind,
      sessionId: args.sessionId,
      expectedSectionId: args.sectionId,
    });
    return { ok: true };
  },
});

export const closeCanvasActivity = mutation({
  returns: v.object({ ok: v.boolean() }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    kind: v.union(v.literal("wordcloud"), v.literal("poll"), v.literal("bible")),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    await closeActivitySession(ctx, {
      kind: args.kind,
      sessionId: args.sessionId,
      teacherId: user._id,
      expectedSectionId: args.sectionId,
    });
    return { ok: true };
  },
});

export const toggleCanvasPollResults = mutation({
  returns: v.object({ ok: v.boolean(), showResults: v.boolean() }),
  args: {
    sectionId: v.id("sections"),
    canvasSessionToken: v.string(),
    sessionId: v.id("pollSessions"),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      canvasSessionToken: args.canvasSessionToken,
      role: "teacher",
      scope: "activities:manage:section",
    });
    const showResults = await togglePollResultsForSession(ctx, {
      sessionId: args.sessionId,
      teacherId: user._id,
      expectedSectionId: args.sectionId,
    });
    return { ok: true, showResults };
  },
});

export const getDevGatewayLaunchContext = mutation({
  returns: v.object({ sectionId: v.id("sections"), courseId: v.string(), courseLabel: v.optional(v.string()), courseTitle: v.string(), issuer: v.string(), audience: v.string(), contextMembershipsUrl: v.optional(v.string()), subject: v.string(), email: v.string(), name: v.string() }),
  args: {
    gatewaySecret: v.string(),
    courseId: v.optional(v.string()),
    role: v.union(v.literal("teacher"), v.literal("student")),
  },
  handler: async (ctx, args) => {
    if (process.env.ALLOW_DEV_UTILITIES !== "true") {
      throw new Error("Development utilities are disabled");
    }
    const sessionSecret = env("LTI_GATEWAY_SESSION_SECRET");
    if (!sessionSecret || args.gatewaySecret !== sessionSecret) {
      throw new Error("Forbidden");
    }

    let section = args.courseId
      ? await ctx.db
          .query("sections")
          .withIndex("by_canvasCourseId", (q) => q.eq("canvasCourseId", args.courseId))
          .first()
      : null;

    if (!section) {
      const sections = await ctx.db
        .query("sections")
        .withIndex("by_canvasCourseId")
        .order("desc")
        .take(100);
      section =
        sections
          .filter((candidate) => candidate.source === "canvas" && candidate.canvasCourseId)
          .sort((a, b) => b._creationTime - a._creationTime)[0] ?? null;
    }

    if (!section || !section.canvasCourseId) {
      throw new Error("No Canvas-backed course is available for local preview");
    }

    const issuer = section.canvasIssuer ?? "dev:canvas";
    const institutionKey =
      section.canvasInstitutionKey ??
      resolveCanvasInstitutionKey({
        issuer,
      });
    const subject = `dev-preview:${args.role}:${section.canvasCourseId}`;
    const email =
      args.role === "teacher"
        ? `instructor.preview+${section.canvasCourseId}@flamelink.local`
        : `student.preview+${section.canvasCourseId}@flamelink.local`;
    const firstName = args.role === "teacher" ? "Instructor" : "Student";
    const lastName = "Preview";
    const tokenIdentifier = `canvas:${issuer}:${subject}`;

    let user = await ctx.db
      .query("users")
      .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenIdentifier))
      .first();

    if (!user) {
      const userId = await ctx.db.insert("users", {
        email,
        firstName,
        lastName,
        role: args.role === "teacher" ? "TEACHER" : "STUDENT",
        institutionKey,
        tokenIdentifier,
      });
      user = await ctx.db.get(userId);
    }
    if (!user) {
      throw new Error("Failed to provision local Canvas preview user");
    }

    await upsertIdentityLink(ctx, user._id, {
      provider: "canvas",
      institutionKey,
      issuer,
      subject,
      email,
      emailVerified: true,
      canvasDeploymentId: section.canvasDeploymentId,
      canvasCourseId: section.canvasCourseId,
    });

    if (args.role === "teacher") {
      await ensureSectionInstructor(ctx, section._id, user._id, "manual");
      const currentPrimary = await ctx.db.get(section.teacherId);
      if (isCanvasPlaceholderInstructor(currentPrimary)) {
        await ctx.db.patch(section._id, { teacherId: user._id });
      }
    } else {
      await ensureEnrollment(ctx, section._id, user._id);
    }

    return {
      sectionId: section._id,
      courseId: section.canvasCourseId,
      courseLabel: section.canvasCourseLabel,
      courseTitle: section.title,
      issuer,
      audience: env("LTI_CLIENT_ID") ?? "dev-client",
      contextMembershipsUrl: section.canvasContextMembershipsUrl,
      subject,
      email,
      name: `${firstName} ${lastName}`,
    };
  },
});
