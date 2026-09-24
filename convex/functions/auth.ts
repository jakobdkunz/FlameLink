import * as rv from "./_returnValidators";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { DEMO_STUDENTS, DEMO_INSTRUCTORS, seedDemoDataHandler } from "./seed";
import {
  assertIdentityEmailMatchesUser,
  findUserByInstitutionEmail,
  getUserByIdentityLink,
  normalizeEmail,
  resolveSsoIdentityParts,
  upsertIdentityLink,
} from "./_identity";

// Build a set of valid demo emails for quick lookup
const VALID_DEMO_EMAILS: Set<string> = new Set([
  ...DEMO_STUDENTS.map(s => s.email),
  ...DEMO_INSTRUCTORS.map(i => i.email),
]);

async function requireMatchingIdentityEmail(ctx: MutationCtx, requestedEmail: string) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthenticated");
  const identityEmail = normalizeEmail(identity.email);
  const cleanEmail = normalizeEmail(requestedEmail);
  if (!identityEmail || !cleanEmail || identityEmail !== cleanEmail) {
    throw new Error("Forbidden");
  }
  return cleanEmail;
}

export const authenticateTeacher = mutation({
  returns: v.union(v.object({ teacher: v.union(rv.userDoc, v.null()) }), v.object({ found: v.boolean() })),
  args: {
    email: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cleanEmail = await requireMatchingIdentityEmail(ctx, args.email);

    // Try to find existing teacher
    let teacher = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", cleanEmail))
      .first();
    if (teacher?.role !== "TEACHER") teacher = null;

    if (teacher) {
      return { teacher };
    }

    // If names provided, create new teacher
    if (args.firstName && args.lastName) {
      const firstName = args.firstName.trim();
      const lastName = args.lastName.trim();
      
      if (!firstName || !lastName) {
        throw new Error("First and last name required");
      }

      const teacherId = await ctx.db.insert("users", {
        email: cleanEmail,
        firstName,
        lastName,
        role: "TEACHER",
      });
      teacher = await ctx.db.get(teacherId);

      return { teacher };
    }

    // Teacher not found and no names provided
    return { found: false };
  },
});

export const authenticateStudent = mutation({
  returns: v.object({ student: rv.userDoc }),
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    const cleanEmail = await requireMatchingIdentityEmail(ctx, args.email);

    const student = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", cleanEmail))
      .first();

    if (!student || student.role !== "STUDENT") {
      throw new Error("No student found with this email. Please ask your instructor to add you to a section.");
    }

    return { student };
  },
});

export const getUser = query({
  returns: v.union(rv.userDoc, v.null()),
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const requestedUser = await ctx.db.get(args.id);
    if (!requestedUser) return null;
    if (process.env.DEMO_MODE === "true" && VALID_DEMO_EMAILS.has(requestedUser.email)) {
      return requestedUser;
    }

    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthenticated");
    const sso = resolveSsoIdentityParts(identity);
    if (sso.subject) {
      const linked = await getUserByIdentityLink(ctx, "sso", sso.issuer, sso.subject);
      if (linked?.user._id === requestedUser._id) return requestedUser;
    }
    const identityEmail = normalizeEmail(identity.email);
    if (identityEmail) {
      const userByEmail = await findUserByInstitutionEmail(
        ctx,
        sso.institutionKey,
        identityEmail,
      );
      if (userByEmail?._id === requestedUser._id) return requestedUser;
    }
    if (identity.tokenIdentifier && identity.tokenIdentifier === requestedUser.tokenIdentifier) {
      return requestedUser;
    }
    throw new Error("Forbidden");
  },
});

/**
 * Get a user by email. In demo mode, allows lookup of any demo user.
 * In non-demo mode, this query is forbidden.
 */
export const getUserByEmail = query({
  returns: v.union(rv.userDoc, v.null()),
  args: { email: v.string() },
  handler: async (ctx, args) => {
    // This query is intended for demo flows only
    if (process.env.DEMO_MODE !== "true") {
      throw new Error("Forbidden");
    }
    const clean = args.email.trim().toLowerCase();
    
    // Only allow lookup of valid demo users
    if (!VALID_DEMO_EMAILS.has(clean)) {
      throw new Error("Forbidden: not a valid demo user email");
    }
    
    return await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", clean))
      .first();
  },
});

