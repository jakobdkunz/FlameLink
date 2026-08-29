import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "../_generated/server";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import { getEasternDayBounds, getEasternStartOfDay } from "./_tz";
import type { Id } from "../_generated/dataModel";
import { requireCurrentUser, requireTeacherOwnsSection } from "./_auth";
import { getActiveEnrollmentCount, getCheckedInCountForClassDay } from "./_attendanceAggregates";
import {
  finalizeEndedClassDayAbsenceTotalsBatch,
  getFinalizedNonAbsentStateForStudentClassDay,
  syncFinalizedAttendanceTotalForStudentClassDay,
} from "./_attendanceTotals";
import {
  checkInStudentWithAttendanceCode,
  createOrRotateClassDayWithCode,
  getLiveAttendanceCodeLookup,
  pruneExpiredAttendanceCodes,
  startOrRotateAttendanceForSection,
} from "./_attendanceCore";

async function requireTeacherOwnershipForClassDay(ctx: QueryCtx | MutationCtx, classDayId: Id<'classDays'>, teacherUserId: Id<'users'>) {
  const classDay = await ctx.db.get(classDayId);
  if (!classDay) throw new Error("Not found");
  await requireTeacherOwnsSection(ctx, classDay.sectionId as Id<'sections'>, teacherUserId);
  return classDay;
}

export const getClassDay = query({
  args: { 
    sectionId: v.id("sections"),
    date: v.number() // Unix timestamp for start of day
  },
  handler: async (ctx, args) => {
    const startOfDay = args.date;
    const endOfDay = startOfDay + 24 * 60 * 60 * 1000; // Next day
    
    return await ctx.db
      .query("classDays")
      .withIndex("by_section_date", (q) => 
        q.eq("sectionId", args.sectionId)
         .gte("date", startOfDay)
         .lt("date", endOfDay)
      )
      .first();
  },
});

export const createClassDay = mutation({
  args: {
    sectionId: v.id("sections"),
    date: v.number(),
    attendanceCode: v.string(),
    attendanceCodeExpiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await createOrRotateClassDayWithCode(ctx, args);
  },
});

export const checkIn = mutation({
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
    };
  },
});

export const getAttendanceRecords = query({
  args: { classDayId: v.id("classDays"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    return await ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay", (q) => q.eq("classDayId", args.classDayId))
      .collect();
  },
});

export const updateManualStatus = mutation({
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
    await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    const beforeTotalState = await getFinalizedNonAbsentStateForStudentClassDay(
      ctx,
      args.classDayId,
      args.studentId
    );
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
      const classDay = await ctx.db.get(args.classDayId);
      if (!classDay) throw new Error("Not found");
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
        await syncFinalizedAttendanceTotalForStudentClassDay(ctx, {
          classDayId: args.classDayId,
          studentId: args.studentId,
          before: beforeTotalState,
        });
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
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
      // Mark class day as active for any non-BLANK manual change
      try { await ctx.db.patch(args.classDayId, { hasActivity: true }); } catch (err) { void err; }
      await syncFinalizedAttendanceTotalForStudentClassDay(ctx, {
        classDayId: args.classDayId,
        studentId: args.studentId,
        before: beforeTotalState,
      });
      return existingManualChange._id;
    } else {
      // Create new manual change
      const insertedId = await ctx.db.insert("manualStatusChanges", {
        classDayId: args.classDayId,
        studentId: args.studentId,
        status: args.status,
        teacherId: user._id,
        createdAt: Date.now(),
      });
      // Mark class day as active for any non-BLANK manual change
      try { await ctx.db.patch(args.classDayId, { hasActivity: true }); } catch (err) { void err; }
      await syncFinalizedAttendanceTotalForStudentClassDay(ctx, {
        classDayId: args.classDayId,
        studentId: args.studentId,
        before: beforeTotalState,
      });
      return insertedId;
    }
  },
});

export const getManualStatusChanges = query({
  args: { classDayId: v.id("classDays"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnershipForClassDay(ctx, args.classDayId, user._id);
    return await ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay", (q) => q.eq("classDayId", args.classDayId))
      .collect();
  },
});

export const startAttendance = mutation({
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

// Teacher-only: Start/rotate attendance for a specific ET calendar day (dev/testing convenience)
export const startAttendanceForDate = mutation({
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
  args: { demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "STUDENT") throw new ConvexError("Only students can reset this rate limit.");
    const key = "checkin:any";
    const now = Date.now();
    const buckets = await ctx.db
      .query("rateLimits")
      .withIndex("by_user_key", (q) => q.eq("userId", user._id).eq("key", key))
      .collect();
    for (const b of buckets) {
      await ctx.db.patch(b._id, { count: 0, windowStart: now, blockedUntil: undefined });
    }
    return { ok: true as const, reset: buckets.length };
  },
});

export const pruneExpiredAttendanceCodeLookups = internalMutation({
  args: {
    now: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await pruneExpiredAttendanceCodes(ctx, args.now ?? Date.now());
  },
});

export const finalizeEndedClassDayAbsenceTotals = internalMutation({
  args: {
    now: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await finalizeEndedClassDayAbsenceTotalsBatch(ctx, {
      now: args.now,
      limit: args.limit,
    });
  },
});

// Backfill helper: Mark historical class days as active if they have any
// non-BLANK attendance record or manual status change. Restricted to the
// current instructor's sections, or a single section if provided.
// Removed developer backfill mutation
