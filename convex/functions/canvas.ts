import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { getEasternDayBounds, getEasternStartOfDay } from "./_tz";
import {
  LtiLaunchClaimsSchema,
  normalizeLtiRole,
  resolveCourseContext,
  resolveDisplayName,
  resolveNamesAndRolesService,
} from "../../packages/lti-core/src/claims";
import {
  assertIdentityEmailMatchesUser,
  findUserByInstitutionEmail,
  getUserByIdentityLink,
  normalizeEmail,
  readCanvasToolPlatformGuid,
  resolveCanvasInstitutionKey,
  upsertIdentityLink,
} from "./_identity";
import { checkAndIncrementRateLimit } from "./_rateLimit";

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

function bytesEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

type GatewaySessionPayload = {
  sub: string;
  role: "teacher" | "student";
  issuer: string;
  audience: string;
  courseId: string;
  sectionId?: string;
  courseLabel?: string;
  courseTitle?: string;
  contextMembershipsUrl?: string;
  email?: string;
  name?: string;
  launchedAt: number;
};

async function verifyGatewaySessionToken(token: string, secret: string): Promise<GatewaySessionPayload | null> {
  const [encodedPayload, encodedSignature] = token.split(".");
  if (!encodedPayload || !encodedSignature) return null;

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;

  const key = await subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const verified = await subtle.verify(
    "HMAC",
    key,
    base64UrlToBytes(encodedSignature),
    new TextEncoder().encode(encodedPayload)
  );
  if (!verified) return null;

  try {
    const payload = JSON.parse(base64UrlToString(encodedPayload)) as Partial<GatewaySessionPayload>;
    if (
      typeof payload.sub !== "string" ||
      (payload.role !== "teacher" && payload.role !== "student") ||
      typeof payload.issuer !== "string" ||
      typeof payload.audience !== "string" ||
      typeof payload.courseId !== "string" ||
      typeof payload.launchedAt !== "number"
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      role: payload.role,
      issuer: payload.issuer,
      audience: payload.audience,
      courseId: payload.courseId,
      sectionId: typeof payload.sectionId === "string" ? payload.sectionId : undefined,
      courseLabel: typeof payload.courseLabel === "string" ? payload.courseLabel : undefined,
      courseTitle: typeof payload.courseTitle === "string" ? payload.courseTitle : undefined,
      contextMembershipsUrl: typeof payload.contextMembershipsUrl === "string" ? payload.contextMembershipsUrl : undefined,
      email: typeof payload.email === "string" ? payload.email : undefined,
      name: typeof payload.name === "string" ? payload.name : undefined,
      launchedAt: payload.launchedAt,
    };
  } catch {
    return null;
  }
}

function splitDisplayName(displayName: string) {
  const clean = displayName.trim();
  if (!clean) return { firstName: "Canvas", lastName: "User" };
  const parts = clean.split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "User" };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

async function ensureCanvasEmailAvailableForUser(
  ctx: MutationCtx,
  institutionKey: string,
  email: string,
  userId: Id<"users">
) {
  const userWithEmail = await findUserByInstitutionEmail(ctx, institutionKey, email);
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
  const displayName = claims.name?.trim() || [givenName, familyName].filter(Boolean).join(" ") || email || claims.sub;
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
    user = await findUserByInstitutionEmail(ctx, params.institutionKey, email);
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
      firstName,
      lastName,
      role,
      institutionKey: params.institutionKey,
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
  if (user.institutionKey === undefined) patch.institutionKey = params.institutionKey;
  if (user.institutionKey !== undefined && user.institutionKey !== params.institutionKey) {
    throw new Error("Canvas identity belongs to a different institution than the matched user account");
  }
  if (matchedByCanvasIdentity && user.email !== email) {
    await ensureCanvasEmailAvailableForUser(ctx, params.institutionKey, email, user._id);
  } else {
    assertIdentityEmailMatchesUser(user, email);
  }
  if (user.tokenIdentifier !== tokenIdentifier) patch.tokenIdentifier = tokenIdentifier;
  if (email && user.email !== email) patch.email = email;
  if (user.firstName !== firstName) patch.firstName = firstName;
  if (user.lastName !== lastName) patch.lastName = lastName;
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
    }
    return existing._id;
  }
  return await ctx.db.insert("enrollments", {
    sectionId,
    studentId,
    createdAt: Date.now(),
  });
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
}

function resolveCanvasMemberDisplayName(member: {
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  user_id: string;
}) {
  const name = member.name?.trim();
  if (name) return name;
  const parts = [member.given_name?.trim(), member.family_name?.trim()].filter(Boolean);
  if (parts.length > 0) return parts.join(" ");
  if (member.email?.trim()) return member.email.trim();
  return member.user_id;
}

