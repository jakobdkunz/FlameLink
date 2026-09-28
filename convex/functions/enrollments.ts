import * as rv from "./_returnValidators";
import { MAX_COURSE_MEMBERSHIP_ROWS, MAX_USER_COURSES, takeRequired } from "./_bounded";
import { v, ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { findOrCreateRosterStudent, rosterEmail, rosterName } from "./_roster";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTeacher, requireTeacherOwnsSection, requireStudent } from "./_auth";
import {
  adjustActiveEnrollmentCount,
  adjustLiveAttendanceCountersForEnrollmentChange,
} from "./_attendanceAggregates";
import { invalidateAttendanceSummary } from "./_attendanceSummaries";
import { nameUpdate, requireManualManagement } from "./_identityPolicy";

export const create = mutation({
  returns: v.id("enrollments"),
  args: {
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    requireManualManagement();
    const section = await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    if (section.source === "canvas") throw new ConvexError("Manage this roster in Canvas.");
    return await enrollStudent(ctx, args);
  },
});

async function enrollStudent(ctx: MutationCtx, args: { sectionId: Id<"sections">; studentId: Id<"users"> }) {
    // Check if enrollment already exists
    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) => 
        q.eq("sectionId", args.sectionId).eq("studentId", args.studentId)
      )
      .first();
    
    if (existing) {
      // If previously removed, resurrect by clearing removedAt
      if (existing.removedAt !== undefined) {
        await ctx.db.patch(existing._id, { removedAt: undefined });
        await adjustActiveEnrollmentCount(ctx, args.sectionId, 1);
        await adjustLiveAttendanceCountersForEnrollmentChange(ctx, args.sectionId, args.studentId, 1);
        await invalidateAttendanceSummary(ctx, args.sectionId, args.studentId);
      }
      return existing._id; // Already enrolled
    }
    
    const enrollmentId = await ctx.db.insert("enrollments", {
      sectionId: args.sectionId,
      studentId: args.studentId,
      createdAt: Date.now(),
    });
    await adjustActiveEnrollmentCount(ctx, args.sectionId, 1);
    await adjustLiveAttendanceCountersForEnrollmentChange(ctx, args.sectionId, args.studentId, 1);
    await invalidateAttendanceSummary(ctx, args.sectionId, args.studentId);
    return enrollmentId;
}

export const addStudent = mutation({
  args: { sectionId: v.id("sections"), email: v.string(), firstName: v.optional(v.string()), lastName: v.optional(v.string()), demoUserEmail: v.optional(v.string()) },
  returns: v.union(v.object({ needsNames: v.literal(true) }), v.object({ needsNames: v.literal(false), studentId: v.id("users") })),
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    requireManualManagement();
    const section = await requireTeacherOwnsSection(ctx, args.sectionId, teacher._id);
    if (section.source === "canvas") throw new ConvexError("Manage this roster in Canvas.");
    const studentId = await findOrCreateRosterStudent(ctx, args);
    if (!studentId) return { needsNames: true as const };
    await enrollStudent(ctx, { sectionId: args.sectionId, studentId });
    return { needsNames: false as const, studentId };
  },
});

export const updateStudent = mutation({
  args: { sectionId: v.id("sections"), studentId: v.id("users"), email: v.string(), firstName: v.string(), lastName: v.string(), demoUserEmail: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    requireManualManagement();
    const section = await requireTeacherOwnsSection(ctx, args.sectionId, teacher._id);
    if (section.source === "canvas") throw new ConvexError("Manage this roster in Canvas.");
    const enrollment = await ctx.db.query("enrollments").withIndex("by_section_student", q => q.eq("sectionId", args.sectionId).eq("studentId", args.studentId)).first();
    const student = await ctx.db.get(args.studentId);
    if (!enrollment || enrollment.removedAt !== undefined || student?.role !== "STUDENT") throw new ConvexError("This student is not enrolled in your course.");
    const email = rosterEmail(args.email);
    if (email !== student.email) {
      const identity = await ctx.db.query("identityLinks").withIndex("by_user", q => q.eq("userId", student._id)).first();
      if (student.tokenIdentifier || identity) throw new ConvexError("This student has already signed in. Their sign-in email must be changed through account support.");
      const matches = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", email)).take(2);
      if (matches.some(user => user._id !== student._id)) throw new ConvexError("Another account already uses this email.");
    }
    await ctx.db.patch(student._id, {
      email,
      ...nameUpdate(student, { firstName: rosterName(args.firstName), lastName: rosterName(args.lastName), source: "manual" }),
    });
    return null;
  },
});

export const getBySection = query({
  returns: v.array(rv.enrollmentDoc),
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    const rows = await takeRequired(ctx.db
      .query("enrollments")
      .withIndex("by_section_removedAt", (q) =>
        q.eq("sectionId", args.sectionId).eq("removedAt", undefined)
      ), MAX_COURSE_MEMBERSHIP_ROWS, "Section enrollments");
    return rows;
  },
});

