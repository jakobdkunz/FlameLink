import * as rv from "./_returnValidators";
import { v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { mutation, query } from "../_generated/server";
import { requireCurrentUser, requireTeacher } from "./_auth";
import { findOrCreateRosterStudent, rosterEmail, rosterName } from "./_roster";
import { nameUpdate, requireManualManagement } from "./_identityPolicy";
import { findUserByEmail } from "./_identity";

export const get = query({
  returns: v.union(rv.userDoc, v.null()),
  args: { id: v.id("users"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    // Only allow fetching your own user via this generic endpoint
    const currentUser = await requireCurrentUser(ctx, args.demoUserEmail);
    if (currentUser._id !== args.id) throw new Error("Forbidden");
    return await ctx.db.get(args.id);
  },
});

export const getByEmail = query({
  returns: v.union(rv.userDoc, v.null()),
  args: { email: v.string(), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clean = args.email.toLowerCase().trim();
    // Only allow self-lookup by email
    const currentUser = await requireCurrentUser(ctx, args.demoUserEmail);
    if ((currentUser.email || "").toLowerCase().trim() !== clean) throw new Error("Forbidden");
    return await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", clean))
      .first();
  },
});

// Lock down direct creates; normal flow uses auth.upsertCurrentUser
export const create = mutation({
  returns: v.id("users"),
  args: {
    email: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    role: v.union(v.literal("TEACHER"), v.literal("STUDENT")),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Only teachers (instructor console) can create users explicitly
    await requireTeacher(ctx, args.demoUserEmail);
    requireManualManagement();
    if (args.role === "STUDENT") return (await findOrCreateRosterStudent(ctx, args))!;
    const email = rosterEmail(args.email);
    if (await findUserByEmail(ctx, email)) {
      throw new Error("An account already uses this email");
    }
    return await ctx.db.insert("users", {
      email,
      firstName: rosterName(args.firstName),
      lastName: rosterName(args.lastName),
      nameSource: "manual",
      role: args.role,
    });
  },
});

export const list = query({
  returns: paginationResultValidator(rv.userDoc),
  args: {
    role: v.optional(v.union(v.literal("TEACHER"), v.literal("STUDENT"))),
    paginationOpts: paginationOptsValidator,
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Teachers may list students; students may not list users
    await requireTeacher(ctx, args.demoUserEmail);
    const role = args.role ?? "STUDENT";
    return await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", role))
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(100, Math.floor(args.paginationOpts.numItems))),
      });
  },
});

export const update = mutation({
  returns: v.null(),
  args: {
    id: v.id("users"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Only allow self-updates for basic fields.
    const currentUser = await requireCurrentUser(ctx, args.demoUserEmail);
    if (currentUser._id !== args.id) throw new Error("Forbidden");
    requireManualManagement();
    const user = await ctx.db.get(args.id);
    if (!user) throw new Error("User not found");
    return await ctx.db.patch(args.id, nameUpdate(user, {
      firstName: args.firstName ?? user.firstName,
      lastName: args.lastName ?? user.lastName,
      source: "manual",
    }));
  },
});