async function getSectionInstructorSnapshot(ctx: QueryCtx | MutationCtx, sectionId: Id<"sections">) {
  const section = await ctx.db.get(sectionId);
  if (!section) return null;

  const activeInstructorRows = await ctx.db
    .query("sectionInstructors")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();
  const activeInstructorIds = Array.from(
    new Set([
      section.teacherId,
      ...activeInstructorRows.filter((row) => row.removedAt === undefined).map((row) => row.instructorId),
    ])
  );
  const instructorDocs = (await Promise.all(activeInstructorIds.map((id) => ctx.db.get(id)))).filter(Boolean) as Array<Doc<"users">>;
  const instructors = instructorDocs.map((doc) => ({
    id: doc._id,
    firstName: doc.firstName,
    lastName: doc.lastName,
    email: doc.email,
    isPrimary: doc._id === section.teacherId,
  }));

  const enrollments = await ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();
  const activeEnrollments = enrollments.filter((enrollment) => enrollment.removedAt === undefined);
  const studentIds = activeEnrollments.map((enrollment) => enrollment.studentId);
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
    students: students.slice(0, 12),
    studentCount: activeEnrollments.length,
    instructorCount: instructors.length,
  };
}

async function requireCanvasSessionForSection(
  ctx: QueryCtx | MutationCtx,
  args: {
    sectionId: Id<"sections">;
    gatewaySessionToken: string;
    role?: "teacher" | "student";
  }
) {
  const sessionSecret = env("LTI_GATEWAY_SESSION_SECRET");
  if (!sessionSecret) {
    throw new Error("LTI_GATEWAY_SESSION_SECRET is not configured");
  }
  const session = await verifyGatewaySessionToken(args.gatewaySessionToken, sessionSecret);
  if (!session) {
    throw new Error("Invalid gateway session");
  }
  if (args.role && session.role !== args.role) {
    throw new Error("Gateway session role mismatch");
  }
  if (session.sectionId && session.sectionId !== args.sectionId) {
    throw new Error("Gateway session does not match section");
  }

  const section = await ctx.db.get(args.sectionId);
  if (!section) {
    throw new Error("Canvas section not found");
  }
  if (section.canvasCourseId && section.canvasCourseId !== session.courseId) {
    throw new Error("Gateway session does not match Canvas course");
  }

  const linked = await getUserByIdentityLink(ctx, "canvas", session.issuer, session.sub);
  if (!linked) {
    throw new Error("Canvas user is not provisioned");
  }

  if (session.role === "teacher") {
    const instructorRow = await ctx.db
      .query("sectionInstructors")
      .withIndex("by_section_instructor", (q) =>
        q.eq("sectionId", args.sectionId).eq("instructorId", linked.user._id)
      )
      .first();
    if (section.teacherId !== linked.user._id && (!instructorRow || instructorRow.removedAt !== undefined)) {
      throw new Error("Canvas instructor is not assigned to this course");
    }
  } else {
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", args.sectionId).eq("studentId", linked.user._id)
      )
      .first();
    if (!enrollment || enrollment.removedAt !== undefined) {
      throw new Error("Canvas student is not enrolled in this course");
    }
  }

  return { session, section, user: linked.user };
}

async function getCanvasAttendanceStatusForSection(ctx: QueryCtx | MutationCtx, sectionId: Id<"sections">) {
  const { startMs, nextStartMs } = getEasternDayBounds(Date.now());
  const classDay = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q
        .eq("sectionId", sectionId)
        .gte("date", startMs)
        .lt("date", nextStartMs)
    )
    .first();

  const enrollments = await ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();
  const totalStudents = enrollments.filter((enrollment) => enrollment.removedAt === undefined).length;

  if (!classDay) {
    return {
      hasActiveAttendance: false,
      totalStudents,
      checkedIn: 0,
      progress: 0,
      attendanceCode: null,
      expiresAt: null,
    };
  }

  const activeStudentIds = new Set(
    enrollments
      .filter((enrollment) => enrollment.removedAt === undefined)
      .map((enrollment) => enrollment.studentId)
  );
  const attendancePresent = await ctx.db
    .query("attendanceRecords")
    .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
    .filter((q) => q.eq(q.field("status"), "PRESENT"))
    .collect();
  const checkedIn = attendancePresent.filter((record) => activeStudentIds.has(record.studentId)).length;
  const progress = totalStudents > 0 ? Math.round((checkedIn / totalStudents) * 100) : 0;

  return {
    hasActiveAttendance: true,
    totalStudents,
    checkedIn,
    progress,
    attendanceCode: classDay.attendanceCode,
    expiresAt: classDay.attendanceCodeExpiresAt ?? null,
  };
}

