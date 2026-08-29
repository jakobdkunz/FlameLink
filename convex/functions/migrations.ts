import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";

const migrationResultValidator = v.object({
  attendanceRecordsUpdated: v.number(),
  manualChangesUpdated: v.number(),
  hasMore: v.boolean(),
});

export const backfillAttendanceSectionIds = internalMutation({
  args: {
    limit: v.optional(v.number()),
  },
  returns: migrationResultValidator,
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(Math.floor(args.limit ?? 100), 250));
    const [attendanceRecords, manualChanges] = await Promise.all([
      ctx.db
        .query("attendanceRecords")
        .withIndex("by_section_student", (q) => q.eq("sectionId", undefined))
        .take(limit),
      ctx.db
        .query("manualStatusChanges")
        .withIndex("by_section_student", (q) => q.eq("sectionId", undefined))
        .take(limit),
    ]);

    for (const record of attendanceRecords) {
      const classDay = await ctx.db.get(record.classDayId);
      if (!classDay) throw new Error(`Attendance record ${record._id} has no class day`);
      await ctx.db.patch(record._id, { sectionId: classDay.sectionId });
    }

    for (const change of manualChanges) {
      const classDay = await ctx.db.get(change.classDayId);
      if (!classDay) throw new Error(`Manual status change ${change._id} has no class day`);
      await ctx.db.patch(change._id, { sectionId: classDay.sectionId });
    }

    const hasMore = attendanceRecords.length === limit || manualChanges.length === limit;
    if (hasMore) {
      await ctx.scheduler.runAfter(
        0,
        internal.functions.migrations.backfillAttendanceSectionIds,
        { limit },
      );
    }

    return {
      attendanceRecordsUpdated: attendanceRecords.length,
      manualChangesUpdated: manualChanges.length,
      hasMore,
    };
  },
});
