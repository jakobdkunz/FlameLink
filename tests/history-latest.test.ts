import { convexTest } from 'convex-test';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
afterEach(() => vi.unstubAllEnvs());

it('returns the latest date window directly, with explicit pagination and short/empty histories intact', async () => {
  vi.stubEnv('DEMO_MODE', 'false');
  const t = convexTest(schema, modules);
  const sectionId = await t.run(async ctx => {
    const teacherId = await ctx.db.insert('users', { email: 'teacher@test.com', firstName: 'T', lastName: 'T', role: 'TEACHER', tokenIdentifier: 'test|teacher' });
    return ctx.db.insert('sections', { title: 'Report', teacherId, source: 'manual', activeEnrollmentCount: 0, attendanceSummaryRevision: 0 });
  });
  const teacher = t.withIdentity({ tokenIdentifier: 'test|teacher' });
  const args = { sectionId, offset: 0, limit: 10, latest: true };
  expect(await teacher.query(api.functions.history.getSectionHistory, args)).toMatchObject({ days: [], offset: 0 });
  const ids = await t.run(async ctx => {
    const ids = [];
    for (let i = 0; i < 30; i++) ids.push(await ctx.db.insert('classDays', { sectionId, date: 1700000000000 + i * 86400000, attendanceCode: '1234', hasActivity: true }));
    return ids;
  });
  const latest = await teacher.query(api.functions.history.getSectionHistory, args);
  expect(latest.offset).toBe(20);
  expect(latest.days.map(day => day.id)).toEqual(ids.slice(20));
  const older = await teacher.query(api.functions.history.getSectionHistory, { ...args, latest: false, offset: 10 });
  expect(older.days.map(day => day.id)).toEqual(ids.slice(10, 20));
  const short = await teacher.query(api.functions.history.getSectionHistory, { ...args, limit: 60 });
  expect(short.offset).toBe(0);
  expect(short.days).toHaveLength(30);
});
