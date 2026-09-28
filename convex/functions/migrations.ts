import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { normalizeEmail } from "./_identity";
import { refreshActiveEnrollmentCount } from "./_attendanceAggregates";
import { invalidateAttendanceSummary } from "./_attendanceSummaries";

// A legacy import can have two student rows with one email. Only merge an
// unlinked row with no attendance or activity facts; otherwise stop for review.
export const mergeUnlinkedDuplicateStudents = internalMutation({
  args: { keepUserId: v.id("users"), removeUserId: v.id("users") },
  returns: v.object({ enrollmentsMoved: v.number(), duplicateEnrollmentsRemoved: v.number() }),
  handler: async (ctx, args) => {
    if (args.keepUserId === args.removeUserId) throw new Error("Select two different accounts");
    const [keep, remove] = await Promise.all([ctx.db.get(args.keepUserId), ctx.db.get(args.removeUserId)]);
    if (!keep || !remove || keep.role !== "STUDENT" || remove.role !== "STUDENT" ||
      !normalizeEmail(keep.email) || normalizeEmail(keep.email) !== normalizeEmail(remove.email)) {
      throw new Error("Accounts are not duplicate students");
    }
    if (remove.tokenIdentifier) throw new Error("The account to remove has a sign-in identity");
    const refs = await Promise.all([
      ctx.db.query("identityLinks").withIndex("by_user", q => q.eq("userId", remove._id)).first(),
      ctx.db.query("sections").withIndex("by_teacher", q => q.eq("teacherId", remove._id)).first(),
      ctx.db.query("sectionInstructors").withIndex("by_instructor", q => q.eq("instructorId", remove._id)).first(),
      ctx.db.query("studentSectionAttendanceSummaries").withIndex("by_student", q => q.eq("studentId", remove._id)).first(),
      ctx.db.query("attendanceRecords").withIndex("by_student", q => q.eq("studentId", remove._id)).first(),
      ctx.db.query("manualStatusChanges").withIndex("by_student", q => q.eq("studentId", remove._id)).first(),
      ctx.db.query("manualStatusChanges").withIndex("by_teacher", q => q.eq("teacherId", remove._id)).first(),
      ctx.db.query("wordCloudAnswers").withIndex("by_student", q => q.eq("studentId", remove._id)).first(),
      ctx.db.query("pollAnswers").withIndex("by_student", q => q.eq("studentId", remove._id)).first(),
      ctx.db.query("rateLimits").withIndex("by_user_key", q => q.eq("userId", remove._id)).first(),
    ]);
    if (refs.some(Boolean)) throw new Error("This account has linked identity or activity data; review it before merging");

    const enrollments = await ctx.db.query("enrollments")
      .withIndex("by_student", q => q.eq("studentId", remove._id)).take(501);
    if (enrollments.length > 500) throw new Error("Too many enrollments for one migration");
    let moved = 0;
    let removed = 0;
    for (const enrollment of enrollments) {
      const existing = await ctx.db.query("enrollments")
        .withIndex("by_section_student", q => q.eq("sectionId", enrollment.sectionId).eq("studentId", keep._id))
        .first();
      if (existing) {
        if (existing.removedAt !== undefined && enrollment.removedAt === undefined) {
          await ctx.db.patch(existing._id, { removedAt: undefined });
        }
        await ctx.db.delete(enrollment._id);
        removed++;
      } else {
        await ctx.db.patch(enrollment._id, { studentId: keep._id });
        moved++;
      }
      await invalidateAttendanceSummary(ctx, enrollment.sectionId, keep._id);
      await refreshActiveEnrollmentCount(ctx, enrollment.sectionId);
    }
    await ctx.db.delete(remove._id);
    return { enrollmentsMoved: moved, duplicateEnrollmentsRemoved: removed };
  },
});

const migrationResultValidator = v.object({
  attendanceRecordsUpdated: v.number(),
  manualChangesUpdated: v.number(),
  orphanRecordsSkipped: v.number(),
  orphanRecordsArchived: v.number(),
  hasMore: v.boolean(),
});

