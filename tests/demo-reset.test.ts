import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api, internal } from '../convex/_generated/api';
import type { Id, TableNames } from '../convex/_generated/dataModel';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
beforeEach(() => vi.stubEnv('DEMO_MODE', 'true'));
afterEach(() => vi.unstubAllEnvs());

it('the reset used by both header buttons reseeds valid data repeatedly and removes stale state', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.functions.seed.seedDemoData, {});
  const old = await t.run(async ctx => {
    const course = (await ctx.db.query('sections').first())!;
    const day = (await ctx.db.query('classDays').withIndex('by_section', q => q.eq('sectionId', course._id)).first())!;
    const enrollment = (await ctx.db.query('enrollments').withIndex('by_section', q => q.eq('sectionId', course._id)).first())!;
    await ctx.db.insert('activeAttendanceCodes', { sectionId: course._id, classDayId: day._id, code: '1234', createdAt: 1, updatedAt: 1, expiresAt: Date.now() + 100_000 });
    await ctx.db.insert('attendanceCountShards', { classDayId: day._id, shard: 0, checkedInCount: 1, updatedAt: 1 });
    await ctx.db.insert('studentSectionAttendanceSummaries', { sectionId: course._id, studentId: enrollment.studentId, totalAbsences: 999, computedAt: 1, computedForDayStart: 1, computedForRevision: 0 });
    await ctx.db.insert('identityLinks', { userId: enrollment.studentId, provider: 'sso', institutionKey: 'test', issuer: 'test', subject: 'test', createdAt: 1, updatedAt: 1 });
    const archive = await ctx.db.insert('attendanceMigrationOrphans', { sourceTable: 'attendanceRecords', sourceId: 'historical', originalJson: '{}', reason: 'missingClassDay', archivedAt: 1 });
    return { course: course._id, archive };
  });

  for (const email of ['james.mitchell@example.com', 'alice.anderson@example.com']) {
    // Same mutation and arguments sent by the teacher and student reset buttons.
    await expect(t.mutation(api.functions.demo.resetDemoData, { demoUserEmail: email })).resolves.toEqual({ message: 'Demo data reset successfully' });
    const studentId = await t.run(async ctx => {
      expect(await ctx.db.get(old.course)).toBeNull();
      expect(await ctx.db.get(old.archive)).not.toBeNull();
      const courses = await ctx.db.query('sections').collect();
      expect(courses).toHaveLength(8);
      expect(await ctx.db.query('users').collect()).toHaveLength(32);
      for (const table of ['activeAttendanceCodes', 'attendanceCountShards', 'studentSectionAttendanceSummaries', 'identityLinks'] as const) {
        expect(await ctx.db.query(table).collect()).toHaveLength(0);
      }
      let count = 0;
      for (const table of Object.keys(schema.tables) as TableNames[]) {
        if (table === 'attendanceMigrationOrphans') continue;
        const rows = await ctx.db.query(table).collect();
        count += rows.length;
        for (const row of rows) {
          for (const field of ['sectionId', 'classDayId', 'teacherId', 'studentId', 'instructorId', 'userId'] as const) {
            if (field in row) {
              const foreignId = (row as unknown as Record<string, unknown>)[field] as Id<TableNames>;
              expect(await ctx.db.get(foreignId)).not.toBeNull();
            }
          }
        }
      }
      // Leave headroom for the reset's 4,000 deletes within the write budget.
      expect(count).toBeLessThan(4_000);
      for (const course of courses) {
        const enrolled = await ctx.db.query('enrollments').withIndex('by_section_removedAt', q => q.eq('sectionId', course._id).eq('removedAt', undefined)).collect();
        expect(course.activeEnrollmentCount).toBe(enrolled.length);
        expect(course.source).toBe('manual');
        expect(course.attendanceSummaryRevision).toBe(0);
      }
      return (await ctx.db.query('users').withIndex('by_email', q => q.eq('email', 'alice.anderson@example.com')).first())!._id;
    });
    const history = await t.query(api.functions.history.getStudentHistory, { studentId, offset: 0, limit: 200, demoUserEmail: 'alice.anderson@example.com' });
    expect(history.sections.length).toBeGreaterThan(0);
    for (const section of history.sections) {
      const days = history.records.find(row => row?.sectionId === section.id)!.byDate;
      const absences = Object.values(days).filter(row => row.status === 'ABSENT').length;
      expect(history.totals.find(row => row.sectionId === section.id)!.total).toBe(absences);
    }
  }
}, 20_000);

