export const ATTENDANCE_CODE_LENGTH = 4;
export const ATTENDANCE_CODE_PATTERN = /^[1-9][0-9]{3}$/;

export function createEmptyAttendanceCodeDigits() {
  return Array.from({ length: ATTENDANCE_CODE_LENGTH }, () => '');
}

export function isValidAttendanceCode(code: string) {
  return ATTENDANCE_CODE_PATTERN.test(code);
}
