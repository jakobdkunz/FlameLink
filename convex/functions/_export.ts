import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getActiveClassDaysForSection } from "./_attendanceSummaries";

const MAX_EXPORT_STUDENTS_PER_PAGE = 20;
const EXPORT_FACTS_PER_PAGE = 200;
const FIRST_FACT_PAGE_CURSOR = "start";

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
    attendanceCursor: v.union(v.string(), v.null()),
    manualCursor: v.union(v.string(), v.null()),
  })),
  continueCursor: v.string(),
  isDone: v.boolean(),
});

export const exportFactsPageResult = v.object({
  attendance: v.array(v.object({ classDayId: v.id("classDays"), status })),
  manual: v.array(v.object({ classDayId: v.id("classDays"), status })),
  attendanceCursor: v.union(v.string(), v.null()),
  manualCursor: v.union(v.string(), v.null()),
});

function factCursor(page: { isDone: boolean; continueCursor: string }) {
  return page.isDone ? null : page.continueCursor;
}

export async function getSectionExportFactsPage(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
  attendanceCursor: string | null,
  manualCursor: string | null,
) {
  // Convex permits only one paginate() call per function. Finish attendance
  // before advancing manual changes; the browser merges both result streams.
  if (attendanceCursor !== null) {
    const page = await ctx.db.query("attendanceRecords")
      .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", studentId))
      .paginate({ numItems: EXPORT_FACTS_PER_PAGE, cursor: attendanceCursor === FIRST_FACT_PAGE_CURSOR ? null : attendanceCursor });
    return {
      attendance: page.page.map((row) => ({ classDayId: row.classDayId, status: row.status })),
      manual: [],
      attendanceCursor: factCursor(page),
      manualCursor,
    };
  }
  if (manualCursor !== null) {
    const page = await ctx.db.query("manualStatusChanges")
      .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", studentId))
      .paginate({ numItems: EXPORT_FACTS_PER_PAGE, cursor: manualCursor === FIRST_FACT_PAGE_CURSOR ? null : manualCursor });
    return {
      attendance: [],
      manual: page.page.map((row) => ({ classDayId: row.classDayId, status: row.status })),
      attendanceCursor: null,
      manualCursor: factCursor(page),
    };
  }
  return { attendance: [], manual: [], attendanceCursor: null, manualCursor: null };
}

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
    const [user, attendanceRows, manualRows] = await Promise.all([
      ctx.db.get(enrollment.studentId),
      ctx.db.query("attendanceRecords")
        .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", enrollment.studentId))
        .take(EXPORT_FACTS_PER_PAGE + 1),
      ctx.db.query("manualStatusChanges")
        .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", enrollment.studentId))
        .take(EXPORT_FACTS_PER_PAGE + 1),
    ]);
    if (!user) return null;
    const attendanceNeedsPaging = attendanceRows.length > EXPORT_FACTS_PER_PAGE;
    const manualNeedsPaging = manualRows.length > EXPORT_FACTS_PER_PAGE;
    return {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      enrollment: { createdAt: enrollment.createdAt, removedAt: enrollment.removedAt },
      attendance: (attendanceNeedsPaging ? [] : attendanceRows).filter((record) => activeDayIds.has(String(record.classDayId)))
        .map((record) => ({ classDayId: record.classDayId, status: record.status })),
      manual: (manualNeedsPaging ? [] : manualRows).filter((record) => activeDayIds.has(String(record.classDayId)))
        .map((record) => ({ classDayId: record.classDayId, status: record.status })),
      attendanceCursor: attendanceNeedsPaging ? FIRST_FACT_PAGE_CURSOR : null,
      manualCursor: manualNeedsPaging ? FIRST_FACT_PAGE_CURSOR : null,
    };
  }));

  return {
    days: days.map((day) => ({ id: day._id, date: day.date })),
    students: students.filter((student): student is NonNullable<typeof student> => student !== null),
    continueCursor: enrollments.continueCursor,
    isDone: enrollments.isDone,
  };
}