export const upsertCanvasLaunchSection = mutation({
  args: { idToken: v.string() },
  handler: async (ctx, args) => {
    const jwksUrl = env("LTI_JWKS_URL");
    const issuer = env("LTI_EXPECTED_ISSUER");
    const audience = env("LTI_CLIENT_ID");
    const payload = jwksUrl
      ? await verifyJwtWithJwks(args.idToken, jwksUrl)
      : JSON.parse(base64UrlToString(args.idToken.split(".")[1] ?? ""));
    const claims = LtiLaunchClaimsSchema.parse(payload);
    if (issuer && claims.iss !== issuer) {
      throw new Error("Invalid Canvas issuer");
    }
    const audienceList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (audience && !audienceList.includes(audience)) {
      throw new Error("Invalid Canvas audience");
    }
    const context = resolveCourseContext(claims);
    const role = normalizeLtiRole(claims["https://purl.imsglobal.org/spec/lti/claim/roles"]);
    const displayName = resolveDisplayName(claims);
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
      name: displayName,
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

export const syncCanvasRoster = mutation({
  args: {
    sectionId: v.id("sections"),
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
    const section = await ctx.db.get(args.sectionId);
    if (!section) {
      throw new Error("Canvas section not found");
    }
    if (section.source !== "canvas") {
      throw new Error("Section is not Canvas-backed");
    }
    if (!section.canvasIssuer) {
      throw new Error("Canvas issuer is not stored for this section");
    }
    const institutionKey =
      section.canvasInstitutionKey ??
      resolveCanvasInstitutionKey({
        issuer: section.canvasIssuer,
      });

    const activeMembers = args.members.filter((member) => {
      const status = (member.status || "Active").toLowerCase();
      return status === "active";
    });
    if (activeMembers.length === 0) {
      throw new Error("Canvas roster sync returned no active members");
    }

    const activeInstructorIds = new Set<Id<"users">>();
    const activeStudentIds = new Set<Id<"users">>();
    let chosenPrimaryInstructor: Id<"users"> | null = null;

    for (const member of activeMembers) {
      const role = normalizeLtiRole(member.roles);
      const displayName = resolveCanvasMemberDisplayName(member);
      const user = await upsertCanvasUser(
        ctx,
        {
          iss: section.canvasIssuer,
          sub: member.user_id,
          email: member.email,
          name: displayName,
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
        if (!chosenPrimaryInstructor) {
          chosenPrimaryInstructor = user._id;
        }
        activeInstructorIds.add(user._id);
        await ensureSectionInstructor(ctx, section._id, user._id, "canvas");
      } else {
        activeStudentIds.add(user._id);
        await ensureEnrollment(ctx, section._id, user._id);
      }
    }

    const currentInstructorRows = await ctx.db
      .query("sectionInstructors")
      .withIndex("by_section", (q) => q.eq("sectionId", section._id))
      .collect();
    for (const row of currentInstructorRows) {
      if (activeInstructorIds.has(row.instructorId)) {
        if (row.removedAt !== undefined) {
          await ctx.db.patch(row._id, { removedAt: undefined, source: "canvas" });
        }
        continue;
      }
      if (row.source !== "canvas") {
        continue;
      }
      if (row.removedAt === undefined) {
        await softRemoveSectionInstructor(ctx, section._id, row.instructorId);
      }
    }

    const currentEnrollments = await ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", section._id))
      .collect();
    for (const enrollment of currentEnrollments) {
      if (activeStudentIds.has(enrollment.studentId)) {
        if (enrollment.removedAt !== undefined) {
          await ctx.db.patch(enrollment._id, { removedAt: undefined });
        }
        continue;
      }
      if (enrollment.removedAt === undefined) {
        await softRemoveEnrollment(ctx, section._id, enrollment.studentId);
      }
    }

    const refreshedSection = await ctx.db.get(section._id);
    if (refreshedSection && chosenPrimaryInstructor && refreshedSection.teacherId !== chosenPrimaryInstructor) {
      const primaryStillActive = activeInstructorIds.has(refreshedSection.teacherId);
      if (!primaryStillActive) {
        await ctx.db.patch(refreshedSection._id, { teacherId: chosenPrimaryInstructor });
      }
    }

    await ctx.db.patch(section._id, { canvasRosterSyncedAt: Date.now() });
    return {
      ok: true as const,
      sectionId: section._id,
      instructorCount: activeInstructorIds.size,
      studentCount: activeStudentIds.size,
    };
  },
});

export const getCanvasCourseSnapshot = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const sessionSecret = env("LTI_GATEWAY_SESSION_SECRET");
    if (!sessionSecret) {
      throw new Error("LTI_GATEWAY_SESSION_SECRET is not configured");
    }
    const session = await verifyGatewaySessionToken(args.gatewaySessionToken, sessionSecret);
    if (!session) {
      throw new Error("Invalid gateway session");
    }
    if (session.sectionId && session.sectionId !== args.sectionId) {
      throw new Error("Gateway session does not match section");
    }
    const snapshot = await getSectionInstructorSnapshot(ctx, args.sectionId);
    if (!snapshot) return null;
    if (snapshot.section.canvasCourseId && snapshot.section.canvasCourseId !== session.courseId) {
      throw new Error("Gateway session does not match Canvas course");
    }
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
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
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
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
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
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
    });
    return await getCanvasAttendanceStatusForSection(ctx, args.sectionId);
  },
});

