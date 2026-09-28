import { v } from "convex/values";
import { action, internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { assertIdentityEmailMatchesUser, findUserByInstitutionEmail, getUserByIdentityLink, normalizeEmail, resolveSsoIdentityParts, upsertIdentityLink } from "./_identity";
import { nameUpdate } from "./_identityPolicy";

const roleValidator = v.union(v.literal("TEACHER"), v.literal("STUDENT"));

type WorkosUser = {
  id: string;
  email: string;
  email_verified?: boolean;
  first_name?: string | null;
  last_name?: string | null;
};

type WorkosSession = {
  id: string;
  user_id: string;
  auth_method?: string;
  status: string;
};

async function workosGet<T>(path: string, apiKey: string): Promise<T> {
  const response = await fetch(`https://api.workos.com${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`WorkOS profile check failed (${response.status})`);
  return await response.json() as T;
}

// The browser cannot state whether its WorkOS account name came from SSO.
// Verify both the signed session and its authentication method at WorkOS.
export const syncCurrentUser = action({
  args: { role: roleValidator },
  returns: v.id("users"),
  handler: async (ctx, args): Promise<Id<"users">> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity?.subject || !identity.tokenIdentifier) throw new Error("Unauthenticated");
    const sessionId = identity.sid;
    if (typeof sessionId !== "string" || !sessionId) throw new Error("WorkOS session ID is missing");
    const apiKey = process.env.WORKOS_API_KEY;
    if (!apiKey) throw new Error("WorkOS profile verification is not configured");

    const user = await workosGet<WorkosUser>(`/user_management/users/${encodeURIComponent(identity.subject)}`, apiKey);
    if (user.id !== identity.subject) throw new Error("WorkOS user does not match the signed session");
    const email = normalizeEmail(user.email);
    if (!email || user.email_verified !== true) throw new Error("A verified WorkOS email is required");

    let after: string | null = null;
    let session: WorkosSession | undefined;
    for (let page = 0; page < 5 && !session; page += 1) {
      const params = new URLSearchParams({ limit: "100", order: "desc" });
      if (after) params.set("after", after);
      const result = await workosGet<{ data: WorkosSession[]; list_metadata?: { after?: string | null } }>(
        `/user_management/users/${encodeURIComponent(user.id)}/sessions?${params}`,
        apiKey,
      );
      session = result.data.find((candidate) => candidate.id === sessionId);
      after = result.list_metadata?.after ?? null;
      if (!after) break;
    }
    if (!session || session.user_id !== user.id || session.status !== "active" || !session.auth_method) {
      throw new Error("The current WorkOS session could not be verified");
    }

    const source = session.auth_method.toLowerCase() === "sso" ? "sso" : "workos";
    return await ctx.runMutation(internal.functions.workos.applyVerifiedName, {
      role: args.role,
      email,
      firstName: user.first_name?.trim() ?? "",
      lastName: user.last_name?.trim() ?? "",
      source,
      issuer: identity.issuer,
      subject: identity.subject,
      tokenIdentifier: identity.tokenIdentifier,
    });
  },
});

export const applyVerifiedName = internalMutation({
  args: {
    role: roleValidator,
    email: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    source: v.union(v.literal("workos"), v.literal("sso")),
    issuer: v.string(),
    subject: v.string(),
    tokenIdentifier: v.string(),
  },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const sso = resolveSsoIdentityParts(args);
    const linked = await getUserByIdentityLink(ctx, "sso", args.issuer, args.subject);
    let user = linked?.user ?? await ctx.db.query("users")
      .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", args.tokenIdentifier))
      .first();
    if (!user) user = await findUserByInstitutionEmail(ctx, sso.institutionKey, args.email);

    if (user) {
      const userId = user._id;
      if (user.role !== args.role) throw new Error(`Account is already registered as ${user.role}`);
      if (user.institutionKey !== undefined && user.institutionKey !== sso.institutionKey) {
        throw new Error("WorkOS identity belongs to a different institution than the matched account");
      }
      if (linked) assertIdentityEmailMatchesUser(user, args.email);
      const canvasLink = user.nameSource === undefined
        ? (await ctx.db.query("identityLinks").withIndex("by_user", (q) => q.eq("userId", userId)).take(20))
          .some((link) => link.provider === "canvas")
        : false;
      const updates = nameUpdate(
        { ...user, nameSource: user.nameSource ?? (canvasLink ? "canvas" : undefined) },
        { firstName: args.firstName, lastName: args.lastName, source: args.source },
      );
      await ctx.db.patch(user._id, {
        ...updates,
        institutionKey: user.institutionKey ?? sso.institutionKey,
        tokenIdentifier: args.tokenIdentifier,
      });
    } else {
      const id = await ctx.db.insert("users", {
        email: args.email,
        firstName: "",
        lastName: "",
        role: args.role,
        institutionKey: sso.institutionKey,
        tokenIdentifier: args.tokenIdentifier,
      });
      user = await ctx.db.get(id);
      if (!user) throw new Error("Unable to create WorkOS account");
      await ctx.db.patch(id, nameUpdate(user, {
        firstName: args.firstName,
        lastName: args.lastName,
        source: args.source,
      }));
    }

    await upsertIdentityLink(ctx, user._id, {
      // Existing WorkOS links use this provider key; nameSource carries the
      // actual distinction between school SSO and email sign-in.
      provider: "sso",
      institutionKey: sso.institutionKey,
      issuer: args.issuer,
      subject: args.subject,
      email: args.email,
      emailVerified: true,
    });
    return user._id;
  },
});
