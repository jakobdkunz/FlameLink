import { describe, expect, it } from 'vitest';
import { buildAttendanceExport, type AttendanceExportPage } from './attendance-export';

describe('browser attendance export', () => {
  it('combines multiple raw pages and resolves check-ins, absences, and manual overrides', async () => {
    const date = Date.UTC(2026, 0, 5, 12);
    const pages: AttendanceExportPage[] = [
      {
        days: [{ id: 'day-1', date }],
        students: [{
          id: 'student-1', firstName: 'Ada, Jr.', lastName: 'Lee', email: 'ada@example.com',
          enrollment: { createdAt: date - 86_400_000 },
          attendance: [{ classDayId: 'day-1', status: 'PRESENT' }], manual: [],
          attendanceCursor: null, manualCursor: null,
        }],
        continueCursor: 'next', isDone: false,
      },
      {
        days: [{ id: 'day-1', date }],
        students: [
          {
            id: 'student-2', firstName: 'Bea', lastName: 'Smith', email: 'bea@example.com',
            enrollment: { createdAt: date - 86_400_000 }, attendance: [], manual: [],
            attendanceCursor: null, manualCursor: null,
          },
          {
            id: 'student-3', firstName: 'Cy', lastName: 'Jones', email: 'cy@example.com',
            enrollment: { createdAt: date - 86_400_000 }, attendance: [],
            manual: [{ classDayId: 'day-1', status: 'EXCUSED' }],
            attendanceCursor: null, manualCursor: null,
          },
        ],
        continueCursor: 'done', isDone: true,
      },
    ];
    const cursors: Array<string | null> = [];
    const progress: number[] = [];
    const csv = await buildAttendanceExport(async (cursor) => {
      cursors.push(cursor);
      return pages[cursors.length - 1];
    }, { onProgress: (count) => progress.push(count) });

    expect(cursors).toEqual([null, 'next']);
    expect(progress).toEqual([1, 3]);
    expect(await csv.text()).toBe(
      'First Name,Last Name,Email,2026-01-05\n' +
      '"Ada, Jr.",Lee,ada@example.com,PRESENT\n' +
      'Bea,Smith,bea@example.com,ABSENT\n' +
      'Cy,Jones,cy@example.com,EXCUSED\n',
    );
  });
});