export const startCanvasAttendance = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });

    const now = Date.now();
    const { startMs, nextStartMs } = getEasternDayBounds(now);
    const existingClassDay = await ctx.db
      .query("classDays")
      .withIndex("by_section_date", (q) =>
        q
          .eq("sectionId", args.sectionId)
          .gte("date", startMs)
          .lt("date", nextStartMs)
      )
      .first();

    const attendanceCode = Math.floor(1000 + Math.random() * 9000).toString();
    const attendanceCodeExpiresAt = now + 24 * 60 * 60 * 1000;

    if (existingClassDay) {
      await ctx.db.patch(existingClassDay._id, {
        attendanceCode,
        attendanceCodeExpiresAt,
      });
      return {
        classDayId: existingClassDay._id,
        ...(await getCanvasAttendanceStatusForSection(ctx, args.sectionId)),
      };
    }

    const classDayId = await ctx.db.insert("classDays", {
      sectionId: args.sectionId,
      date: startMs,
      attendanceCode,
      attendanceCodeExpiresAt,
    });

    return {
      classDayId,
      ...(await getCanvasAttendanceStatusForSection(ctx, args.sectionId)),
    };
  },
});

export const checkInCanvasAttendance = mutation({
  args: {
    sectionId: v.id("sections"),
    attendanceCode: v.string(),
    gatewaySessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "student",
    });
    if (user.role !== "STUDENT") throw new ConvexError("Only students can check in.");

    const code = args.attendanceCode.trim();
    if (!/^[0-9]{4}$/.test(code)) {
      return { ok: false as const, error: "Enter the 4-digit code from your instructor." };
    }

    const now = Date.now();
    const WINDOW_MS = 30 * 60 * 1000;
    const MAX_ATTEMPTS = 6;
    const BLOCK_MS = 30 * 60 * 1000;
    const key = `canvas-checkin:${args.sectionId}`;
    const buckets = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_key", (q) => q.eq("userId", user._id).eq("key", key))
      .order("desc")
      .collect();
    let bucket = buckets.find((row) => now - row.windowStart < WINDOW_MS) ?? null;
    const blocked = buckets.find((row) => row.blockedUntil && row.blockedUntil > now);
    if (blocked) {
      return {
        ok: false as const,
        error: "Too many attempts. Please wait 30 minutes and try again.",
        attemptsLeft: 0,
        blockedUntil: blocked.blockedUntil,
      };
    }
    if (!bucket) {
      const id = await ctx.db.insert("rateLimits", {
        userId: user._id,
        key,
        windowStart: now,
        count: 0,
        blockedUntil: undefined,
      });
      bucket = await ctx.db.get(id);
    }
    if (!bucket) throw new Error("Unable to create check-in rate limit");

    async function recordFailure(error: string) {
      const nextCount = bucket!.count + 1;
      const blockedUntil = nextCount > MAX_ATTEMPTS ? now + BLOCK_MS : undefined;
      await ctx.db.patch(bucket!._id, { count: nextCount, blockedUntil });
      const attemptsLeft = Math.max(0, MAX_ATTEMPTS - nextCount);
      return {
        ok: false as const,
        error:
          blockedUntil === undefined
            ? `${error} (${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} remaining)`
            : "Too many attempts. Please wait 30 minutes and try again.",
        attemptsLeft,
        blockedUntil,
      };
    }

    const matchingClassDays = await ctx.db
      .query("classDays")
      .withIndex("by_attendance_code", (q) => q.eq("attendanceCode", code))
      .collect();
    const classDay = matchingClassDays.find((candidate) => candidate.sectionId === args.sectionId) ?? null;
    if (!classDay || classDay.sectionId !== args.sectionId) {
      return await recordFailure("Invalid code. Please check the code and try again.");
    }
    if (classDay.attendanceCodeExpiresAt && classDay.attendanceCodeExpiresAt < now) {
      return await recordFailure("This code has expired. Ask your instructor for a new one.");
    }

    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", args.sectionId).eq("studentId", user._id)
      )
      .first();
    if (!enrollment || enrollment.removedAt !== undefined) {
      return await recordFailure("You are not enrolled in this Canvas course.");
    }

    const existingRecord = await ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", classDay._id).eq("studentId", user._id)
      )
      .first();
    if (existingRecord?.status === "PRESENT") {
      return { ok: false as const, error: "You already checked in for this class.", attemptsLeft: Math.max(0, MAX_ATTEMPTS - bucket.count) };
    }
    if (existingRecord) {
      await ctx.db.patch(existingRecord._id, { status: "PRESENT" });
      await ctx.db.patch(bucket._id, { count: 0, windowStart: now, blockedUntil: undefined });
      await ctx.db.patch(classDay._id, { hasActivity: true });
      return { ok: true as const, recordId: existingRecord._id };
    }

    const recordId = await ctx.db.insert("attendanceRecords", {
      classDayId: classDay._id,
      studentId: user._id,
      status: "PRESENT",
    });
    await ctx.db.patch(bucket._id, { count: 0, windowStart: now, blockedUntil: undefined });
    await ctx.db.patch(classDay._id, { hasActivity: true });
    return { ok: true as const, recordId };
  },
});