// The roster editor needs names only for members of this section. Looking up
// every student in the institution made a single course depend on global size.
export const getStudentsBySection = query({
  returns: v.array(v.object({
    id: v.id("users"),
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
  })),
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId, teacher._id);
    const enrollments = await takeRequired(ctx.db
      .query("enrollments")
      .withIndex("by_section_removedAt", (q) =>
        q.eq("sectionId", args.sectionId).eq("removedAt", undefined)
      ), MAX_COURSE_MEMBERSHIP_ROWS, "Section roster");
    const users = await Promise.all(enrollments.map((enrollment) => ctx.db.get(enrollment.studentId)));
    return users.filter((user) => user !== null).map((user) => ({
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
    }));
  },
});

export const getByStudent = query({
  returns: v.array(rv.enrollmentDoc),
  args: { studentId: v.id("users"), includeRemoved: v.optional(v.boolean()), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const currentStudent = await requireStudent(ctx, args.demoUserEmail);
    if (currentStudent._id !== args.studentId) throw new Error("Forbidden");
    const enrollmentQuery = args.includeRemoved
      ? ctx.db
          .query("enrollments")
          .withIndex("by_student", (q) => q.eq("studentId", args.studentId))
      : ctx.db
          .query("enrollments")
          .withIndex("by_student_removedAt", (q) =>
            q.eq("studentId", args.studentId).eq("removedAt", undefined)
          );
    const rows = await takeRequired(enrollmentQuery, MAX_USER_COURSES, "Student enrollments");
    const visible = await Promise.all(rows.map(async e => {
      const section = await ctx.db.get(e.sectionId);
      return section && section.archivedAt === undefined ? e : null;
    }));
    return visible.filter(e => e !== null);
  },
});

export const remove = mutation({
  returns: v.null(),
  args: {
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    requireManualManagement();
    const section = await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    if (section.source === "canvas") throw new ConvexError("Manage this roster in Canvas.");
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) => 
        q.eq("sectionId", args.sectionId).eq("studentId", args.studentId)
      )
      .first();
    
    if (enrollment) {
      // Soft-remove to keep history; mark removedAt
      if (enrollment.removedAt === undefined) {
        await ctx.db.patch(enrollment._id, { removedAt: Date.now() });
        await adjustActiveEnrollmentCount(ctx, args.sectionId, -1);
        await adjustLiveAttendanceCountersForEnrollmentChange(ctx, args.sectionId, args.studentId, -1);
        await invalidateAttendanceSummary(ctx, args.sectionId, args.studentId);
      }
    }
  },
});

export const joinByCode = mutation({
  returns: v.union(v.object({ ok: v.literal(false), error: v.string() }), v.object({ ok: v.literal(true), sectionId: v.id("sections"), enrollmentId: v.optional(v.id("enrollments")) })),
  args: { code: v.string(), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const student = await requireStudent(ctx, args.demoUserEmail);
    requireManualManagement();
    const code = (args.code || "").trim();
    if (!/^\d{6}$/.test(code)) {
      return { ok: false as const, error: "Enter a 6-digit join code." };
    }
    const section = await ctx.db
      .query("sections")
      .withIndex("by_joinCode", (q) => q.eq("joinCode", code))
      .first();
    if (!section || section.archivedAt !== undefined || section.source !== "manual") {
      return { ok: false as const, error: "No course matches that join code." };
    }
    // Check if already enrolled
    const existing = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) => q.eq("sectionId", section._id as Id<'sections'>).eq("studentId", student._id))
      .first();
    if (existing) {
      // If soft-removed, resurrect
      if (existing.removedAt !== undefined) {
        await ctx.db.patch(existing._id, { removedAt: undefined });
        await adjustActiveEnrollmentCount(ctx, section._id as Id<'sections'>, 1);
        await adjustLiveAttendanceCountersForEnrollmentChange(ctx, section._id as Id<'sections'>, student._id, 1);
        await invalidateAttendanceSummary(ctx, section._id as Id<'sections'>, student._id);
      }
      return { ok: true as const, sectionId: section._id };
    }
    const enrollmentId = await ctx.db.insert("enrollments", {
      sectionId: section._id as Id<'sections'>,
      studentId: student._id,
      createdAt: Date.now(),
    });
    await adjustActiveEnrollmentCount(ctx, section._id as Id<'sections'>, 1);
    await adjustLiveAttendanceCountersForEnrollmentChange(ctx, section._id as Id<'sections'>, student._id, 1);
    await invalidateAttendanceSummary(ctx, section._id as Id<'sections'>, student._id);
    return { ok: true as const, sectionId: section._id, enrollmentId };
  }
});
