import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

export function rosterEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError("Enter a valid email address.");
  return email;
}

export function rosterName(value: string) {
  const name = value.trim();
  if (!name || name.length > 100) throw new ConvexError("Names must be between 1 and 100 characters.");
  return name;
}

export async function findOrCreateRosterStudent(ctx: MutationCtx, args: { email: string; firstName?: string; lastName?: string }) {
  const email = rosterEmail(args.email);
  // Reading the index in the same transaction prevents concurrent creates of the same email.
  const matches = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", email)).take(2);
  if (matches.length > 1) throw new ConvexError("Multiple accounts have this email. Contact support to resolve them before adding this student.");
  if (matches[0]) {
    if (matches[0].role !== "STUDENT") throw new ConvexError("This email belongs to an instructor account.");
    return matches[0]._id;
  }
  if (args.firstName === undefined || args.lastName === undefined) return null;
  return await ctx.db.insert("users", { email, firstName: rosterName(args.firstName), lastName: rosterName(args.lastName), nameSource: "manual", role: "STUDENT" });
}
