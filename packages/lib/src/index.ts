export function normalizeName(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .toLowerCase();
}

export function formatDateMDY(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

export function formatDateFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return formatDateMDY(date);
}

export { isValidEmail } from './email';
export { buildAttendanceExport, downloadAttendanceExport, type AttendanceExportPage } from './attendance-export';
export { getWorkosRedirectUri } from './workos';
export {
  ATTENDANCE_CODE_LENGTH,
  ATTENDANCE_CODE_PATTERN,
  ATTENDANCE_SUMMARY_BATCH_SIZE,
  batchAttendanceSummaryStudentIds,
  createEmptyAttendanceCodeDigits,
  isValidAttendanceCode,
} from './attendance';
export {
  countsAsAbsence,
  resolveEffectiveAttendanceStatus,
  wasEnrolledAtClassDayEnd,
  type AttendanceEnrollmentWindow,
  type AttendanceStatus,
} from './attendance-status';
export {
  getEasternDateString,
  getEasternDayBounds,
  getEasternStartOfDay,
} from './time';
