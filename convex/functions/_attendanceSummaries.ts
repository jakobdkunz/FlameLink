import {
  countsAsAbsence,
  resolveEffectiveAttendanceStatus,
  type AttendanceStatus,
} from "../../packages/lib/src/attendance-status";
import { ATTENDANCE_SUMMARY_BATCH_SIZE } from "../../packages/lib/src/attendance";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEasternDayBounds, getEasternStartOfDay } from "./_tz";

const MAX_CLASS_DAYS_PER_SECTION = 2_000;
const MAX_FACTS_PER_STUDENT_SECTION = 5_000;

function uniqueStudentIds(studentIds: Id<"users">[]) {
  const ids = Array.from(new Set(studentIds.map((studentId) => String(studentId))));
  if (ids.length > ATTENDANCE_SUMMARY_BATCH_SIZE) {
    throw new Error(
      `Attendance summary requests support at most ${ATTENDANCE_SUMMARY_BATCH_SIZE} students`,
    );
  }
  return ids.map((studentId) => studentId as Id<"users">);
}

async function takeBounded<T>(promise: Promise<T[]>, limit: number, label: string) {
  const rows = await promise;
  if (rows.length > limit) {
    throw new Error(`${label} exceeds the supported limit of ${limit}`);
  }
  return rows;
}

export async function getActiveClassDaysForSection(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">,
) {
  const classDays = await takeBounded(
    ctx.db
      .query("classDays")
      .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
      .take(MAX_CLASS_DAYS_PER_SECTION + 1),
    MAX_CLASS_DAYS_PER_SECTION,
    "Class-day history",
  );

  const active = await Promise.all(
    classDays.map(async (classDay) => {
      if (classDay.hasActivity === true) return classDay;
      const [attendance, manual] = await Promise.all([
        ctx.db
          .query("attendanceRecords")
          .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
          .first(),
        ctx.db
          .query("manualStatusChanges")
          .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
          .first(),
      ]);
      return attendance || manual ? classDay : null;
    }),
  );

  return active
    .filter((classDay): classDay is Doc<"classDays"> => Boolean(classDay))
    .sort((a, b) => a.date - b.date);
}

export function resolveAttendanceCell(args: {
  classDay: Doc<"classDays">;
  enrollment: Doc<"enrollments"> | null;
  attendance: Doc<"attendanceRecords"> | null;
  manual: Doc<"manualStatusChanges"> | null;
  now: number;
}) {
  const originalStatus: AttendanceStatus = args.attendance?.status ?? "BLANK";
  const manualStatus: AttendanceStatus | null = args.manual?.status ?? null;
  const { nextStartMs } = getEasternDayBounds(args.classDay.date);
  const status = resolveEffectiveAttendanceStatus({
    attendanceStatus: originalStatus,
    manualStatus,
    enrollment: args.enrollment,
    classDayEndMs: nextStartMs,
    nowMs: args.now,
  });

  return {
    status,
    originalStatus,
    isManual: Boolean(manualStatus && manualStatus !== "BLANK"),
    classDayEndMs: nextStartMs,
  };
}

export async function getAttendanceSummaryRows(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[],
  currentDayStart: number,
) {
  const ids = uniqueStudentIds(studentIds);
  if (ids.length === 0) return [];

  const [section, rows] = await Promise.all([
    ctx.db.get(sectionId),
    Promise.all(
      ids.map((studentId) =>
        ctx.db
          .query("studentSectionAttendanceSummaries")
          .withIndex("by_section_student", (q) =>
            q.eq("sectionId", sectionId).eq("studentId", studentId),
          )
          .first(),
      ),
    ),
  ]);
  if (!section) return [];
  const currentRevision = section.attendanceSummaryRevision ?? 0;

  return rows.filter(
    (row): row is Doc<"studentSectionAttendanceSummaries"> =>
      Boolean(
        row &&
          row.computedForDayStart === currentDayStart &&
          (row.computedForRevision ?? 0) === currentRevision,
      ),
  );
}