async function getCanvasActiveClassDaysForSection(
  ctx: QueryCtx,
  sectionId: Id<"sections">
): Promise<Doc<"classDays">[]> {
  const classDays = await ctx.db
    .query("classDays")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();

  const active = await Promise.all(
    classDays.map(async (classDay) => {
      if (classDay.hasActivity === true) return classDay as Doc<"classDays">;
      const [attendance, manual] = await Promise.all([
        ctx.db
          .query("attendanceRecords")
          .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
          .first(),
        ctx.db
          .query("manualStatusChanges")
          .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
          .first(),
      ]);
      return attendance || manual ? (classDay as Doc<"classDays">) : null;
    })
  );

  return active.filter((day): day is Doc<"classDays"> => Boolean(day));
}

async function getCanvasSectionHistoryForSection(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  offset: number,
  limit: number
) {
  const now = Date.now();
  const allClassDays = (await getCanvasActiveClassDaysForSection(ctx, sectionId))
    .sort((a, b) => (a.date as number) - (b.date as number));
  const totalDays = allClassDays.length;
  const pageForDisplay = allClassDays.slice(offset, offset + limit);
  const classDayIds = pageForDisplay.map((classDay) => classDay._id as Id<"classDays">);

  const enrollments = await ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();
  const studentIds = enrollments.map((enrollment) => enrollment.studentId as Id<"users">);
  const enrollmentByStudent = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment]));
  const students = (await Promise.all(studentIds.map((id) => ctx.db.get(id))))
    .filter((student): student is Doc<"users"> => Boolean(student));

  const attendanceRecords = classDayIds.length > 0
    ? (await Promise.all(
        classDayIds.map((id) =>
          ctx.db.query("attendanceRecords").withIndex("by_classDay", (q) => q.eq("classDayId", id)).collect()
        )
      )).flat()
    : [];
  const manualChanges = classDayIds.length > 0
    ? (await Promise.all(
        classDayIds.map((id) =>
          ctx.db.query("manualStatusChanges").withIndex("by_classDay", (q) => q.eq("classDayId", id)).collect()
        )
      )).flat()
    : [];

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

  const allClassDayIds = allClassDays.map((classDay) => classDay._id as Id<"classDays">);
  const allAttendance = allClassDayIds.length > 0
    ? (await Promise.all(
        allClassDayIds.map((id) =>
          ctx.db.query("attendanceRecords").withIndex("by_classDay", (q) => q.eq("classDayId", id)).collect()
        )
      )).flat()
    : [];
  const allManual = allClassDayIds.length > 0
    ? (await Promise.all(
        allClassDayIds.map((id) =>
          ctx.db.query("manualStatusChanges").withIndex("by_classDay", (q) => q.eq("classDayId", id)).collect()
        )
      )).flat()
    : [];
  const allAttendanceMap = new Map<string, Doc<"attendanceRecords">>();
  for (const record of allAttendance) allAttendanceMap.set(`${record.classDayId}-${record.studentId}`, record as Doc<"attendanceRecords">);
  const allManualMap = new Map<string, Doc<"manualStatusChanges">>();
  for (const change of allManual) allManualMap.set(`${change.classDayId}-${change.studentId}`, change as Doc<"manualStatusChanges">);

  const resolveStatus = (
    classDay: Doc<"classDays">,
    student: Doc<"users">,
    attendance: Doc<"attendanceRecords"> | undefined,
    manual: Doc<"manualStatusChanges"> | undefined
  ) => {
    const originalStatus = attendance?.status || "BLANK";
    const hasManual = !!manual && manual.status !== "BLANK";
    let effectiveStatus = hasManual ? manual!.status : originalStatus;
    if (!hasManual && (!attendance || attendance.status === "BLANK")) {
      const { nextStartMs } = getEasternDayBounds(classDay.date as number);
      const enrollment = enrollmentByStudent.get(student._id);
      const wasEnrolledByDay = !!enrollment && enrollment.createdAt <= nextStartMs && (!enrollment.removedAt || enrollment.removedAt > nextStartMs);
      if (now >= nextStartMs) effectiveStatus = wasEnrolledByDay ? "ABSENT" : "NOT_JOINED";
    }
    return {
      status: effectiveStatus,
      originalStatus,
      isManual: hasManual,
      manualChange: hasManual
        ? {
            status: manual!.status,
            teacherName: teacherNameById.get(manual!.teacherId) || "Instructor",
            createdAt: manual!.createdAt,
          }
        : undefined,
    };
  };

  const absencesByStudentId = new Map<string, number>();
  for (const student of students) {
    let count = 0;
    for (const classDay of allClassDays) {
      const key = `${classDay._id}-${student._id}`;
      const effective = resolveStatus(classDay, student, allAttendanceMap.get(key), allManualMap.get(key));
      if (effective.status === "ABSENT") count += 1;
    }
    absencesByStudentId.set(student._id as string, count);
  }

  return {
    students: students.map((student) => ({
      id: student._id,
      firstName: student.firstName,
      lastName: student.lastName,
      email: student.email,
      totalAbsences: absencesByStudentId.get(student._id as string) || 0,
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
        return {
          classDayId: classDay._id,
          studentId: student._id,
          ...resolveStatus(classDay, student, attendanceMap.get(key), manualChangeMap.get(key)),
        };
      }),
    })),
    totalDays,
    offset,
    limit,
  };
}

