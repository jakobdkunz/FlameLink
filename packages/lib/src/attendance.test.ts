import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_SUMMARY_BATCH_SIZE,
  batchAttendanceSummaryStudentIds,
} from './attendance';

describe('batchAttendanceSummaryStudentIds', () => {
  it('keeps summary requests within the backend batch limit', () => {
    const studentIds = Array.from({ length: 55 }, (_, index) => `student-${index + 1}`);

    const batches = batchAttendanceSummaryStudentIds(studentIds);

    expect(batches.map((batch) => batch.length)).toEqual([25, 25, 5]);
    expect(batches.flat()).toEqual(studentIds);
    expect(batches.every((batch) => batch.length <= ATTENDANCE_SUMMARY_BATCH_SIZE)).toBe(true);
  });

  it('returns no batches for an empty roster', () => {
    expect(batchAttendanceSummaryStudentIds([])).toEqual([]);
  });
});
