export const ATTENDANCE_CODE_LENGTH = 4;
export const ATTENDANCE_CODE_PATTERN = /^[1-9][0-9]{3}$/;
export const ATTENDANCE_SUMMARY_BATCH_SIZE = 25;

export function createEmptyAttendanceCodeDigits() {
  return Array.from({ length: ATTENDANCE_CODE_LENGTH }, () => '');
}

export function isValidAttendanceCode(code: string) {
  return ATTENDANCE_CODE_PATTERN.test(code);
}

export function batchAttendanceSummaryStudentIds<T>(studentIds: readonly T[]): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < studentIds.length; index += ATTENDANCE_SUMMARY_BATCH_SIZE) {
    batches.push(studentIds.slice(index, index + ATTENDANCE_SUMMARY_BATCH_SIZE));
  }
  return batches;
}