export async function computeAbsenceTotalsForStudents(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[],
  now: number,
) {
  const ids = uniqueStudentIds(studentIds);
  const byStudent = new Map<string, number>();
  for (const studentId of ids) byStudent.set(String(studentId), 0);
  if (ids.length === 0) return byStudent;

  const [classDays, enrollments, attendanceRowsByStudent, manualRowsByStudent] =
    await Promise.all([
      getActiveClassDaysForSection(ctx, sectionId),
      Promise.all(
        ids.map((studentId) =>
          ctx.db
            .query("enrollments")
            .withIndex("by_section_student", (q) =>
              q.eq("sectionId", sectionId).eq("studentId", studentId),
            )
            .first(),
        ),
      ),
      Promise.all(
        ids.map((studentId) =>
          takeBounded(
            ctx.db
              .query("attendanceRecords")
              .withIndex("by_section_student", (q) =>
                q.eq("sectionId", sectionId).eq("studentId", studentId),
              )
              .take(MAX_FACTS_PER_STUDENT_SECTION + 1),
            MAX_FACTS_PER_STUDENT_SECTION,
            "Student attendance history",
          ),
        ),
      ),
      Promise.all(
        ids.map((studentId) =>
          takeBounded(
            ctx.db
              .query("manualStatusChanges")
              .withIndex("by_section_student", (q) =>
                q.eq("sectionId", sectionId).eq("studentId", studentId),
              )
              .take(MAX_FACTS_PER_STUDENT_SECTION + 1),
            MAX_FACTS_PER_STUDENT_SECTION,
            "Student manual attendance history",
          ),
        ),
      ),
    ]);

  if (classDays.length === 0) return byStudent;

  const enrollmentByStudent = new Map(
    enrollments
      .filter((enrollment): enrollment is Doc<"enrollments"> => Boolean(enrollment))
      .map((enrollment) => [String(enrollment.studentId), enrollment]),
  );
  const attendanceByCell = new Map<string, Doc<"attendanceRecords">>();
  const manualByCell = new Map<string, Doc<"manualStatusChanges">>();

  for (const rows of attendanceRowsByStudent) {
    for (const row of rows) {
      attendanceByCell.set(`${row.classDayId}-${row.studentId}`, row);
    }
  }
  for (const rows of manualRowsByStudent) {
    for (const row of rows) {
      manualByCell.set(`${row.classDayId}-${row.studentId}`, row);
    }
  }

  for (const studentId of ids) {
    const enrollment = enrollmentByStudent.get(String(studentId)) ?? null;
    let totalAbsences = 0;
    for (const classDay of classDays) {
      const key = `${classDay._id}-${studentId}`;
      const resolved = resolveAttendanceCell({
        classDay,
        enrollment,
        attendance: attendanceByCell.get(key) ?? null,
        manual: manualByCell.get(key) ?? null,
        now,
      });
      if (
        countsAsAbsence({
          status: resolved.status,
          isManual: resolved.isManual,
          enrollment,
          classDayEndMs: resolved.classDayEndMs,
        })
      ) {
        totalAbsences += 1;
      }
    }
    byStudent.set(String(studentId), totalAbsences);
  }

  return byStudent;
}

export async function invalidateAttendanceSummary(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
) {
  const existing = await ctx.db
    .query("studentSectionAttendanceSummaries")
    .withIndex("by_section_student", (q) =>
      q.eq("sectionId", sectionId).eq("studentId", studentId),
    )
    .first();
  if (existing) await ctx.db.delete(existing._id);
}

export async function advanceAttendanceSummaryRevision(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
) {
  const section = await ctx.db.get(sectionId);
  if (!section) throw new Error("Section not found");
  const revision = (section.attendanceSummaryRevision ?? 0) + 1;
  await ctx.db.patch(sectionId, { attendanceSummaryRevision: revision });
  return revision;
}

export async function warmAttendanceSummaryRows(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[],
  now = Date.now(),
) {
  const requestedIds = uniqueStudentIds(studentIds);
  const [section, enrollmentRows] = await Promise.all([
    ctx.db.get(sectionId),
    Promise.all(
      requestedIds.map((studentId) =>
        ctx.db
          .query("enrollments")
          .withIndex("by_section_student", (q) =>
            q.eq("sectionId", sectionId).eq("studentId", studentId),
          )
          .first(),
      ),
    ),
  ]);
  if (!section) throw new Error("Section not found");
  const enrolledIds = new Set(
    enrollmentRows
      .filter((row): row is Doc<"enrollments"> => Boolean(row))
      .map((row) => String(row.studentId)),
  );
  const ids = requestedIds.filter((studentId) => enrolledIds.has(String(studentId)));
  const computedForDayStart = getEasternStartOfDay(now);
  const computedForRevision = section.attendanceSummaryRevision ?? 0;
  const totalsByStudent = await computeAbsenceTotalsForStudents(ctx, sectionId, ids, now);

  const summaries = [];
  for (const studentId of ids) {
    const totalAbsences = totalsByStudent.get(String(studentId)) ?? 0;
    const existing = await ctx.db
      .query("studentSectionAttendanceSummaries")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", sectionId).eq("studentId", studentId),
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        totalAbsences,
        computedAt: now,
        computedForDayStart,
        computedForRevision,
      });
    } else {
      await ctx.db.insert("studentSectionAttendanceSummaries", {
        sectionId,
        studentId,
        totalAbsences,
        computedAt: now,
        computedForDayStart,
        computedForRevision,
      });
    }
    summaries.push({ studentId, totalAbsences, computedAt: now });
  }

  return summaries;
}
