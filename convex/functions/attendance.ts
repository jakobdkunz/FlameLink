import * as rv from "./_returnValidators";
import { MAX_CLASS_DAY_ROWS, takeRequired } from "./_bounded";
import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "../_generated/server";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import { getEasternDayBounds, getEasternStartOfDay } from "./_tz";
import type { Id } from "../_generated/dataModel";
import { requireCurrentUser, requireTeacherOwnsSection } from "./_auth";
import { getActiveEnrollmentCount, getCheckedInCountForClassDay } from "./_attendanceAggregates";
import { advanceAttendanceSummaryRevision, invalidateAttendanceSummary } from "./_attendanceSummaries";
import {
  checkInStudentWithAttendanceCode,
  createOrRotateClassDayWithCode,
  getLiveAttendanceCodeLookup,
  pruneExpiredAttendanceCodes,
  resetAttendanceForSection,
  setAttendancePausedForSection,
  startOrRotateAttendanceForSection,
} from "./_attendanceCore";

async function requireTeacherOwnershipForClassDay(ctx: QueryCtx | MutationCtx, classDayId: Id<'classDays'>, teacherUserId: Id<'users'>) {
  const classDay = await ctx.db.get(classDayId);
  if (!classDay) throw new Error("Not found");
  await requireTeacherOwnsSection(ctx, classDay.sectionId as Id<'sections'>, teacherUserId);
  return classDay;
}

export const getClassDay = query({
  returns: v.union(rv.classDayDoc, v.null()),
  args: { 
    sectionId: v.id("sections"),
    date: v.number(), // Unix timestamp for start of day
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    const { startMs, nextStartMs } = getEasternDayBounds(args.date);
    
    return await ctx.db
      .query("classDays")
      .withIndex("by_section_date", (q) => 
        q.eq("sectionId", args.sectionId)
         .gte("date", startMs)
         .lt("date", nextStartMs)
      )
      .first();
  },
});

export const createClassDay = mutation({
  returns: v.id("classDays"),
  args: {
    sectionId: v.id("sections"),
    date: v.number(),
    attendanceCode: v.string(),
    attendanceCodeExpiresAt: v.optional(v.number()),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    return await createOrRotateClassDayWithCode(ctx, args);
  },
});

export const checkIn = mutation({
  returns: rv.checkInResult,
  args: {
    attendanceCode: v.string(),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "STUDENT") throw new ConvexError("Only students can check in.");
    return await checkInStudentWithAttendanceCode(ctx, {
      studentId: user._id,
      attendanceCode: args.attendanceCode,
      rateLimitKey: "checkin:any",
    });
  },
});

export const getAttendanceStatus = query({
  returns: rv.attendanceStatusResponse,
  args: { sectionId: v.id("sections"), date: v.optional(v.number()), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    const { startMs, nextStartMs } = getEasternDayBounds(args.date ?? Date.now());
    
    const classDay = await ctx.db
      .query("classDays")
      .withIndex("by_section_date", (q) => 
        q.eq("sectionId", args.sectionId)
         .gte("date", startMs)
         .lt("date", nextStartMs)
      )
      .first();
    
    if (!classDay) {
      return {
        hasActiveAttendance: false,
        totalStudents: 0,
        checkedIn: 0,
        progress: 0,
        attendanceCode: null,
        expiresAt: null,
        codeIsActive: false,
        codeExpired: false,
        codePaused: false,
      };
    }
    
    const section = await ctx.db.get(args.sectionId);
    if (!section) throw new Error("Not found");
    const totalStudents = await getActiveEnrollmentCount(ctx, section);
    const checkedIn = await getCheckedInCountForClassDay(ctx, classDay);
    const progress = totalStudents > 0 ? Math.round((checkedIn / totalStudents) * 100) : 0;
    const liveCode = await getLiveAttendanceCodeLookup(ctx, classDay);
    const codeIsActive = Boolean(liveCode);
    
    return {
      hasActiveAttendance: true,
      totalStudents,
      checkedIn,
      progress,
      attendanceCode: classDay.attendanceCode,
      expiresAt: classDay.attendanceCodeExpiresAt ?? null,
      codeIsActive,
      codeExpired: Boolean(classDay.attendanceCode) && !codeIsActive,
      codePaused: Boolean(liveCode?.pausedAt),
    };
  },
});

