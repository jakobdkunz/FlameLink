import type { AttendanceStatus } from "../../packages/lib/src/attendance-status";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { advanceAttendanceSummaryRevision, invalidateAttendanceSummary } from "./_attendanceSummaries";
import { getEasternStartOfDay } from "./_tz";

export async function updateManualAttendanceForClassDay(
  ctx: MutationCtx,
  args: {
    classDay: Doc<"classDays">;
    studentId: Id<"users">;
    teacherId: Id<"users">;
    status: AttendanceStatus;
  },
): Promise<Id<"manualStatusChanges"> | null> {
  const { classDay, studentId, teacherId, status } = args;
  const enrollment = await ctx.db
    .query("enrollments")
    .withIndex("by_section_student", (q) =>
      q.eq("sectionId", classDay.sectionId).eq("studentId", studentId)
    )
    .first();
  if (!enrollment) throw new Error("Student is not enrolled in this section");

  if (status !== "BLANK" && classDay.hasActivity !== true) {
    await advanceAttendanceSummaryRevision(ctx, classDay.sectionId);
  }
  if (status === "BLANK") {
    const originalRecord = await ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", classDay._id).eq("studentId", studentId)
      )
      .first();
    if (originalRecord && originalRecord.status !== "BLANK") {
      throw new Error("Cannot change to BLANK once a non-blank status is recorded");
    }
    if (classDay.date < getEasternStartOfDay()) {
      throw new Error("Cannot change to BLANK after the day has passed");
    }
    const existing = await ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", classDay._id).eq("studentId", studentId)
      )
      .first();
    if (!existing) return null;
    await ctx.db.delete(existing._id);
    await invalidateAttendanceSummary(ctx, classDay.sectionId, studentId);
    return existing._id;
  }

  const existing = await ctx.db
    .query("manualStatusChanges")
    .withIndex("by_classDay_student", (q) =>
      q.eq("classDayId", classDay._id).eq("studentId", studentId)
    )
    .first();
  const now = Date.now();
  const changeId = existing
    ? existing._id
    : await ctx.db.insert("manualStatusChanges", {
        sectionId: classDay.sectionId,
        classDayId: classDay._id,
        studentId,
        status,
        teacherId,
        createdAt: now,
      });
  if (existing) {
    await ctx.db.patch(existing._id, {
      sectionId: classDay.sectionId,
      status,
      teacherId,
      createdAt: now,
    });
  }
  await ctx.db.patch(classDay._id, { hasActivity: true });
  await invalidateAttendanceSummary(ctx, classDay.sectionId, studentId);
  return changeId;
}
