import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTeacher, requireTeacherOwnsSection, requireStudent } from "./_auth";
import {
  adjustActiveEnrollmentCount,
  adjustLiveAttendanceCountersForEnrollmentChange,
} from "./_attendanceAggregates";
import { invalidateAttendanceSummary } from "./_attendanceSummaries";

export const create = mutation({
  args: {
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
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
  },
});

export const getBySection = query({
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    const rows = await ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", args.sectionId))
      .collect();
    return rows.filter((e) => e.removedAt === undefined);
  },
});

export const getByStudent = query({
  args: { studentId: v.id("users"), includeRemoved: v.optional(v.boolean()), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const currentStudent = await requireStudent(ctx, args.demoUserEmail);
    if (currentStudent._id !== args.studentId) throw new Error("Forbidden");
    const rows = await ctx.db
      .query("enrollments")
      .withIndex("by_student", (q) => q.eq("studentId", args.studentId))
      .collect();
    const visible = await Promise.all(rows.map(async e => {
      const section = await ctx.db.get(e.sectionId);
      return section && section.archivedAt === undefined && (args.includeRemoved || e.removedAt === undefined) ? e : null;
    }));
    return visible.filter(e => e !== null);
  },
});

export const remove = mutation({
  args: {
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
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
  args: { code: v.string(), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const student = await requireStudent(ctx, args.demoUserEmail);
    const code = (args.code || "").trim();
    if (!/^\d{6}$/.test(code)) {
      return { ok: false as const, error: "Enter a 6-digit join code." };
    }
    const section = await ctx.db
      .query("sections")
      .withIndex("by_joinCode", (q) => q.eq("joinCode", code))
      .first();
    if (!section || section.archivedAt !== undefined) {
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