export const backfillRequiredSectionMetadata = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({ updated: v.number(), hasMore: v.boolean() }),
  handler: async (ctx, args) => {
    // One course per transaction bounds enrollment reads and keeps writes atomic.
    const page = await ctx.db.query("sections").paginate({ numItems: 1, cursor: args.cursor ?? null });
    let updated = 0;
    for (const section of page.page) {
      const enrollments = await ctx.db.query("enrollments")
        .withIndex("by_section_removedAt", q => q.eq("sectionId", section._id).eq("removedAt", undefined))
        .take(10_001);
      if (enrollments.length > 10_000) throw new Error("Course exceeds metadata migration enrollment limit");
      const source = section.source ?? (section.canvasCourseId ? "canvas" : "manual");
      const revision = section.attendanceSummaryRevision ?? 0;
      if (section.source !== source || section.activeEnrollmentCount !== enrollments.length || section.attendanceSummaryRevision !== revision) {
        await ctx.db.patch(section._id, { source, activeEnrollmentCount: enrollments.length, attendanceSummaryRevision: revision });
        updated++;
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.functions.migrations.backfillRequiredSectionMetadata, { cursor: page.continueCursor });
    return { updated, hasMore: !page.isDone };
  },
});

export const discardLegacyAttendanceSummaryCache = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({ discarded: v.number(), hasMore: v.boolean() }),
  handler: async (ctx, args) => {
    const page = await ctx.db.query("studentSectionAttendanceSummaries").paginate({ numItems: 100, cursor: args.cursor ?? null });
    let discarded = 0;
    for (const summary of page.page) {
      // These are disposable caches, not attendance facts. Recompute on demand
      // rather than inventing metadata that could make a stale total look valid.
      if (summary.computedForDayStart === undefined || summary.computedForRevision === undefined) {
        await ctx.db.delete(summary._id);
        discarded++;
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.functions.migrations.discardLegacyAttendanceSummaryCache, { cursor: page.continueCursor });
    return { discarded, hasMore: !page.isDone };
  },
});

export const backfillAttendanceSectionIds = internalMutation({
  args: {
    limit: v.optional(v.number()),
    cursor: v.optional(v.string()),
    table: v.optional(v.union(v.literal("attendanceRecords"), v.literal("manualStatusChanges"))),
    quarantineOrphans: v.optional(v.boolean()),
  },
  returns: migrationResultValidator,
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(Math.floor(args.limit ?? 100), 250));
    const table = args.table ?? "attendanceRecords";
    // One bounded pass also repairs incorrect (not only missing) course IDs.
    const page = await ctx.db.query(table)
      .paginate({ numItems: limit, cursor: args.cursor ?? null });

    let attendanceRecordsUpdated = 0;
    let manualChangesUpdated = 0;
    let orphanRecordsSkipped = 0;
    let orphanRecordsArchived = 0;
    const changedSections = new Set<Id<"sections">>();
    for (const record of page.page) {
      const classDay = await ctx.db.get(record.classDayId);
      const section = classDay ? await ctx.db.get(classDay.sectionId) : null;
      if (!classDay || !section) {
        if (!args.quarantineOrphans) { orphanRecordsSkipped++; continue; }
        // Preserve the original document before removing an unresolvable row.
        // Both operations commit atomically; reruns cannot archive it twice.
        await ctx.db.insert("attendanceMigrationOrphans", {
          sourceTable: table,
          sourceId: record._id,
          originalJson: JSON.stringify(record),
          reason: classDay ? "missingSection" : "missingClassDay",
          archivedAt: Date.now(),
        });
        await ctx.db.delete(record._id);
        if (record.sectionId) changedSections.add(record.sectionId);
        orphanRecordsArchived++;
        continue;
      }
      if (record.sectionId === classDay.sectionId) continue;
      await ctx.db.patch(record._id, { sectionId: classDay.sectionId });
      changedSections.add(classDay.sectionId);
      if (record.sectionId) changedSections.add(record.sectionId);
      if (table === "attendanceRecords") attendanceRecordsUpdated++;
      else manualChangesUpdated++;
    }

    // Previously cached teacher totals must not survive repaired facts.
    for (const sectionId of changedSections) {
      const section = await ctx.db.get(sectionId);
      if (section) await ctx.db.patch(sectionId, {
        attendanceSummaryRevision: (section.attendanceSummaryRevision ?? 0) + 1,
      });
    }

    // Advance past orphaned rows too, without deleting them or looping forever.
    const hasMore = !page.isDone || table === "attendanceRecords";
    if (orphanRecordsSkipped) console.warn(`Attendance backfill skipped ${orphanRecordsSkipped} orphaned records`);
    if (hasMore) {
      await ctx.scheduler.runAfter(
        0,
        internal.functions.migrations.backfillAttendanceSectionIds,
        {
          limit,
          table: page.isDone ? "manualStatusChanges" : table,
          ...(page.isDone ? {} : { cursor: page.continueCursor }),
          ...(args.quarantineOrphans ? { quarantineOrphans: true } : {}),
        },
      );
    }

    return {
      attendanceRecordsUpdated,
      manualChangesUpdated,
      orphanRecordsSkipped,
      orphanRecordsArchived,
      hasMore,
    };
  },
});
