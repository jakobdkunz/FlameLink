import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEasternDayBounds, getEasternStartOfDay } from "./_tz";

type AttendanceStatus = Doc<"attendanceRecords">["status"];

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
    const wasEnrolledByDay =
      !!args.enrollment &&
      args.enrollment.createdAt <= nextStartMs &&
      (!args.enrollment.removedAt || args.enrollment.removedAt > nextStartMs);
    if (args.now >= nextStartMs) {
      effectiveStatus = wasEnrolledByDay ? "ABSENT" : "NOT_JOINED";
    }
  }

  return effectiveStatus;
}

function isNonAbsenceStatus(status: AttendanceStatus) {
  return status === "PRESENT" || status === "EXCUSED" || status === "NOT_JOINED";
}

function studentWasEligibleForClassDay(args: {
  classDay: Doc<"classDays">;
  enrollment: Doc<"enrollments"> | null;
  now: number;
}) {
  if (args.classDay.hasActivity !== true) return false;
  const { nextStartMs } = getEasternDayBounds(args.classDay.date as number);
  if (args.now < nextStartMs) return false;
  return studentWasEnrolledByClassDayEnd({
    classDay: args.classDay,
    enrollment: args.enrollment,
  });
}

function studentWasEnrolledByClassDayEnd(args: {
  classDay: Doc<"classDays">;
  enrollment: Doc<"enrollments"> | null;
}) {
  if (args.classDay.hasActivity !== true) return false;
  const { nextStartMs } = getEasternDayBounds(args.classDay.date as number);
  return (
    !!args.enrollment &&
    args.enrollment.createdAt <= nextStartMs &&
    (!args.enrollment.removedAt || args.enrollment.removedAt > nextStartMs)
  );
}

function countFinalizedEligibleEndedClassDaysForStudent(args: {
  classDays: Doc<"classDays">[];
  enrollment: Doc<"enrollments"> | null;
  now: number;
}) {
  let count = 0;
  for (const classDay of args.classDays) {
    if (
      classDay.absenceTotalsFinalizedAt !== undefined &&
      studentWasEligibleForClassDay({ classDay, enrollment: args.enrollment, now: args.now })
    ) {
      count += 1;
    }
  }
  return count;
}

async function getEffectiveStatusForStudentClassDay(
  ctx: QueryCtx | MutationCtx,
  classDay: Doc<"classDays">,
  studentId: Id<"users">,
  now: number
) {
  const [enrollment, attendance, manual] = await Promise.all([
    ctx.db
      .query("enrollments")
      .withIndex("by_section_student", (q) =>
        q.eq("sectionId", classDay.sectionId).eq("studentId", studentId)
      )
      .first(),
    ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", classDay._id).eq("studentId", studentId)
      )
      .first(),
    ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay_student", (q) =>
        q.eq("classDayId", classDay._id).eq("studentId", studentId)
      )
      .first(),
  ]);

  return resolveEffectiveStatus({
    classDay,
    enrollment,
    attendance,
    manual,
    now,
  });
}

async function upsertStudentNonAbsentTotal(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
  nonAbsentCount: number
) {
  const existing = await ctx.db
    .query("studentSectionAttendanceTotals")
    .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", studentId))
    .first();
  const nextNonAbsentCount = Math.max(0, nonAbsentCount);
  if (existing) {
    await ctx.db.patch(existing._id, {
      nonAbsentCount: nextNonAbsentCount,
      updatedAt: Date.now(),
    });
    return existing._id;
  }
  return await ctx.db.insert("studentSectionAttendanceTotals", {
    sectionId,
    studentId,
    nonAbsentCount: nextNonAbsentCount,
    updatedAt: Date.now(),
  });
}

async function adjustStudentNonAbsentTotal(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
  delta: number
) {
  if (delta === 0) return;
  const existing = await ctx.db
    .query("studentSectionAttendanceTotals")
    .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", studentId))
    .first();
  if (!existing) {
    await upsertStudentNonAbsentTotal(ctx, sectionId, studentId, Math.max(0, delta));
    return;
  }
  await ctx.db.patch(existing._id, {
    nonAbsentCount: Math.max(0, existing.nonAbsentCount + delta),
    updatedAt: Date.now(),
  });
}

export async function getFinalizedNonAbsentStateForStudentClassDay(
  ctx: QueryCtx | MutationCtx,
  classDayId: Id<"classDays">,
  studentId: Id<"users">,
  now = Date.now()
) {
  const classDay = await ctx.db.get(classDayId);
  if (!classDay || classDay.absenceTotalsFinalizedAt === undefined) return null;
  const effectiveStatus = await getEffectiveStatusForStudentClassDay(ctx, classDay, studentId, now);
  return {
    classDay,
    isNonAbsent: isNonAbsenceStatus(effectiveStatus),
  };
}

