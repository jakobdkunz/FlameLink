import { expect, it, vi } from 'vitest';
import { backfillRequiredSectionMetadata, discardLegacyAttendanceSummaryCache } from '../convex/functions/migrations';

it('backfills section metadata from active enrollments, including Canvas source', async () => {
  const patch = vi.fn();
  const eq = vi.fn().mockReturnThis();
  const paginate = vi.fn().mockResolvedValue({ page: [{ _id: 'course', canvasCourseId: '123' }], isDone: false, continueCursor: 'next' });
  const take = vi.fn().mockResolvedValue([{}, {}]);
  const runAfter = vi.fn();
  const ctx = { db: {
    query: (table: string) => table === 'sections' ? { paginate } : { withIndex: (_name: string, filter: any) => { filter({ eq }); return { take }; } },
    patch,
  }, scheduler: { runAfter } };
  const result = await (backfillRequiredSectionMetadata as any)._handler(ctx, {});
  expect(eq).toHaveBeenCalledWith('removedAt', undefined);
  expect(paginate).toHaveBeenCalledWith({ numItems: 1, cursor: null });
  expect(patch).toHaveBeenCalledWith('course', { source: 'canvas', activeEnrollmentCount: 2, attendanceSummaryRevision: 0 });
  expect(result).toEqual({ updated: 1, hasMore: true });
  expect(runAfter.mock.calls[0][2]).toEqual({ cursor: 'next' });
});

it('does not rewrite complete metadata or guess a truncated enrollment count', async () => {
  const section = { _id: 'course', source: 'manual', activeEnrollmentCount: 2, attendanceSummaryRevision: 7 };
  const patch = vi.fn();
  const take = vi.fn().mockResolvedValue([{}, {}]);
  const ctx = { db: {
    query: (table: string) => table === 'sections' ? { paginate: async () => ({ page: [section], isDone: true }) } : { withIndex: () => ({ take }) }, patch,
  }, scheduler: { runAfter: vi.fn() } };
  expect(await (backfillRequiredSectionMetadata as any)._handler(ctx, {})).toEqual({ updated: 0, hasMore: false });
  expect(patch).not.toHaveBeenCalled();
  take.mockResolvedValue(Array(10_001).fill({}));
  await expect((backfillRequiredSectionMetadata as any)._handler(ctx, {})).rejects.toThrow('enrollment limit');
  expect(patch).not.toHaveBeenCalled();
});

it('discards only unverifiable summary caches, preserving dated revision-zero caches', async () => {
  const remove = vi.fn();
  const ctx = { db: {
    query: () => ({ paginate: async () => ({ page: [
      { _id: 'missing-date', computedForRevision: 0 },
      { _id: 'missing-revision', computedForDayStart: 123 },
      { _id: 'valid', computedForDayStart: 123, computedForRevision: 0 },
    ], isDone: true }) }), delete: remove,
  }, scheduler: { runAfter: vi.fn() } };
  expect(await (discardLegacyAttendanceSummaryCache as any)._handler(ctx, {})).toEqual({ discarded: 2, hasMore: false });
  expect(remove.mock.calls).toEqual([['missing-date'], ['missing-revision']]);
});