export const getAttendanceRecords = query({
  returns: v.array(rv.attendanceRecordDoc),
  args: { classDayId: v.id("classDays"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    return await takeRequired(ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay", (q) => q.eq("classDayId", args.classDayId)),
      MAX_CLASS_DAY_ROWS, "Class-day attendance records");
  },
});

export const updateManualStatus = mutation({
  returns: v.union(v.id("manualStatusChanges"), v.null()),
  args: {
    classDayId: v.id("classDays"),
    studentId: v.id("users"),
    status: v.union(
      v.literal("PRESENT"),
      v.literal("ABSENT"),
      v.literal("EXCUSED"),
      v.literal("NOT_JOINED"),
      v.literal("BLANK")
    ),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    const classDay = await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    const enrollment = await ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", classDay.sectionId).eq("studentId", args.studentId),
      )
      .first();
    if (!enrollment) throw new Error("Student is not enrolled in this section");
    if (args.status !== "BLANK" && classDay.hasActivity !== true) {
      await advanceAttendanceSummaryRevision(ctx, classDay.sectionId);
    }
    // Setting BLANK should never create a manual change; treat as "revert"
    if (args.status === "BLANK") {
      const originalRecord = await ctx.db
        .query("attendanceRecords")
        .withIndex("by_classDay_student", (q) =>
          q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
        )
        .first();
      // If there is a recorded status that isn't BLANK, do not allow reverting to BLANK
      if (originalRecord && originalRecord.status !== "BLANK") {
        throw new Error("Cannot change to BLANK once a non-blank status is recorded");
      }
      // Do not allow reverting to BLANK for previous days (only same-day allowed)
      const startOfToday = getEasternStartOfDay();
      if ((classDay.date as number) < startOfToday) {
        throw new Error("Cannot change to BLANK after the day has passed");
      }
      // Remove any existing manual change so UI reflects unmodified BLANK
      const existing = await ctx.db
        .query("manualStatusChanges")
        .withIndex("by_classDay_student", (q) =>
          q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
        )
        .first();
      if (existing) {
        await ctx.db.delete(existing._id);
        await invalidateAttendanceSummary(ctx, classDay.sectionId, args.studentId);
        return existing._id;
      }
      return null;
    }

    // Check if manual change already exists
    const existingManualChange = await ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay_student", (q) => 
        q.eq("classDayId", args.classDayId).eq("studentId", args.studentId)
      )
      .first();
    
    if (existingManualChange) {
      // Update existing manual change
      await ctx.db.patch(existingManualChange._id, {
        sectionId: classDay.sectionId,
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
      await ctx.db.patch(args.classDayId, { hasActivity: true });
      await invalidateAttendanceSummary(ctx, classDay.sectionId, args.studentId);
      return existingManualChange._id;
    } else {
      // Create new manual change
      const insertedId = await ctx.db.insert("manualStatusChanges", {
        sectionId: classDay.sectionId,
        classDayId: args.classDayId,
        studentId: args.studentId,
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
      await ctx.db.patch(args.classDayId, { hasActivity: true });
      await invalidateAttendanceSummary(ctx, classDay.sectionId, args.studentId);
      return insertedId;
    }
  },
});

export const getManualStatusChanges = query({
  returns: v.array(rv.manualStatusChangeDoc),
  args: { classDayId: v.id("classDays"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    return await takeRequired(ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay", (q) => q.eq("classDayId", args.classDayId)),
      MAX_CLASS_DAY_ROWS, "Class-day manual changes");
  },
});

export const startAttendance = mutation({
  returns: rv.classDayDoc,
  args: {
    sectionId: v.id("sections"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    return await startOrRotateAttendanceForSection(ctx, {
      sectionId: args.sectionId,
    });
  },
});

export const setAttendancePaused = mutation({
  returns: v.object({ paused: v.boolean(), attendanceCode: v.string(), expiresAt: v.number() }),
  args: {
    sectionId: v.id("sections"),
    paused: v.boolean(),
    date: v.optional(v.number()),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    return await setAttendancePausedForSection(ctx, {
      sectionId: args.sectionId,
      paused: args.paused,
      date: args.date,
    });
  },
});

export const resetAttendance = mutation({
  args: {
    sectionId: v.id("sections"),
    demoUserEmail: v.optional(v.string()),
  },
  returns: v.object({
    classDayId: v.union(v.id("classDays"), v.null()),
    attendanceRecordsDeleted: v.number(),
    manualChangesDeleted: v.number(),
  }),
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    return await resetAttendanceForSection(ctx, args.sectionId);
  },
});

// Teacher-only: Start/rotate attendance for a specific ET calendar day (dev/testing convenience)
export const startAttendanceForDate = mutation({
  returns: rv.classDayDoc,
  args: {
    sectionId: v.id("sections"),
    date: v.number(), // any epoch ms; will be normalized to ET start-of-day
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    return await startOrRotateAttendanceForSection(ctx, {
      sectionId: args.sectionId,
      date: args.date,
      // For test/dev flows we want the code usable immediately but not lingering for weeks.
      expiresInMs: 6 * 60 * 60 * 1000,
    });
  },
});

// Developer utility: Reset the student's check-in rate limit immediately
export const resetCheckinRateLimit = mutation({
  returns: v.object({ ok: v.literal(true), reset: v.number() }),
  args: { demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (process.env.ALLOW_DEV_UTILITIES !== "true") {
      throw new Error("Development utilities are disabled");
    }
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "STUDENT") throw new ConvexError("Only students can reset this rate limit.");
    const key = "checkin:any";
    const now = Date.now();
    const bucket = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_key", (q) => q.eq("userId", user._id).eq("key", key))
      .order("desc")
      .first();
    if (bucket) {
      await ctx.db.patch(bucket._id, { count: 0, windowStart: now, blockedUntil: undefined });
    }
    return { ok: true as const, reset: bucket ? 1 : 0 };
  },
});

export const pruneExpiredAttendanceCodeLookups = internalMutation({
  returns: v.object({ archivedActive: v.number() }),
  args: {
    now: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await pruneExpiredAttendanceCodes(ctx, args.now ?? Date.now());
  },
});

// Backfill helper: Mark historical class days as active if they have any
// non-BLANK attendance record or manual status change. Restricted to the
// current instructor's sections, or a single section if provided.
// Removed developer backfill mutation