export async function syncFinalizedAttendanceTotalForStudentClassDay(
  ctx: MutationCtx,
  args: {
    classDayId: Id<"classDays">;
    studentId: Id<"users">;
    before: Awaited<ReturnType<typeof getFinalizedNonAbsentStateForStudentClassDay>>;
    now?: number;
  }
) {
  if (!args.before) return;
  const after = await getFinalizedNonAbsentStateForStudentClassDay(
    ctx,
    args.classDayId,
    args.studentId,
    args.now ?? Date.now()
  );
  if (!after) return;
  const beforeValue = args.before.isNonAbsent ? 1 : 0;
  const afterValue = after.isNonAbsent ? 1 : 0;
  await adjustStudentNonAbsentTotal(ctx, after.classDay.sectionId, args.studentId, afterValue - beforeValue);
}

export async function rebuildStudentSectionAttendanceTotal(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
  now = Date.now()
) {
  const classDays = await ctx.db
    .query("classDays")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId))
    .collect();
  let nonAbsentCount = 0;
  for (const classDay of classDays) {
    if (classDay.hasActivity !== true || classDay.absenceTotalsFinalizedAt === undefined) continue;
    const effectiveStatus = await getEffectiveStatusForStudentClassDay(ctx, classDay, studentId, now);
    if (isNonAbsenceStatus(effectiveStatus)) nonAbsentCount += 1;
  }
  return await upsertStudentNonAbsentTotal(ctx, sectionId, studentId, nonAbsentCount);
}

export async function finalizeEndedClassDayAttendanceTotals(
  ctx: MutationCtx,
  classDay: Doc<"classDays">,
  now = Date.now()
) {
  const { nextStartMs } = getEasternDayBounds(classDay.date as number);
  if (now < nextStartMs) return { finalized: false as const, processed: 0, nonAbsent: 0 };
  if (classDay.attendanceCodeExpiresAt !== undefined && now < classDay.attendanceCodeExpiresAt) {
    return { finalized: false as const, processed: 0, nonAbsent: 0 };
  }
  if (classDay.absenceTotalsFinalizedAt !== undefined) {
    return { finalized: false as const, processed: 0, nonAbsent: 0 };
  }

  const [enrollments, attendanceRecords, manualChanges] = await Promise.all([
    ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", classDay.sectionId))
      .collect(),
    ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
      .collect(),
    ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
      .collect(),
  ]);

  const attendanceByStudent = new Map<string, Doc<"attendanceRecords">>();
  for (const record of attendanceRecords) {
    attendanceByStudent.set(String(record.studentId), record);
  }
  const manualByStudent = new Map<string, Doc<"manualStatusChanges">>();
  for (const manual of manualChanges) {
    manualByStudent.set(String(manual.studentId), manual);
  }

  let processed = 0;
  let nonAbsent = 0;
  for (const enrollment of enrollments) {
    if (!studentWasEligibleForClassDay({ classDay, enrollment, now })) continue;
    const effectiveStatus = resolveEffectiveStatus({
      classDay,
      enrollment,
      attendance: attendanceByStudent.get(String(enrollment.studentId)) ?? null,
      manual: manualByStudent.get(String(enrollment.studentId)) ?? null,
      now,
    });
    if (isNonAbsenceStatus(effectiveStatus)) {
      await adjustStudentNonAbsentTotal(ctx, classDay.sectionId, enrollment.studentId, 1);
      nonAbsent += 1;
    }
    processed += 1;
  }

  await ctx.db.patch(classDay._id, { absenceTotalsFinalizedAt: now });
  return { finalized: true as const, processed, nonAbsent };
}

export async function finalizeEndedClassDayAbsenceTotalsBatch(
  ctx: MutationCtx,
  args: { now?: number; limit?: number } = {}
) {
  const now = args.now ?? Date.now();
  const limit = Math.max(1, Math.min(args.limit ?? 10, 50));
  const todayStart = getEasternStartOfDay(now);
  const classDays = await ctx.db
    .query("classDays")
    .withIndex("by_absence_totals_finalized_date", (q) =>
      q.eq("absenceTotalsFinalizedAt", undefined).lt("date", todayStart)
    )
    .take(limit);

  let finalized = 0;
  let processedStudents = 0;
  let nonAbsentStudents = 0;
  for (const classDay of classDays) {
    if (classDay.hasActivity !== true) {
      await ctx.db.patch(classDay._id, { absenceTotalsFinalizedAt: now });
      finalized += 1;
      continue;
    }
    const result = await finalizeEndedClassDayAttendanceTotals(ctx, classDay, now);
    if (result.finalized) finalized += 1;
    processedStudents += result.processed;
    nonAbsentStudents += result.nonAbsent;
  }

  return { finalized, processedStudents, nonAbsentStudents };
}

