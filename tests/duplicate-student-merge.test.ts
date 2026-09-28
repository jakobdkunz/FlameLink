import { convexTest } from 'convex-test';
import { expect, it } from 'vitest';
import { internal } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');

it('merges two unlinked student rows and keeps one active enrollment', async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', { email: 'teacher@example.com', firstName: 'Test', lastName: 'Teacher', role: 'TEACHER' });
    const keepUserId = await ctx.db.insert('users', { email: 'student@example.com', firstName: 'First', lastName: 'Student', role: 'STUDENT' });
    const removeUserId = await ctx.db.insert('users', { email: 'student@example.com', firstName: 'Second', lastName: 'Student', role: 'STUDENT' });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Course', teacherId, source: 'canvas', activeEnrollmentCount: 2, attendanceSummaryRevision: 0,
    });
    await ctx.db.insert('enrollments', { sectionId, studentId: keepUserId, createdAt: 1 });
    await ctx.db.insert('enrollments', { sectionId, studentId: removeUserId, createdAt: 2 });
    return { keepUserId, removeUserId, sectionId };
  });

  await expect(t.mutation(internal.functions.migrations.mergeUnlinkedDuplicateStudents, {
    keepUserId: ids.keepUserId, removeUserId: ids.removeUserId,
  }))
    .resolves.toEqual({ enrollmentsMoved: 0, duplicateEnrollmentsRemoved: 1 });
  await t.run(async (ctx) => {
    expect(await ctx.db.get(ids.removeUserId)).toBeNull();
    const section = await ctx.db.get(ids.sectionId);
    expect(section?.activeEnrollmentCount).toBe(1);
    const enrollments = await ctx.db.query('enrollments')
      .withIndex('by_section', q => q.eq('sectionId', ids.sectionId)).collect();
    expect(enrollments).toHaveLength(1);
    expect(enrollments[0].studentId).toBe(ids.keepUserId);
  });
});

it('refuses to remove a student with a linked sign-in identity', async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const keepUserId = await ctx.db.insert('users', { email: 'student@example.com', firstName: 'First', lastName: 'Student', role: 'STUDENT' });
    const removeUserId = await ctx.db.insert('users', { email: 'student@example.com', firstName: 'Second', lastName: 'Student', role: 'STUDENT' });
    await ctx.db.insert('identityLinks', {
      userId: removeUserId, provider: 'canvas', institutionKey: 'school', issuer: 'canvas', subject: 'student',
      email: 'student@example.com', createdAt: 1, updatedAt: 1,
    });
    return { keepUserId, removeUserId };
  });

  await expect(t.mutation(internal.functions.migrations.mergeUnlinkedDuplicateStudents, ids))
    .rejects.toThrow(/linked identity or activity data/);
  await t.run(async (ctx) => {
    expect(await ctx.db.get(ids.removeUserId)).not.toBeNull();
  });
});