/**
 * Get the current user. In demo mode, accepts an optional demoUserEmail parameter
 * to specify which demo user to return.
 */
export const getCurrentUser = query({
  returns: v.union(rv.userDoc, v.null()),
  args: {
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // In demo mode, return the specified demo user or default
    if (process.env.DEMO_MODE === "true") {
      let demoEmail: string;
      
      if (args.demoUserEmail) {
        const clean = args.demoUserEmail.trim().toLowerCase();
        // Validate it's a known demo user
        if (VALID_DEMO_EMAILS.has(clean)) {
          demoEmail = clean;
        } else {
          // Fall back to default (James Mitchell for teacher context)
          demoEmail = DEMO_INSTRUCTORS[0].email;
        }
      } else {
        // Default to James Mitchell (first instructor)
        demoEmail = DEMO_INSTRUCTORS[0].email;
      }
      
      const user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", demoEmail))
        .first();
      
      return user;
    }
    
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const sso = resolveSsoIdentityParts(identity);
    const email = normalizeEmail(identity.email);

    if (sso.subject) {
      const linked = await getUserByIdentityLink(ctx, "sso", sso.issuer, sso.subject);
      if (linked) return linked.user;
    }
    
    if (email) {
      const userByEmail = await findUserByInstitutionEmail(ctx, sso.institutionKey, email);
      if (userByEmail) return userByEmail;
    }
    
    // Fall back to tokenIdentifier (for providers like WorkOS that don't include email in access token)
    const tokenId = identity.tokenIdentifier;
    if (tokenId) {
      const userByToken = await ctx.db
        .query("users")
        .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenId))
        .first();
      if (userByToken) return userByToken;
    }
    
    return null;
  },
});

/**
 * Get the current student user. In demo mode, accepts an optional demoUserEmail parameter.
 * This is specifically for student-facing queries.
 */
export const getCurrentStudent = query({
  returns: v.union(rv.userDoc, v.null()),
  args: {
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // In demo mode, return the specified demo student or default
    if (process.env.DEMO_MODE === "true") {
      let demoEmail: string;
      
      if (args.demoUserEmail) {
        const clean = args.demoUserEmail.trim().toLowerCase();
        // Validate it's a known demo student
        const isValidStudent = DEMO_STUDENTS.some(s => s.email === clean);
        if (isValidStudent) {
          demoEmail = clean;
        } else {
          // Fall back to default (Alice Anderson)
          demoEmail = DEMO_STUDENTS[0].email;
        }
      } else {
        // Default to Alice Anderson (first student)
        demoEmail = DEMO_STUDENTS[0].email;
      }
      
      const user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", demoEmail))
        .first();
      
      return user;
    }
    
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const sso = resolveSsoIdentityParts(identity);
    const email = normalizeEmail(identity.email);

    if (sso.subject) {
      const linked = await getUserByIdentityLink(ctx, "sso", sso.issuer, sso.subject);
      if (linked && linked.user.role === "STUDENT") return linked.user;
    }
    
    if (email) {
      const userByEmail = await findUserByInstitutionEmail(ctx, sso.institutionKey, email);
      if (userByEmail && userByEmail.role === "STUDENT") return userByEmail;
    }
    
    // Fall back to tokenIdentifier
    const tokenId = identity.tokenIdentifier;
    if (tokenId) {
      const userByToken = await ctx.db
        .query("users")
        .withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenId))
        .first();
      if (userByToken && userByToken.role === "STUDENT") return userByToken;
    }
    
    return null;
  },
});