export async function getAbsenceTotalsByStudent(
  ctx: QueryCtx,
  sectionId: Id<"sections">,
  studentIds: Id<"users">[],
  classDays: Doc<"classDays">[],
  enrollmentByStudent: Map<Id<"users">, Doc<"enrollments">>,
  now = Date.now()
) {
  // Finalized days use the cheap persisted nonAbsentCount. Unfinalized days are
  // computed live so totals stay correct while the finalizer cron catches up.
  const liveClassDays = classDays.filter(
    (classDay) => classDay.hasActivity === true && classDay.absenceTotalsFinalizedAt === undefined
  );
  const liveCells = liveClassDays.flatMap((classDay) =>
    studentIds.map((studentId) => ({ classDay, studentId }))
  );
  const [totals, liveAttendanceRecords, liveManualChanges] = await Promise.all([
    Promise.all(
      studentIds.map((studentId) =>
        ctx.db
          .query("studentSectionAttendanceTotals")
          .withIndex("by_section_student", (q) => q.eq("sectionId", sectionId).eq("studentId", studentId))
          .first()
      )
    ).then((rows) => rows.filter((row): row is Doc<"studentSectionAttendanceTotals"> => Boolean(row))),
    liveCells.length > 0
      ? Promise.all(
          liveCells.map(({ classDay, studentId }) =>
            ctx.db
              .query("attendanceRecords")
              .withIndex("by_classDay_student", (q) =>
                q.eq("classDayId", classDay._id).eq("studentId", studentId)
              )
              .first()
          )
        ).then((rows) => rows.filter((row): row is Doc<"attendanceRecords"> => Boolean(row)))
      : Promise.resolve([]),
    liveCells.length > 0
      ? Promise.all(
          liveCells.map(({ classDay, studentId }) =>
            ctx.db
              .query("manualStatusChanges")
              .withIndex("by_classDay_student", (q) =>
                q.eq("classDayId", classDay._id).eq("studentId", studentId)
              )
              .first()
          )
        ).then((rows) => rows.filter((row): row is Doc<"manualStatusChanges"> => Boolean(row)))
      : Promise.resolve([]),
  ]);
  const nonAbsentByStudent = new Map<string, number>();
  for (const total of totals) {
    nonAbsentByStudent.set(String(total.studentId), total.nonAbsentCount);
  }

  const liveAttendanceByCell = new Map<string, Doc<"attendanceRecords">>();
  for (const attendance of liveAttendanceRecords) {
    liveAttendanceByCell.set(`${attendance.classDayId}-${attendance.studentId}`, attendance);
  }
  const liveManualByCell = new Map<string, Doc<"manualStatusChanges">>();
  for (const manual of liveManualChanges) {
    liveManualByCell.set(`${manual.classDayId}-${manual.studentId}`, manual);
  }

  const byStudent = new Map<string, number>();
  for (const studentId of studentIds) {
    const enrollment = enrollmentByStudent.get(studentId) ?? null;
    const eligibleEndedDays = countFinalizedEligibleEndedClassDaysForStudent({
      classDays,
      enrollment,
      now,
    });
    const nonAbsentCount = nonAbsentByStudent.get(String(studentId)) ?? 0;
    let liveAbsenceCount = 0;
    for (const classDay of liveClassDays) {
      const key = `${classDay._id}-${studentId}`;
      const attendance = liveAttendanceByCell.get(key) ?? null;
      const manual = liveManualByCell.get(key) ?? null;

      // Manual absences should count immediately, even before the class day ends.
      if (manual?.status === "ABSENT") {
        if (studentWasEnrolledByClassDayEnd({ classDay, enrollment })) {
          liveAbsenceCount += 1;
        }
        continue;
      }

      const { nextStartMs } = getEasternDayBounds(classDay.date as number);
      if (now < nextStartMs) continue;

      const effectiveStatus = resolveEffectiveStatus({
        classDay,
        enrollment,
        attendance,
        manual,
        now,
      });
      if (effectiveStatus === "ABSENT") liveAbsenceCount += 1;
    }

    byStudent.set(String(studentId), Math.max(0, eligibleEndedDays - nonAbsentCount + liveAbsenceCount));
  }
  return byStudent;
}
