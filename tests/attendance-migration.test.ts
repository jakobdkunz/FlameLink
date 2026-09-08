import { expect, it, vi } from 'vitest';
import { backfillAttendanceSectionIds } from '../convex/functions/migrations';
import { functionHandler } from './function-handler';

type MigrationResult = {
  attendanceRecordsUpdated: number;
  manualChangesUpdated: number;
  orphanRecordsSkipped: number;
  orphanRecordsArchived: number;
  hasMore: boolean;
};

const runBackfill = functionHandler<object, { table?: 'attendanceRecords' | 'manualStatusChanges'; quarantineOrphans?: boolean }, MigrationResult>(backfillAttendanceSectionIds);

it.each([false, true])('skips orphan records and advances the migration (last page: %s)', async (isDone) => {
  const paginate = vi.fn().mockResolvedValue({
    page: [{ _id: 'orphan', classDayId: 'missing' }, { _id: 'valid', classDayId: 'day' }],
    isDone, continueCursor: 'next',
  });
  const patch = vi.fn();
  const runAfter = vi.fn();
  const ctx = {
    db: {
      query: vi.fn().mockReturnValue({ paginate }),
      get: vi.fn(async (id) => id === 'day' ? { sectionId: 'course' } : id === 'course' ? { attendanceSummaryRevision: 2 } : null),
      patch,
    },
    scheduler: { runAfter },
  };
  const result = await runBackfill(ctx, {});
  expect(paginate).toHaveBeenCalledTimes(1);
  expect(patch).toHaveBeenCalledWith('valid', { sectionId: 'course' });
  expect(patch).toHaveBeenCalledWith('course', { attendanceSummaryRevision: 3 });
  expect(result).toEqual({ attendanceRecordsUpdated: 1, manualChangesUpdated: 0, orphanRecordsSkipped: 1, orphanRecordsArchived: 0, hasMore: true });
  expect(runAfter.mock.calls[0][2]).toEqual(isDone
    ? { limit: 100, table: 'manualStatusChanges' }
    : { limit: 100, table: 'attendanceRecords', cursor: 'next' });
});

it('finishes after the last manual-change page, even if it contains orphans', async () => {
  const runAfter = vi.fn();
  const ctx = {
    db: {
      query: () => ({ paginate: async () => ({ page: [{ classDayId: 'missing' }], isDone: true, continueCursor: '' }) }),
      get: async () => null,
    },
    scheduler: { runAfter },
  };
  const result = await runBackfill(ctx, { table: 'manualStatusChanges' });
  expect(result.hasMore).toBe(false);
  expect(result.orphanRecordsSkipped).toBe(1);
  expect(runAfter).not.toHaveBeenCalled();
});

it('archives unresolvable records intact before deleting, and does not rewrite valid rows', async () => {
  const orphan = { _id: 'orphan', _creationTime: 123, classDayId: 'missing', studentId: 'student', status: 'PRESENT' };
  const insert = vi.fn();
  const remove = vi.fn();
  const patch = vi.fn();
  const ctx = {
    db: {
      query: () => ({ paginate: async () => ({ page: [orphan, { _id: 'valid', classDayId: 'day', sectionId: 'course' }], isDone: true, continueCursor: '' }) }),
      get: async (id: string) => id === 'day' ? { sectionId: 'course' } : id === 'course' ? {} : null,
      insert, delete: remove, patch,
    },
    scheduler: { runAfter: vi.fn() },
  };
  const result = await runBackfill(ctx, { quarantineOrphans: true });
  expect(insert).toHaveBeenCalledWith('attendanceMigrationOrphans', expect.objectContaining({ originalJson: JSON.stringify(orphan), sourceId: 'orphan', reason: 'missingClassDay' }));
  expect(remove).toHaveBeenCalledExactlyOnceWith('orphan');
  expect(insert.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder[0]);
  expect(patch).not.toHaveBeenCalled();
  expect(result.orphanRecordsArchived).toBe(1);
  expect(ctx.scheduler.runAfter.mock.calls[0][2].quarantineOrphans).toBe(true);
});