export const getCanvasSectionHistory = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    offset: v.number(),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    return await getCanvasSectionHistoryForSection(ctx, args.sectionId, args.offset, args.limit);
  },
});

export const getCanvasStudentHistory = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    offset: v.number(),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "student",
    });
    const section = await ctx.db.get(args.sectionId);
    const sectionHistory = await getCanvasSectionHistoryForSection(ctx, args.sectionId, args.offset, args.limit);
    const studentRecords = sectionHistory.records.find((record: any) => String(record.studentId) === String(user._id));
    const total = sectionHistory.students.find((student: any) => String(student.id) === String(user._id))?.totalAbsences ?? 0;
    return {
      sections: [{ id: args.sectionId, title: section?.title ?? "Course" }],
      days: sectionHistory.days.map((day: any) => ({ date: day.date })),
      records: [{
        sectionId: args.sectionId,
        byDate: Object.fromEntries(
          sectionHistory.days.map((day: any, index: number) => {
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
      offset: args.offset,
      limit: args.limit,
    };
  },
});

export const exportCanvasSectionHistory = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });

    const history = await getCanvasSectionHistoryForSection(ctx, args.sectionId, 0, 10000);
    return {
      days: history.days.map((day: { date: string }) => day.date),
      rows: history.students.map((student: { id: string; firstName: string; lastName: string; email: string }) => {
        const recordRow = history.records.find((record: { studentId: string }) => String(record.studentId) === String(student.id));
        return {
          firstName: student.firstName,
          lastName: student.lastName,
          email: student.email,
          statuses: history.days.map((_day: unknown, index: number) => recordRow?.records?.[index]?.status ?? "BLANK"),
        };
      }),
    };
  },
});

export const updateCanvasManualStatus = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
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
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const classDay = await ctx.db.get(args.classDayId);
    if (!classDay || classDay.sectionId !== args.sectionId) {
      throw new Error("Class day not found");
    }
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", args.sectionId).eq("studentId", args.studentId)
      )
      .first();
    if (!enrollment) {
      throw new Error("Student is not in this Canvas course");
    }

    if (args.status === "BLANK") {
      const originalRecord = await ctx.db
        .query("attendanceRecords")
        .withIndex("by_classDay_student", (q) =>
          q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
        )
        .first();
      if (originalRecord && originalRecord.status !== "BLANK") {
        throw new Error("Cannot change to BLANK once a non-blank status is recorded");
      }
      if ((classDay.date as number) < getEasternStartOfDay()) {
        throw new Error("Cannot change to BLANK after the day has passed");
      }
      const existing = await ctx.db
        .query("manualStatusChanges")
        .withIndex("by_classDay_student", (q) =>
          q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
        )
        .first();
      if (existing) {
        await ctx.db.delete(existing._id);
        return { ok: true as const };
      }
      return { ok: true as const };
    }

    const existingManualChange = await ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
      )
      .first();

    if (existingManualChange) {
      await ctx.db.patch(existingManualChange._id, {
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
    } else {
      await ctx.db.insert("manualStatusChanges", {
        classDayId: args.classDayId,
        studentId: args.studentId,
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
    }
    await ctx.db.patch(args.classDayId, { hasActivity: true });
    return { ok: true as const };
  },
});

export const startCanvasWordCloud = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    prompt: v.string(),
    showPromptToStudents: v.optional(v.boolean()),
    allowMultipleAnswers: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const prompt = args.prompt.trim();
    if (prompt.length === 0 || prompt.length > 500) throw new Error("Prompt must be 1-500 chars");
    const rl = await checkAndIncrementRateLimit(ctx, user._id, `canvas-wc:start:${args.sectionId}` as any, 5 * 60 * 1000, 60);
    if (!rl.allowed) throw new Error("Rate limited. Please wait a moment and try again.");
    const existing = await ctx.db
      .query("wordCloudSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    if (existing) await ctx.db.patch(existing._id, { closedAt: Date.now() });
    return await ctx.db.insert("wordCloudSessions", {
      sectionId: args.sectionId,
      prompt,
      showPromptToStudents: args.showPromptToStudents ?? true,
      allowMultipleAnswers: args.allowMultipleAnswers ?? false,
      createdAt: Date.now(),
      instructorLastSeenAt: Date.now(),
    });
  },
});

