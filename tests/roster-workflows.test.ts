import { convexTest } from 'convex-test';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';
import { getEasternStartOfDay } from '../convex/functions/_tz';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
afterEach(() => vi.unstubAllEnvs());
async function fixture() {
  vi.stubEnv('DEMO_MODE', 'false');
  vi.stubEnv('MANUAL_USER_MANAGEMENT_ENABLED', 'true');
  const t = convexTest(schema, modules);
  const { teacherId, sectionId } = await t.run(async ctx => {
    const teacherId = await ctx.db.insert('users', { email: 'teacher@test.com', firstName: 'T', lastName: 'T', role: 'TEACHER', tokenIdentifier: 'test|teacher' });
    const sectionId = await ctx.db.insert('sections', { title: 'Course', teacherId, source: 'manual', activeEnrollmentCount: 0, attendanceSummaryRevision: 0 });
    return { teacherId, sectionId };
  });
  return { t, teacher: t.withIdentity({ tokenIdentifier: 'test|teacher', subject: 'teacher', issuer: 'test' }), teacherId, sectionId };
}

it('repeated Add Student, CSV, and undo requests create exactly one student and enrollment', async () => {
  const { t, teacher, sectionId } = await fixture();
  expect(await teacher.mutation(api.functions.enrollments.addStudent, { sectionId, email: 'new@test.com' })).toEqual({ needsNames: true });
  const args = { sectionId, email: ' NEW@test.com ', firstName: 'New', lastName: 'Student' };
  const results = await Promise.all(Array.from({ length: 3 }, () => teacher.mutation(api.functions.enrollments.addStudent, args)));
  expect(new Set(results.map(r => r.needsNames ? null : r.studentId)).size).toBe(1);
  const result = results[0];
  if (result.needsNames) throw new Error('Student not added');
  await teacher.mutation(api.functions.enrollments.remove, { sectionId, studentId: result.studentId });
  await teacher.mutation(api.functions.enrollments.create, { sectionId, studentId: result.studentId });
  await t.run(async ctx => {
    expect(await ctx.db.query('users').withIndex('by_email', q => q.eq('email', 'new@test.com')).collect()).toHaveLength(1);
    expect(await ctx.db.query('enrollments').collect()).toHaveLength(1);
    expect((await ctx.db.get(sectionId))!.activeEnrollmentCount).toBe(1);
  });
});

it('edits an enrolled student through the roster API, including email, with scoped permissions', async () => {
  const { t, teacher, sectionId } = await fixture();
  const result = await teacher.mutation(api.functions.enrollments.addStudent, { sectionId, email: 'typo@test.com', firstName: 'New', lastName: 'Student' });
  if (result.needsNames) throw new Error('Student not added');
  const edit = { sectionId, studentId: result.studentId, email: 'correct@test.com', firstName: 'Correct', lastName: 'Name' };
  await teacher.mutation(api.functions.enrollments.updateStudent, edit);
  await t.run(async ctx => {
    expect(await ctx.db.get(result.studentId)).toMatchObject({ email: 'correct@test.com', firstName: 'Correct', lastName: 'Name' });
    await ctx.db.insert('users', { email: 'other@test.com', firstName: 'O', lastName: 'O', role: 'TEACHER', tokenIdentifier: 'test|other' });
  });
  await expect(t.withIdentity({ tokenIdentifier: 'test|other', subject: 'other', issuer: 'test' }).mutation(api.functions.enrollments.updateStudent, edit)).rejects.toThrow();
  await t.run(ctx => ctx.db.patch(result.studentId, { tokenIdentifier: 'test|student' }));
  await expect(teacher.mutation(api.functions.enrollments.updateStudent, { ...edit, email: 'stolen@test.com' })).rejects.toThrow(/already signed in/);
  await teacher.mutation(api.functions.sections.setArchived, { id: sectionId, archived: true });
  await expect(teacher.mutation(api.functions.enrollments.updateStudent, edit)).rejects.toThrow(/archived/);
  await expect(teacher.mutation(api.functions.enrollments.addStudent, { sectionId, email: 'blocked@test.com', firstName: 'B', lastName: 'B' })).rejects.toThrow(/archived/);
  expect(await t.run(ctx => ctx.db.query('users').withIndex('by_email', q => q.eq('email', 'blocked@test.com')).first())).toBeNull();
});

it('loads real absence totals for successive visible batches, including archived reports', async () => {
  const { t, teacher, sectionId } = await fixture();
  const ids = [];
  for (let i = 0; i < 26; i++) {
    const result = await teacher.mutation(api.functions.enrollments.addStudent, { sectionId, email: `student${i}@test.com`, firstName: 'Student', lastName: String(i) });
    if (!result.needsNames) ids.push(result.studentId);
  }
  const today = getEasternStartOfDay(Date.now());
  await t.run(async ctx => {
    await ctx.db.insert('classDays', { sectionId, date: today - 86_400_000, attendanceCode: '1234', hasActivity: true });
    for (const row of await ctx.db.query('enrollments').collect()) await ctx.db.patch(row._id, { createdAt: today - 172_800_000 });
  });
  for (const archived of [false, true]) {
    await teacher.mutation(api.functions.sections.setArchived, { id: sectionId, archived });
    for (const studentIds of [ids.slice(0, 25), ids.slice(25)]) {
      await teacher.mutation(api.functions.history.warmSectionAttendanceSummaries, { sectionId, studentIds });
      const response = await teacher.query(api.functions.history.getSectionAttendanceSummaries, { sectionId, studentIds, currentDayStart: today });
      expect(response.summaries).toHaveLength(studentIds.length);
      expect(response.summaries.every(row => row.totalAbsences === 1)).toBe(true);
    }
  }
});
