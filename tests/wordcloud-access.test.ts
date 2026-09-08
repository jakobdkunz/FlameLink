import { convexTest } from 'convex-test';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
afterEach(() => vi.unstubAllEnvs());

it('word-cloud details and answers are available only to the course instructor', async () => {
  vi.stubEnv('DEMO_MODE', 'false');
  const t = convexTest(schema, modules);
  const sessionId = await t.run(async ctx => {
    const teacherId = await ctx.db.insert('users', { email: 'owner@test.com', firstName: 'Owner', lastName: 'Test', role: 'TEACHER', tokenIdentifier: 'test|owner' });
    const studentId = await ctx.db.insert('users', { email: 'student@test.com', firstName: 'Student', lastName: 'Test', role: 'STUDENT', tokenIdentifier: 'test|student' });
    await ctx.db.insert('users', { email: 'other@test.com', firstName: 'Other', lastName: 'Test', role: 'TEACHER', tokenIdentifier: 'test|other' });
    const sectionId = await ctx.db.insert('sections', { title: 'Course', teacherId, source: 'manual', activeEnrollmentCount: 0, attendanceSummaryRevision: 0 });
    const id = await ctx.db.insert('wordCloudSessions', { sectionId, prompt: 'Test', showPromptToStudents: true, allowMultipleAnswers: false, createdAt: Date.now() });
    await ctx.db.insert('wordCloudAnswers', { sessionId: id, studentId, text: 'Answer', createdAt: Date.now() });
    return id;
  });
  const owner = t.withIdentity({ tokenIdentifier: 'test|owner' });
  expect(await owner.query(api.functions.wordcloud.getActiveSession, { sessionId })).toMatchObject({ prompt: 'Test' });
  expect(await owner.query(api.functions.wordcloud.getAnswers, { sessionId })).toHaveLength(1);
  for (const client of [t, t.withIdentity({ tokenIdentifier: 'test|student' }), t.withIdentity({ tokenIdentifier: 'test|other' })]) {
    await expect(client.query(api.functions.wordcloud.getActiveSession, { sessionId })).rejects.toThrow();
    await expect(client.query(api.functions.wordcloud.getAnswers, { sessionId })).rejects.toThrow();
  }
  vi.stubEnv('DEMO_MODE', 'true');
  await t.run(async ctx => {
    const owner = await ctx.db.query('users').withIndex('by_email', q => q.eq('email', 'owner@test.com')).unique();
    await ctx.db.patch(owner!._id, { email: 'james.mitchell@example.com' });
  });
  expect(await t.query(api.functions.wordcloud.getAnswers, { sessionId, demoUserEmail: 'james.mitchell@example.com' })).toHaveLength(1);
});