export const upsertCurrentUser = mutation({
  returns: v.id("users"),
  args: {
    role: v.union(v.literal("TEACHER"), v.literal("STUDENT")),
    // Email passed from frontend (needed for providers like WorkOS where JWT doesn't include email)
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null as unknown as Id<'users'>;

    const sso = resolveSsoIdentityParts(identity);

    // Get tokenIdentifier for WorkOS/custom auth providers
    const tokenIdentifier = identity.tokenIdentifier;
    
    // A browser-provided email may create a new account, but only a signed
    // identity email may claim an existing account by email address.
    const identityEmail = normalizeEmail(identity.email);
    const requestedEmail = normalizeEmail(args.email);
    if (identityEmail && requestedEmail && identityEmail !== requestedEmail) {
      throw new Error("Email does not match authenticated identity");
    }
    const email = identityEmail ?? requestedEmail;
    const subject = sso.subject || tokenIdentifier || email;
    if (!email && !subject) return null as unknown as Id<'users'>;

    let existing = subject
      ? (await getUserByIdentityLink(ctx, "sso", sso.issuer, subject))?.user ?? null
      : null;
    
    if (!existing && tokenIdentifier) {
      existing = await ctx.db.query("users").withIndex("by_tokenIdentifier", (q) => q.eq("tokenIdentifier", tokenIdentifier)).first();
      if (existing && identityEmail) assertIdentityEmailMatchesUser(existing, identityEmail);
    }

    if (!existing && identityEmail) {
      existing = await findUserByInstitutionEmail(ctx, sso.institutionKey, identityEmail);
    }

    if (existing) {
      if (existing.role !== args.role) {
        throw new Error(`Account is already registered as ${existing.role}`);
      }

      // Keep identity metadata fresh, but never silently change account role.
      const updates: Record<string, string> = {};
      if (existing.institutionKey === undefined) updates.institutionKey = sso.institutionKey;
      if (existing.institutionKey !== undefined && existing.institutionKey !== sso.institutionKey) {
        throw new Error("SSO identity belongs to a different institution than the matched user account");
      }
      if (tokenIdentifier && existing.tokenIdentifier !== tokenIdentifier) updates.tokenIdentifier = tokenIdentifier;
      if (Object.keys(updates).length > 0) {
        await ctx.db.patch(existing._id as Id<"users">, updates);
      }
      if (subject) {
        await upsertIdentityLink(ctx, existing._id as Id<"users">, {
          provider: "sso",
          institutionKey: sso.institutionKey,
          issuer: sso.issuer,
          subject,
          email,
          emailVerified: identity.emailVerified,
        });
      }
      return existing._id;
    }

    // Create new user
    if (!email) return null as unknown as Id<'users'>;
    
    const name = (identity.name || "").trim();
    const [firstNameFromToken, ...rest] = name ? name.split(" ") : [identity.givenName || "", identity.familyName || ""];
    const created = await ctx.db.insert("users", {
      email,
      firstName: args.firstName || firstNameFromToken || identity.givenName || "",
      lastName: args.lastName || rest.join(" ") || identity.familyName || "",
      role: args.role,
      institutionKey: sso.institutionKey,
      tokenIdentifier: tokenIdentifier || undefined,
    });
    if (subject) {
      await upsertIdentityLink(ctx, created as Id<"users">, {
        provider: "sso",
        institutionKey: sso.institutionKey,
        issuer: sso.issuer,
        subject,
        email,
        emailVerified: identity.emailVerified,
      });
    }
    return created;
  },
});

/**
 * Ensure demo data exists. Call this from the frontend when in demo mode.
 * This mutation is idempotent - if demo data already exists, it does nothing.
 * Returns true if data was seeded, false if it already existed.
 */
export const ensureDemoDataExists = mutation({
  returns: v.object({ seeded: v.boolean(), reason: v.string() }),
  args: {},
  handler: async (ctx) => {
    // Only works in demo mode
    if (process.env.DEMO_MODE !== "true") {
      // In non-demo mode, just return false silently
      return { seeded: false, reason: "not_demo_mode" };
    }

    // Check if demo data already exists by looking for the first instructor
    const firstInstructor = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", DEMO_INSTRUCTORS[0].email))
      .first();

    if (firstInstructor) {
      // Demo data already exists
      return { seeded: false, reason: "already_exists" };
    }

    // Seed demo data
    await seedDemoDataHandler(ctx);
    return { seeded: true, reason: "seeded" };
  },
});
