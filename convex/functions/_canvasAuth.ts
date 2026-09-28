import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getUserByIdentityLink } from "./_identity";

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

type CanvasClientScope =
  | "attendance:read:self"
  | "attendance:read:section"
  | "attendance:check_in:self"
  | "attendance:write:section"
  | "activities:read:section"
  | "activities:submit:self"
  | "activities:manage:section"
  | "settings:write:section";

type CanvasSessionPayload =
  | (GatewaySessionPayload & { kind?: undefined; scopes?: undefined; expiresAt?: undefined })
  | {
      kind: "canvas_client";
      sub: string;
      role: "teacher" | "student";
      issuer: string;
      audience: string;
      courseId: string;
      sectionId: string;
      scopes: CanvasClientScope[];
      issuedAt: number;
      expiresAt: number;
    };

const CANVAS_CLIENT_SCOPES = new Set<CanvasClientScope>([
  "attendance:read:self",
  "attendance:read:section",
  "attendance:check_in:self",
  "attendance:write:section",
  "activities:read:section",
  "activities:submit:self",
  "activities:manage:section",
  "settings:write:section",
]);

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

function parseCanvasSessionPayload(payload: Record<string, unknown>): CanvasSessionPayload | null {
  if (
    payload.kind === "canvas_client" &&
    typeof payload.sub === "string" &&
    (payload.role === "teacher" || payload.role === "student") &&
    typeof payload.issuer === "string" &&
    typeof payload.audience === "string" &&
    typeof payload.courseId === "string" &&
    typeof payload.sectionId === "string" &&
    Array.isArray(payload.scopes) &&
    payload.scopes.every((scope): scope is CanvasClientScope =>
      typeof scope === "string" && CANVAS_CLIENT_SCOPES.has(scope as CanvasClientScope)
    ) &&
    typeof payload.issuedAt === "number" &&
    typeof payload.expiresAt === "number"
  ) {
    return {
      kind: "canvas_client",
      sub: payload.sub,
      role: payload.role,
      issuer: payload.issuer,
      audience: payload.audience,
      courseId: payload.courseId,
      sectionId: payload.sectionId,
      scopes: payload.scopes,
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
    };
  }

  if (typeof payload.sub === "string" || payload.kind === undefined) {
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
  }

  return null;
}

export async function verifyGatewaySessionToken(token: string, secret: string): Promise<GatewaySessionPayload | null> {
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
    const payload = JSON.parse(base64UrlToString(encodedPayload)) as Record<string, unknown>;
    const parsed = parseCanvasSessionPayload(payload);
    if (!parsed || parsed.kind === "canvas_client") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function verifyCanvasSessionToken(token: string, secret: string): Promise<CanvasSessionPayload | null> {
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
    return parseCanvasSessionPayload(JSON.parse(base64UrlToString(encodedPayload)) as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function requireCanvasSessionForSection(
  ctx: QueryCtx | MutationCtx,
  args: {
    sectionId: Id<"sections">;
    canvasSessionToken: string;
    role?: "teacher" | "student";
    scope?: CanvasClientScope | readonly CanvasClientScope[];
  }
) {
  const sessionSecret = env("LTI_GATEWAY_SESSION_SECRET");
  if (!sessionSecret) {
    throw new Error("LTI_GATEWAY_SESSION_SECRET is not configured");
  }
  const session = await verifyCanvasSessionToken(args.canvasSessionToken, sessionSecret);
  if (!session) {
    throw new Error("Invalid Canvas session");
  }
  if (session.kind === "canvas_client") {
    if (session.expiresAt <= Date.now()) {
      throw new Error("Canvas client session expired");
    }
    const acceptedScopes = args.scope
      ? Array.isArray(args.scope) ? args.scope : [args.scope]
      : [];
    if (!acceptedScopes.some((scope) => session.scopes.includes(scope))) {
      throw new Error("Canvas client session missing required scope");
    }
  }
  return await requireSessionAssignment(ctx, args, session);
}

export async function requireGatewaySessionForSection(
  ctx: QueryCtx | MutationCtx,
  args: {
    sectionId: Id<"sections">;
    canvasSessionToken: string;
    role?: "teacher" | "student";
  }
) {
  const sessionSecret = env("LTI_GATEWAY_SESSION_SECRET");
  if (!sessionSecret) {
    throw new Error("LTI_GATEWAY_SESSION_SECRET is not configured");
  }
  const session = await verifyGatewaySessionToken(args.canvasSessionToken, sessionSecret);
  if (!session) {
    throw new Error("Invalid Canvas gateway session");
  }
  return await requireSessionAssignment(ctx, args, session);
}

async function requireSessionAssignment<TSession extends CanvasSessionPayload>(
  ctx: QueryCtx | MutationCtx,
  args: {
    sectionId: Id<"sections">;
    role?: "teacher" | "student";
  },
  session: TSession,
) {
  if (args.role && session.role !== args.role) {
    throw new Error("Canvas session role mismatch");
  }
  if (session.sectionId && session.sectionId !== args.sectionId) {
    throw new Error("Canvas session does not match section");
  }

  const section = await ctx.db.get(args.sectionId);
  if (!section) {
    throw new Error("Canvas section not found");
  }
  if (section.source !== "canvas" || (section.canvasIssuer && section.canvasIssuer !== session.issuer)) {
    throw new Error("Canvas session does not match this installation");
  }
  if (env("LTI_JWKS_URL")) {
    const approved = (env("LTI_ALLOWED_DEPLOYMENT_IDS") ?? "").split(",").map(id => id.trim());
    if (!section.canvasIssuer || !section.canvasDeploymentId || !approved.includes(section.canvasDeploymentId)) {
      throw new Error("Canvas deployment is not approved");
    }
  }
  if (section.archivedAt !== undefined && (session.role === "student" || "insert" in ctx.db)) {
    throw new Error("This course is archived. Ask an instructor to restore it.");
  }
  if (section.canvasCourseId && section.canvasCourseId !== session.courseId) {
    throw new Error("Canvas session does not match Canvas course");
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
