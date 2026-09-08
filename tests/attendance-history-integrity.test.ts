import { afterEach, expect, it, vi } from 'vitest';
import { getStudentHistory } from '../convex/functions/history';
import { backfillAttendanceSectionIds } from '../convex/functions/migrations';
import schema from '../convex/schema';
import { functionHandler } from './function-handler';

vi.mock('../convex/functions/_auth', () => ({
  requireStudent: async () => ({ _id: 'student', role: 'STUDENT' }),
  requireTeacher: vi.fn(),
  requireTeacherOwnsSection: vi.fn(),
}));

afterEach(() => vi.restoreAllMocks());

type FixtureRow = { _id: string; [field: string]: unknown };
type StudentHistoryResult = {
  records: Array<{ byDate: Record<string, { status: string }> }>;
  totals: Array<{ total: number }>;
};
type MigrationResult = { attendanceRecordsUpdated: number };
const runStudentHistory = functionHandler<unknown, { studentId: string; offset: number; limit: number }, StudentHistoryResult>(getStudentHistory);
const runBackfill = functionHandler<unknown, object, MigrationResult>(backfillAttendanceSectionIds);

function fixture(legacy = false) {
  const tables: Record<string, FixtureRow[]> = {
    sections: [{ _id: 'course', title: 'MATH350 - Discrete Math' }],
    enrollments: [{ _id: 'enrollment', sectionId: 'course', studentId: 'student', createdAt: 0 }],
    users: [{ _id: 'teacher', firstName: 'Test', lastName: 'Instructor' }],
    classDays: Array.from({ length: 8 }, (_, index) => ({
      _id: `day${index}`, sectionId: 'course', date: Date.UTC(2026, 7, index + 1, 12), hasActivity: true,
    })),
    attendanceRecords: Array.from({ length: 6 }, (_, index) => ({
      _id: `record${index}`, classDayId: `day${index}`, studentId: 'student', status: 'PRESENT',
      ...(legacy ? {} : { sectionId: 'course' }),
    })),
    manualStatusChanges: [],
  };
  const ctx = {
    db: {
      get: async (id: string) => Object.values(tables).flat().find(row => row._id === id) ?? null,
      patch: async (id: string, fields: object) => Object.assign(Object.values(tables).flat().find(row => row._id === id), fields),
      query: (table: string) => {
        let rows = tables[table] ?? [];
        const query = {
          withIndex: (_name: string, filter: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            const range = { eq: (field: string, value: unknown) => { rows = rows.filter(row => row[field] === value); return range; } };
            filter(range);
            return query;
          },
          collect: async () => rows,
          take: async (n: number) => rows.slice(0, n),
          first: async () => rows[0] ?? null,
          paginate: async () => ({ page: rows, isDone: true, continueCursor: '' }),
        };
        return query;
      },
    },
    scheduler: { runAfter: vi.fn() },
  };
  return { ctx, tables };
}

async function history(ctx: unknown) {
  return runStudentHistory(ctx, { studentId: 'student', offset: 0, limit: 100 });
}

it('requires course IDs for both kinds of attendance facts', () => {
  for (const table of ['attendanceRecords', 'manualStatusChanges'] as const) {
    expect(schema.tables[table].validator.fields.sectionId.isOptional).toBe('required');
  }
});

it('requires section and cache metadata used for accurate, inexpensive totals', () => {
  for (const field of ['source', 'activeEnrollmentCount', 'attendanceSummaryRevision'] as const) {
    expect(schema.tables.sections.validator.fields[field].isOptional).toBe('required');
  }
  for (const field of ['computedForDayStart', 'computedForRevision'] as const) {
    expect(schema.tables.studentSectionAttendanceSummaries.validator.fields[field].isOptional).toBe('required');
  }
});

it('repairs the legacy 8-versus-2 discrepancy and invalidates cached totals', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 8, 4, 12));
  const { ctx, tables } = fixture(true);
  const before = await history(ctx);
  expect(before.totals[0].total).toBe(8);
  const result = await runBackfill(ctx, {});
  expect(result.attendanceRecordsUpdated).toBe(6);
  expect(tables.sections[0].attendanceSummaryRevision).toBe(1);
  const after = await history(ctx);
  const absences = Object.values(after.records[0].byDate).filter((record) => record.status === 'ABSENT').length;
  expect(absences).toBe(2);
  expect(after.totals[0].total).toBe(absences);
  const again = await runBackfill(ctx, {});
  expect(again.attendanceRecordsUpdated).toBe(0);
  expect(tables.sections[0].attendanceSummaryRevision).toBe(1);
});

it('keeps totals consistent with manual overrides, including a manually absent current day', async () => {
  const now = Date.UTC(2026, 8, 4, 12);
  vi.spyOn(Date, 'now').mockReturnValue(now);
  const { ctx, tables } = fixture();
  tables.classDays.push({ _id: 'today', sectionId: 'course', date: now, hasActivity: true });
  tables.manualStatusChanges.push(
    { _id: 'excused', sectionId: 'course', studentId: 'student', classDayId: 'day6', status: 'EXCUSED', teacherId: 'teacher', createdAt: now },
    { _id: 'absent', sectionId: 'course', studentId: 'student', classDayId: 'today', status: 'ABSENT', teacherId: 'teacher', createdAt: now },
  );
  const result = await history(ctx);
  const absences = Object.values(result.records[0].byDate).filter((record) => record.status === 'ABSENT').length;
  expect(absences).toBe(2);
  expect(result.totals[0].total).toBe(absences);
});