export const startCanvasPoll = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    prompt: v.string(),
    options: v.array(v.string()),
    showResults: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const prompt = args.prompt.trim();
    const options = args.options.map((option) => option.trim()).filter(Boolean);
    if (prompt.length === 0 || prompt.length > 500) throw new Error("Prompt must be 1-500 chars");
    if (options.length < 2 || options.length > 20) throw new Error("Provide 2-20 options");
    const rl = await checkAndIncrementRateLimit(ctx, user._id, `canvas-poll:start:${args.sectionId}` as any, 5 * 60 * 1000, 60);
    if (!rl.allowed) throw new Error("Rate limited. Please wait a moment and try again.");
    const existing = await ctx.db
      .query("pollSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    if (existing) await ctx.db.patch(existing._id, { closedAt: Date.now() });
    return await ctx.db.insert("pollSessions", {
      sectionId: args.sectionId,
      prompt,
      optionsJson: JSON.stringify(options),
      showResults: args.showResults ?? true,
      createdAt: Date.now(),
      instructorLastSeenAt: Date.now(),
    });
  },
});

export const startCanvasBiblePassage = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    reference: v.string(),
    translationId: v.string(),
    translationName: v.string(),
    text: v.string(),
    versesJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const reference = args.reference.trim();
    if (reference.length === 0 || reference.length > 80) throw new Error("Reference must be 1-80 characters");
    if (args.text.trim().length === 0) throw new Error("Passage text is required");
    const rl = await checkAndIncrementRateLimit(ctx, user._id, `canvas-bible:start:${args.sectionId}` as any, 10 * 60 * 1000, 30);
    if (!rl.allowed) throw new Error("Rate limited. Please wait a moment and try again.");
    const existing = await ctx.db
      .query("biblePassageSessions")
      .withIndex("by_section_active", (q) => q.eq("sectionId", args.sectionId).eq("closedAt", undefined))
      .first();
    if (existing) await ctx.db.patch(existing._id, { closedAt: Date.now() });
    return await ctx.db.insert("biblePassageSessions", {
      sectionId: args.sectionId,
      reference,
      translationId: args.translationId,
      translationName: args.translationName,
      text: args.text,
      versesJson: args.versesJson,
      createdAt: Date.now(),
      closedAt: undefined,
      instructorLastSeenAt: Date.now(),
    });
  },
});

export const updateCanvasBiblePassage = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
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
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Bible passage session not found");
    const reference = args.reference.trim();
    if (reference.length === 0 || reference.length > 80) throw new Error("Reference must be 1-80 characters");
    if (args.text.trim().length === 0) throw new Error("Passage text is required");
    await ctx.db.patch(args.sessionId, {
      reference,
      translationId: args.translationId,
      translationName: args.translationName,
      text: args.text,
      versesJson: args.versesJson,
      instructorLastSeenAt: Date.now(),
    });
    return args.sessionId;
  },
});

export const getCanvasActiveInteractive = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    tick: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "student",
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
      .sort((a, b) => ((b.session.createdAt as number) || 0) - ((a.session.createdAt as number) || 0));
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
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("biblePassageSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Bible passage session not found");
    return session;
  },
});

export const submitCanvasWordCloudAnswer = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("wordCloudSessions"),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "student",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId || session.closedAt !== undefined) throw new Error("Word cloud session not found");
    const text = args.text.trim();
    if (text.length === 0) throw new Error("Text required");
    if (text.length > 25) throw new Error("Max 25 characters");
    const existingAnswers = await ctx.db
      .query("wordCloudAnswers")
      .withIndex("by_session_student", (q) => q.eq("sessionId", args.sessionId).eq("studentId", user._id))
      .collect();
    if (!session.allowMultipleAnswers && existingAnswers.length > 0) throw new Error("Multiple answers not allowed");
    if (existingAnswers.some((answer) => answer.text.toLowerCase() === text.toLowerCase())) throw new Error("You already submitted this word");
    return await ctx.db.insert("wordCloudAnswers", {
      sessionId: args.sessionId,
      studentId: user._id,
      text,
      createdAt: Date.now(),
    });
  },
});

