export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';

export type AttendanceEnrollmentWindow = {
  createdAt: number;
  removedAt?: number;
};

export function wasEnrolledAtClassDayEnd(
  enrollment: AttendanceEnrollmentWindow | null,
  classDayEndMs: number,
) {
  return Boolean(
    enrollment &&
      enrollment.createdAt < classDayEndMs &&
      (enrollment.removedAt === undefined || enrollment.removedAt > classDayEndMs),
  );
}

export function resolveEffectiveAttendanceStatus(args: {
  attendanceStatus?: AttendanceStatus | null;
  manualStatus?: AttendanceStatus | null;
  enrollment: AttendanceEnrollmentWindow | null;
  classDayEndMs: number;
  nowMs: number;
}): AttendanceStatus {
  const attendanceStatus = args.attendanceStatus ?? 'BLANK';
  const hasManualOverride = Boolean(args.manualStatus && args.manualStatus !== 'BLANK');

  if (hasManualOverride) return args.manualStatus as AttendanceStatus;
  if (attendanceStatus !== 'BLANK') return attendanceStatus;
  if (args.nowMs < args.classDayEndMs) return 'BLANK';

  return wasEnrolledAtClassDayEnd(args.enrollment, args.classDayEndMs)
    ? 'ABSENT'
    : 'NOT_JOINED';
}

export function countsAsAbsence(args: {
  status: AttendanceStatus;
  isManual?: boolean;
  enrollment: AttendanceEnrollmentWindow | null;
  classDayEndMs: number;
}) {
  return (
    args.status === 'ABSENT' &&
    (args.isManual === true ||
      wasEnrolledAtClassDayEnd(args.enrollment, args.classDayEndMs))
  );
}