it('refuses to reset outside demo mode without deleting data', async () => {
  const t = convexTest(schema, modules);
  const id = await t.run(ctx => ctx.db.insert('users', { firstName: 'James', lastName: 'Mitchell', email: 'james.mitchell@example.com', role: 'TEACHER' }));
  vi.stubEnv('DEMO_MODE', 'false');
  await expect(t.mutation(api.functions.demo.resetDemoData, { demoUserEmail: 'james.mitchell@example.com' })).rejects.toThrow('only available in demo mode');
  expect(await t.run(ctx => ctx.db.get(id))).not.toBeNull();
});

it('runs the nightly reset only when both demo and nightly reset are enabled', async () => {
  const t = convexTest(schema, modules);
  const visitor = await t.run(ctx => ctx.db.insert('users', { firstName: 'Visitor', lastName: 'Change', email: 'visitor@example.com', role: 'STUDENT' }));

  vi.stubEnv('DEMO_NIGHTLY_RESET_ENABLED', 'false');
  await expect(t.mutation(internal.functions.demo.resetDemoDataNightly, {})).resolves.toEqual({ status: 'skipped', removedRecords: 0 });
  expect(await t.run(ctx => ctx.db.get(visitor))).not.toBeNull();

  vi.stubEnv('DEMO_NIGHTLY_RESET_ENABLED', 'true');
  vi.stubEnv('DEMO_MODE', 'false');
  await expect(t.mutation(internal.functions.demo.resetDemoDataNightly, {})).resolves.toEqual({ status: 'skipped', removedRecords: 0 });
  expect(await t.run(ctx => ctx.db.get(visitor))).not.toBeNull();

  vi.stubEnv('DEMO_MODE', 'true');
  await expect(t.mutation(internal.functions.demo.resetDemoDataNightly, {})).resolves.toEqual({ status: 'reset', removedRecords: 1 });
  await t.run(async ctx => {
    expect(await ctx.db.get(visitor)).toBeNull();
    expect(await ctx.db.query('sections').collect()).toHaveLength(8);
    const days = await ctx.db.query('classDays').collect();
    expect(Math.max(...days.map(day => day.date))).toBeGreaterThan(Date.now() - 24 * 60 * 60 * 1000);
  });
}, 20_000);

it('rolls back all deletions when the bounded reset is too large', async () => {
  const t = convexTest(schema, modules);
  const id = await t.run(async ctx => {
    const id = await ctx.db.insert('users', { firstName: 'James', lastName: 'Mitchell', email: 'james.mitchell@example.com', role: 'TEACHER' });
    const link = await ctx.db.insert('identityLinks', { userId: id, provider: 'sso', institutionKey: 'test', issuer: 'test', subject: 'test', createdAt: 1, updatedAt: 1 });
    for (let i = 0; i < 4_001; i++) await ctx.db.insert('rateLimits', { userId: id, key: String(i), count: 1, windowStart: 1 });
    return { user: id, link };
  });
  await expect(t.mutation(api.functions.demo.resetDemoData, { demoUserEmail: 'james.mitchell@example.com' })).rejects.toThrow('too large');
  expect(await t.run(ctx => ctx.db.get(id.user))).not.toBeNull();
  expect(await t.run(ctx => ctx.db.get(id.link))).not.toBeNull();
  expect(await t.run(ctx => ctx.db.query('rateLimits').collect())).toHaveLength(4_001);
}, 20_000);