export const submitCanvasPollAnswer = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("pollSessions"),
    optionIdx: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "student",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId || session.closedAt !== undefined) throw new Error("Poll session not found");
    const options = JSON.parse(String(session.optionsJson ?? "[]")) as string[];
    if (!Number.isInteger(args.optionIdx) || args.optionIdx < 0 || args.optionIdx >= options.length) throw new Error("Invalid poll option");
    const existing = await ctx.db
      .query("pollAnswers")
      .withIndex("by_session_student", (q) => q.eq("sessionId", args.sessionId).eq("studentId", user._id))
      .first();
    if (existing) throw new Error("You already voted");
    return await ctx.db.insert("pollAnswers", {
      sessionId: args.sessionId,
      studentId: user._id,
      optionIdx: args.optionIdx,
      createdAt: Date.now(),
    });
  },
});

export const getCanvasWordCloudResults = query({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("wordCloudSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Word cloud session not found");
    const answers = await ctx.db.query("wordCloudAnswers").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)).collect();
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
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("pollSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Poll session not found");
    const answers = await ctx.db.query("pollAnswers").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)).collect();
    const options = JSON.parse(String(session.optionsJson ?? "[]")) as string[];
    return {
      session,
      results: options.map((option, index) => ({
        option,
        count: answers.filter((answer) => answer.optionIdx === index).length,
      })),
      totalAnswers: answers.length,
    };
  },
});

export const heartbeatCanvasActivity = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    kind: v.union(v.literal("wordcloud"), v.literal("poll"), v.literal("bible")),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const now = Date.now();
    if (args.kind === "wordcloud") {
      const session = await ctx.db.get(args.sessionId as Id<"wordCloudSessions">);
      if (!session || session.sectionId !== args.sectionId) throw new Error("Word cloud session not found");
      await ctx.db.patch(session._id, { instructorLastSeenAt: now });
      return { ok: true };
    }
    if (args.kind === "bible") {
      const session = await ctx.db.get(args.sessionId as Id<"biblePassageSessions">);
      if (!session || session.sectionId !== args.sectionId) throw new Error("Bible passage session not found");
      await ctx.db.patch(session._id, { instructorLastSeenAt: now });
      return { ok: true };
    }
    const session = await ctx.db.get(args.sessionId as Id<"pollSessions">);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Poll session not found");
    await ctx.db.patch(session._id, { instructorLastSeenAt: now });
    return { ok: true };
  },
});

export const closeCanvasActivity = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    kind: v.union(v.literal("wordcloud"), v.literal("poll"), v.literal("bible")),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const now = Date.now();
    if (args.kind === "wordcloud") {
      const session = await ctx.db.get(args.sessionId as Id<"wordCloudSessions">);
      if (!session || session.sectionId !== args.sectionId) throw new Error("Word cloud session not found");
      await ctx.db.patch(session._id, { closedAt: now });
      return { ok: true };
    }
    if (args.kind === "bible") {
      const session = await ctx.db.get(args.sessionId as Id<"biblePassageSessions">);
      if (!session || session.sectionId !== args.sectionId) throw new Error("Bible passage session not found");
      await ctx.db.patch(session._id, { closedAt: now });
      return { ok: true };
    }
    const session = await ctx.db.get(args.sessionId as Id<"pollSessions">);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Poll session not found");
    await ctx.db.patch(session._id, { closedAt: now });
    return { ok: true };
  },
});

export const toggleCanvasPollResults = mutation({
  args: {
    sectionId: v.id("sections"),
    gatewaySessionToken: v.string(),
    sessionId: v.id("pollSessions"),
  },
  handler: async (ctx, args) => {
    await requireCanvasSessionForSection(ctx, {
      sectionId: args.sectionId,
      gatewaySessionToken: args.gatewaySessionToken,
      role: "teacher",
    });
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.sectionId !== args.sectionId) throw new Error("Poll session not found");
    await ctx.db.patch(args.sessionId, { showResults: !session.showResults });
    return { ok: true, showResults: !session.showResults };
  },
});

export const getDevGatewayLaunchContext = mutation({
  args: {
    gatewaySecret: v.string(),
    courseId: v.optional(v.string()),
    role: v.union(v.literal("teacher"), v.literal("student")),
  },
  handler: async (ctx, args) => {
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
      const sections = await ctx.db.query("sections").withIndex("by_canvasCourseId").collect();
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
