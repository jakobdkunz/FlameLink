import { describe, expect, it } from 'vitest';
import {
  countsAsAbsence,
  resolveEffectiveAttendanceStatus,
  wasEnrolledAtClassDayEnd,
} from './attendance-status';

const DAY_END = 2_000;
const enrollment = { createdAt: 500 };

describe('resolveEffectiveAttendanceStatus', () => {
  it('keeps a missing record blank until the class day ends', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        enrollment,
        classDayEndMs: DAY_END,
        nowMs: DAY_END - 1,
      }),
    ).toBe('BLANK');
  });

  it('turns a missing record into an implicit absence after day-end', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        enrollment,
        classDayEndMs: DAY_END,
        nowMs: DAY_END,
      }),
    ).toBe('ABSENT');
  });

  it('uses not-enrolled when the student joined after that class day', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        enrollment: { createdAt: DAY_END + 1 },
        classDayEndMs: DAY_END,
        nowMs: DAY_END,
      }),
    ).toBe('NOT_JOINED');
  });

  it('preserves an automatic attendance record', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        attendanceStatus: 'PRESENT',
        enrollment,
        classDayEndMs: DAY_END,
        nowMs: DAY_END + 1,
      }),
    ).toBe('PRESENT');
  });

  it('always applies a manual status, including before day-end', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        attendanceStatus: 'PRESENT',
        manualStatus: 'ABSENT',
        enrollment,
        classDayEndMs: DAY_END,
        nowMs: DAY_END - 1,
      }),
    ).toBe('ABSENT');
  });

  it('treats a legacy manual blank as no override', () => {
    expect(
      resolveEffectiveAttendanceStatus({
        manualStatus: 'BLANK',
        enrollment,
        classDayEndMs: DAY_END,
        nowMs: DAY_END,
      }),
    ).toBe('ABSENT');
  });
});

describe('enrollment and absence counting', () => {
  it('does not treat removal exactly at day-end as enrolled', () => {
    expect(
      wasEnrolledAtClassDayEnd(
        { createdAt: 500, removedAt: DAY_END },
        DAY_END,
      ),
    ).toBe(false);
  });

  it('does not treat enrollment exactly at day-end as enrollment for the prior day', () => {
    expect(
      wasEnrolledAtClassDayEnd(
        { createdAt: DAY_END },
        DAY_END,
      ),
    ).toBe(false);
  });

  it('counts an absence only for a student enrolled through day-end', () => {
    expect(
      countsAsAbsence({
        status: 'ABSENT',
        enrollment,
        classDayEndMs: DAY_END,
      }),
    ).toBe(true);
    expect(
      countsAsAbsence({
        status: 'ABSENT',
        enrollment: { createdAt: DAY_END + 1 },
        classDayEndMs: DAY_END,
      }),
    ).toBe(false);
  });

  it('always counts a manual absence, even outside the enrollment window', () => {
    expect(
      countsAsAbsence({
        status: 'ABSENT',
        isManual: true,
        enrollment: { createdAt: DAY_END + 1 },
        classDayEndMs: DAY_END,
      }),
    ).toBe(true);
  });
});
