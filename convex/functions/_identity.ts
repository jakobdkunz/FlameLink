import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type IdentityProvider = "canvas" | "sso";

export type IdentityLinkInput = {
  provider: IdentityProvider;
  institutionKey: string;
  issuer: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  canvasDeploymentId?: string;
  canvasCourseId?: string;
};

type CurrentIdentity = {
  tokenIdentifier?: string;
  issuer?: string;
  subject?: string;
  email?: string;
  emailVerified?: boolean;
};

export function normalizeEmail(email: string | undefined | null) {
  const clean = email?.trim().toLowerCase();
  return clean && clean.length > 0 ? clean : undefined;
}

export function normalizeIdentityPart(value: string | undefined | null, fallback: string) {
  const clean = value?.trim();
  return clean && clean.length > 0 ? clean : fallback;
}

export function resolveSsoIdentityParts(identity: CurrentIdentity) {
  const issuer = normalizeIdentityPart(identity.issuer, "sso:unknown");
  const subject = normalizeIdentityPart(identity.subject, identity.tokenIdentifier ?? "");
  return { issuer, subject };
}

export function resolveCanvasInstitutionKey(params: {
  issuer: string;
  toolPlatformGuid?: string;
}) {
  return `canvas:${params.issuer}:${normalizeIdentityPart(params.toolPlatformGuid, "unknown-platform")}`;
}

export function readCanvasToolPlatformGuid(claims: Record<string, unknown>) {
  const platform = claims["https://purl.imsglobal.org/spec/lti/claim/tool_platform"];
  if (!platform || typeof platform !== "object") return undefined;
  const guid = (platform as { guid?: unknown }).guid;
  return typeof guid === "string" ? guid : undefined;
}

export async function getUserByIdentityLink(
  ctx: QueryCtx | MutationCtx,
  provider: IdentityProvider,
  issuer: string,
  subject: string
) {
  const link = await ctx.db
    .query("identityLinks")
    .withIndex("by_provider_issuer_subject", (q) =>
      q.eq("provider", provider).eq("issuer", issuer).eq("subject", subject)
    )
    .first();
  if (!link) return null;
  const user = await ctx.db.get(link.userId);
  return user ? { user, link } : null;
}

// One Convex deployment serves one university. Email is unique within that
// deployment; provider links retain stable identities when an email changes.
export async function findUserByEmail(
  ctx: QueryCtx | MutationCtx,
  email: string
) {
  const users = await ctx.db.query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .take(2);
  if (users.length > 1) throw new Error("Multiple accounts use this email; resolve the duplicate before sign-in");
  return users[0] ?? null;
}

export function assertIdentityEmailMatchesUser(user: Doc<"users">, email: string) {
  if (normalizeEmail(user.email) !== email) {
    throw new Error("Identity email does not match the linked user account");
  }
}

export async function upsertIdentityLink(
  ctx: MutationCtx,
  userId: Id<"users">,
  input: IdentityLinkInput
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("identityLinks")
    .withIndex("by_provider_issuer_subject", (q) =>
      q.eq("provider", input.provider).eq("issuer", input.issuer).eq("subject", input.subject)
    )
    .first();

  if (existing) {
    if (existing.userId !== userId) {
      throw new Error("Identity is already linked to a different user account");
    }
    await ctx.db.patch(existing._id, {
      institutionKey: input.institutionKey,
      email: input.email,
      emailVerified: input.emailVerified,
      canvasDeploymentId: input.canvasDeploymentId,
      canvasCourseId: input.canvasCourseId,
      lastSeenAt: now,
      updatedAt: now,
    });
    return existing._id;
  }

  return await ctx.db.insert("identityLinks", {
    userId,
    provider: input.provider,
    institutionKey: input.institutionKey,
    issuer: input.issuer,
    subject: input.subject,
    email: input.email,
    emailVerified: input.emailVerified,
    canvasDeploymentId: input.canvasDeploymentId,
    canvasCourseId: input.canvasCourseId,
    createdAt: now,
    updatedAt: now,
    lastSeenAt: now,
  });
}
