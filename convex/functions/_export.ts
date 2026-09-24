import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getActiveClassDaysForSection } from "./_attendanceSummaries";

const MAX_EXPORT_STUDENTS_PER_PAGE = 20;
const MAX_EXPORT_FACTS_PER_STUDENT = 200;

const status = v.union(
  v.literal("PRESENT"),
  v.literal("ABSENT"),
  v.literal("EXCUSED"),
  v.literal("NOT_JOINED"),
  v.literal("BLANK"),
);

export const exportPageResult = v.object({
  days: v.array(v.object({ id: v.id("classDays"), date: v.number() })),
  students: v.array(v.object({
    id: v.id("users"),
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    enrollment: v.object({ createdAt: v.number(), removedAt: v.optional(v.number()) }),
    attendance: v.array(v.object({ classDayId: v.id("classDays"), status })),
    manual: v.array(v.object({ classDayId: v.id("classDays"), status })),
  })),
  continueCursor: v.string(),
  isDone: v.boolean(),
});

export async function getSectionExportPage(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  cursor: string | null,
) {
  const days = await getActiveClassDaysForSection(ctx, sectionId);
  const activeDayIds = new Set(days.map((day) => String(day._id)));
  const enrollments = await ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .paginate({ numItems: MAX_EXPORT_STUDENTS_PER_PAGE, cursor });

  const students = await Promise.all(enrollments.page.map(async (enrollment) => {
    const [user, attendance, manual] = await Promise.all([
      ctx.db.get(enrollment.studentId),
      ctx.db.query("attendanceRecords")
        .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", enrollment.studentId))
        .take(MAX_EXPORT_FACTS_PER_STUDENT + 1),
      ctx.db.query("manualStatusChanges")
        .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", enrollment.studentId))
        .take(MAX_EXPORT_FACTS_PER_STUDENT + 1),
    ]);
    if (attendance.length > MAX_EXPORT_FACTS_PER_STUDENT || manual.length > MAX_EXPORT_FACTS_PER_STUDENT) {
      throw new Error("Attendance history exceeds the supported export size per student.");
    }
    if (!user) return null;
    return {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      enrollment: { createdAt: enrollment.createdAt, removedAt: enrollment.removedAt },
      attendance: attendance.filter((record) => activeDayIds.has(String(record.classDayId)))
        .map((record) => ({ classDayId: record.classDayId, status: record.status })),
      manual: manual.filter((record) => activeDayIds.has(String(record.classDayId)))
        .map((record) => ({ classDayId: record.classDayId, status: record.status })),
    };
  }));

  return {
    days: days.map((day) => ({ id: day._id, date: day.date })),
    students: students.filter((student): student is NonNullable<typeof student> => student !== null),
    continueCursor: enrollments.continueCursor,
    isDone: enrollments.isDone,
  };
}
