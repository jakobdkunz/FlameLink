import { resolveEffectiveAttendanceStatus, type AttendanceStatus } from './attendance-status';
import { getEasternDateString, getEasternDayBounds } from './time';

export type AttendanceExportPage = {
  days: Array<{ id: string; date: number }>;
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    enrollment: { createdAt: number; removedAt?: number };
    attendance: Array<{ classDayId: string; status: AttendanceStatus }>;
    manual: Array<{ classDayId: string; status: AttendanceStatus }>;
  }>;
  continueCursor: string;
  isDone: boolean;
};

function csvCell(value: string) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function csvLine(values: string[]) {
  return `${values.map(csvCell).join(',')}\n`;
}

/** Fetch bounded raw facts and resolve the export entirely in the browser. */
export async function buildAttendanceExport(
  fetchPage: (cursor: string | null) => Promise<AttendanceExportPage>,
  onProgress?: (exportedStudents: number) => void,
): Promise<Blob> {
  const csvParts: string[] = [];
  const now = Date.now();
  let cursor: string | null = null;
  let expectedDayIds: string[] | null = null;
  let dayEnds: number[] = [];
  let exportedStudents = 0;

  for (;;) {
    const page = await fetchPage(cursor);
    const dayIds = page.days.map((day) => day.id);
    if (expectedDayIds === null) {
      expectedDayIds = dayIds;
      dayEnds = page.days.map((day) => getEasternDayBounds(day.date).nextStartMs);
      csvParts.push(csvLine(['First Name', 'Last Name', 'Email', ...page.days.map((day) => getEasternDateString(day.date))]));
    } else if (expectedDayIds.length !== dayIds.length || expectedDayIds.some((id, index) => id !== dayIds[index])) {
      throw new Error('Attendance days changed while exporting. Please try again.');
    }

    for (const student of page.students) {
      const attendance = new Map(student.attendance.map((record) => [record.classDayId, record.status]));
      const manual = new Map(student.manual.map((record) => [record.classDayId, record.status]));
      const statuses = page.days.map((day, index) => resolveEffectiveAttendanceStatus({
        attendanceStatus: attendance.get(day.id),
        manualStatus: manual.get(day.id),
        enrollment: student.enrollment,
        classDayEndMs: dayEnds[index],
        nowMs: now,
      }));
      csvParts.push(csvLine([student.firstName, student.lastName, student.email, ...statuses]));
      exportedStudents += 1;
    }
    onProgress?.(exportedStudents);
    if (page.isDone) break;
    if (page.continueCursor === cursor) throw new Error('Attendance export did not advance.');
    cursor = page.continueCursor;
  }

  return new Blob(csvParts, { type: 'text/csv;charset=utf-8;' });
}

export function downloadAttendanceExport(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
