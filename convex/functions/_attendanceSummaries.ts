import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEasternDayBounds } from "./_tz";

type AttendanceStatus = Doc<"attendanceRecords">["status"];

function uniqueStudentIds(studentIds: Id<"users">[]) {
  return Array.from(new Set(studentIds.map((studentId) => String(studentId))))
    .slice(0, 100)
    .map((studentId) => studentId as Id<"users">);
}

function studentWasEnrolledByClassDayEnd(args: {
  classDay: Doc<"classDays">;
  enrollment: Doc<"enrollments"> | null;
}) {
  const { nextStartMs } = getEasternDayBounds(args.classDay.date as number);
  return (
    !!args.enrollment &&
    args.enrollment.createdAt <= nextStartMs &&
    (!args.enrollment.removedAt || args.enrollment.removedAt > nextStartMs)
  );
}

async function getActiveClassDaysForSection(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">
) {
  const classDays = await ctx.db
    .query("classDays")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();

  const active = await Promise.all(
    classDays.map(async (classDay) => {
      if (classDay.hasActivity === true) return classDay as Doc<"classDays">;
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
      return attendance || manual ? (classDay as Doc<"classDays">) : null;
    })
  );

  return active
    .filter((classDay): classDay is Doc<"classDays"> => Boolean(classDay))
    .sort((a, b) => (a.date as number) - (b.date as number));
}

function resolveEffectiveStatus(args: {
  classDay: Doc<"classDays">;
  enrollment: Doc<"enrollments"> | null;
  attendance: Doc<"attendanceRecords"> | null;
  manual: Doc<"manualStatusChanges"> | null;
  now: number;
}): AttendanceStatus {
  const originalStatus = args.attendance?.status ?? "BLANK";
  const hasManual = !!args.manual && args.manual.status !== "BLANK";
  let effectiveStatus: AttendanceStatus = hasManual ? args.manual!.status : originalStatus;

  if (!hasManual && (!args.attendance || args.attendance.status === "BLANK")) {
    const { nextStartMs } = getEasternDayBounds(args.classDay.date as number);
    if (args.now >= nextStartMs) {
      effectiveStatus = studentWasEnrolledByClassDayEnd({
        classDay: args.classDay,
        enrollment: args.enrollment,
      })
        ? "ABSENT"
        : "NOT_JOINED";
    }
  }

  return effectiveStatus;
}

export async function getAttendanceSummaryRows(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[]
) {
  const ids = uniqueStudentIds(studentIds);
  if (ids.length === 0) return [];
  return await Promise.all(
    ids.map((studentId) =>
      ctx.db
        .query("studentSectionAttendanceSummaries")
        .withIndex("by_section_student", (q) =>
          q.eq("sectionId", sectionId).eq("studentId", studentId)
        )
        .first()
    )
  ).then((rows) => rows.filter((row): row is Doc<"studentSectionAttendanceSummaries"> => Boolean(row)));
}

export async function computeAbsenceTotalsForStudents(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[],
  now = Date.now()
) {
  const ids = uniqueStudentIds(studentIds);
  const byStudent = new Map<string, number>();
  for (const studentId of ids) byStudent.set(String(studentId), 0);
  if (ids.length === 0) return byStudent;

  const [classDays, enrollments] = await Promise.all([
    getActiveClassDaysForSection(ctx, sectionId),
    ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
      .collect(),
  ]);
  const classDayIds = new Set(classDays.map((classDay) => String(classDay._id)));
  const classDayById = new Map(classDays.map((classDay) => [String(classDay._id), classDay]));
  const enrollmentByStudent = new Map(enrollments.map((enrollment) => [String(enrollment.studentId), enrollment]));
  if (classDays.length === 0) return byStudent;

  const [attendanceRowsByStudent, manualRowsByStudent] = await Promise.all([
    Promise.all(
      ids.map((studentId) =>
        ctx.db
          .query("attendanceRecords")
          .withIndex("by_student", (q) => q.eq("studentId", studentId))
          .collect()
      )
    ),
    Promise.all(
      ids.map((studentId) =>
        ctx.db
          .query("manualStatusChanges")
          .withIndex("by_student", (q) => q.eq("studentId", studentId))
          .collect()
      )
    ),
  ]);

  const attendanceByCell = new Map<string, Doc<"attendanceRecords">>();
  for (const attendanceRows of attendanceRowsByStudent) {
    for (const attendance of attendanceRows) {
      if (!classDayIds.has(String(attendance.classDayId))) continue;
      attendanceByCell.set(`${attendance.classDayId}-${attendance.studentId}`, attendance);
    }
  }

  const manualByCell = new Map<string, Doc<"manualStatusChanges">>();
  for (const manualRows of manualRowsByStudent) {
    for (const manual of manualRows) {
      if (!classDayIds.has(String(manual.classDayId))) continue;
      manualByCell.set(`${manual.classDayId}-${manual.studentId}`, manual);
    }
  }

  for (const studentId of ids) {
    const enrollment = enrollmentByStudent.get(String(studentId)) ?? null;
    let totalAbsences = 0;
    for (const classDay of classDays) {
      const key = `${classDay._id}-${studentId}`;
      const manual = manualByCell.get(key) ?? null;
      const effectiveStatus = resolveEffectiveStatus({
        classDay: classDayById.get(String(classDay._id)) ?? classDay,
        enrollment,
        attendance: attendanceByCell.get(key) ?? null,
        manual,
        now,
      });
      if (
        effectiveStatus === "ABSENT" &&
        studentWasEnrolledByClassDayEnd({ classDay, enrollment })
      ) {
        totalAbsences += 1;
      }
    }
    byStudent.set(String(studentId), totalAbsences);
  }

  return byStudent;
}

export async function warmAttendanceSummaryRows(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[]
) {
  const requestedIds = uniqueStudentIds(studentIds);
  const enrollmentRows = await Promise.all(
    requestedIds.map((studentId) =>
      ctx.db
        .query("enrollments")
        .withIndex("by_section_student", (q) =>
          q.eq("sectionId", sectionId).eq("studentId", studentId)
        )
        .first()
    )
  );
  const enrolledIds = new Set(
    enrollmentRows
      .filter((row): row is Doc<"enrollments"> => Boolean(row))
      .map((row) => String(row.studentId))
  );
  const ids = requestedIds.filter((studentId) => enrolledIds.has(String(studentId)));
  const computedAt = Date.now();
  const totalsByStudent = await computeAbsenceTotalsForStudents(ctx, sectionId, ids, computedAt);

  const summaries = [];
  for (const studentId of ids) {
    const totalAbsences = totalsByStudent.get(String(studentId)) ?? 0;
    const existing = await ctx.db
      .query("studentSectionAttendanceSummaries")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", sectionId).eq("studentId", studentId)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { totalAbsences, computedAt });
      summaries.push({ studentId, totalAbsences, computedAt });
      continue;
    }
    await ctx.db.insert("studentSectionAttendanceSummaries", {
      sectionId,
      studentId,
      totalAbsences,
      computedAt,
    });
    summaries.push({ studentId, totalAbsences, computedAt });
  }

  return summaries;
}
