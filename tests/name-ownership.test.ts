import { convexTest } from 'convex-test';
import { afterEach, expect, it, vi } from 'vitest';
import { api, internal } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('blocks every manual membership path by default', async () => {
  vi.stubEnv('DEMO_MODE', 'false');
  const t = convexTest(schema, modules);
  const { teacherId, studentId, sectionId } = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', { email: 'teacher@test.edu', firstName: 'T', lastName: 'T', role: 'TEACHER', tokenIdentifier: 'test|teacher' });
    const studentId = await ctx.db.insert('users', { email: 'student@test.edu', firstName: 'S', lastName: 'S', role: 'STUDENT', tokenIdentifier: 'test|student' });
    const sectionId = await ctx.db.insert('sections', { title: 'Course', teacherId, source: 'manual', joinCode: '123456', activeEnrollmentCount: 0, attendanceSummaryRevision: 0 });
    await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: Date.now() });
    return { teacherId, studentId, sectionId };
  });
  const teacher = t.withIdentity({ tokenIdentifier: 'test|teacher', subject: 'teacher', issuer: 'test' });
  const student = t.withIdentity({ tokenIdentifier: 'test|student', subject: 'student', issuer: 'test' });
  expect(await t.query(api.functions.identityPolicy.get, {})).toEqual({ manualManagement: false });
  await expect(teacher.mutation(api.functions.enrollments.addStudent, { sectionId, email: 'new@test.edu' })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.enrollments.updateStudent, { sectionId, studentId, email: 'student@test.edu', firstName: 'New', lastName: 'Name' })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.enrollments.remove, { sectionId, studentId })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.enrollments.create, { sectionId, studentId })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.users.create, { email: 'new@test.edu', firstName: 'N', lastName: 'N', role: 'STUDENT' })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.users.update, { id: teacherId, firstName: 'New' })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.sections.create, { title: 'New course' })).rejects.toThrow(/Canvas/);
  await expect(student.mutation(api.functions.enrollments.joinByCode, { code: '123456' })).rejects.toThrow(/Canvas/);
});

it('keeps Canvas membership under Canvas control when the manual flag is on', async () => {
  vi.stubEnv('MANUAL_USER_MANAGEMENT_ENABLED', 'true');
  const t = convexTest(schema, modules);
  const { sectionId, studentId, instructorId } = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', { email: 'teacher@test.edu', firstName: 'T', lastName: 'T', role: 'TEACHER', tokenIdentifier: 'test|teacher' });
    const instructorId = await ctx.db.insert('users', { email: 'other@test.edu', firstName: 'O', lastName: 'T', role: 'TEACHER' });
    const studentId = await ctx.db.insert('users', { email: 'student@test.edu', firstName: 'S', lastName: 'T', role: 'STUDENT', tokenIdentifier: 'test|student' });
    const sectionId = await ctx.db.insert('sections', { title: 'Canvas Course', teacherId, source: 'canvas', joinCode: '123456', activeEnrollmentCount: 1, attendanceSummaryRevision: 0 });
    await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: Date.now() });
    return { sectionId, studentId, instructorId };
  });
  const teacher = t.withIdentity({ tokenIdentifier: 'test|teacher', subject: 'teacher', issuer: 'test' });
  const student = t.withIdentity({ tokenIdentifier: 'test|student', subject: 'student', issuer: 'test' });
  await expect(teacher.mutation(api.functions.enrollments.create, { sectionId, studentId })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.enrollments.remove, { sectionId, studentId })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.sections.addInstructor, { sectionId, instructorId })).rejects.toThrow(/Canvas/);
  await expect(teacher.mutation(api.functions.sections.removeInstructor, { sectionId, instructorId })).rejects.toThrow(/Canvas/);
  expect(await student.mutation(api.functions.enrollments.joinByCode, { code: '123456' })).toMatchObject({ ok: false });
});

it('keeps one name and applies Canvas, SSO, then WorkOS priority', async () => {
  vi.stubEnv('SSO_INSTITUTION_KEY', 'school');
  const t = convexTest(schema, modules);
  const args = { role: 'STUDENT' as const, email: 'student@test.edu', issuer: 'https://api.workos.com/', subject: 'user-1', tokenIdentifier: 'workos|user-1' };
  const userId = await t.mutation(internal.functions.workos.applyVerifiedName, { ...args, firstName: 'Email', lastName: 'Name', source: 'workos' });
  await t.mutation(internal.functions.workos.applyVerifiedName, { ...args, firstName: 'School', lastName: 'Name', source: 'sso' });
  await t.mutation(internal.functions.workos.applyVerifiedName, { ...args, firstName: 'Email', lastName: 'Changed', source: 'workos' });
  expect(await t.run((ctx) => ctx.db.get(userId))).toMatchObject({ firstName: 'School', lastName: 'Name', nameSource: 'sso' });
  await t.run((ctx) => ctx.db.patch(userId, { firstName: 'Canvas', lastName: 'Name', nameSource: 'canvas' }));
  await t.mutation(internal.functions.workos.applyVerifiedName, { ...args, firstName: 'School', lastName: 'Changed', source: 'sso' });
  expect(await t.run((ctx) => ctx.db.get(userId))).toMatchObject({ firstName: 'Canvas', lastName: 'Name', nameSource: 'canvas' });
});

it('checks the WorkOS session before it trusts a school name', async () => {
  vi.stubEnv('WORKOS_API_KEY', 'test-key');
  vi.stubEnv('SSO_INSTITUTION_KEY', 'school');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/sessions?limit=100&order=desc')) return new Response(JSON.stringify({ data: [{ id: 'session-1', user_id: 'user-1', status: 'active', auth_method: 'sso' }] }), { status: 200 });
    return new Response(JSON.stringify({ id: 'user-1', email: 'student@test.edu', email_verified: true, first_name: 'School', last_name: 'Name' }), { status: 200 });
  }));
  const t = convexTest(schema, modules);
  await expect(t.action(api.functions.workos.syncCurrentUser, { role: 'STUDENT' })).rejects.toThrow(/Unauthenticated/);
  const signedIn = t.withIdentity({ tokenIdentifier: 'workos|user-1', subject: 'user-1', issuer: 'https://api.workos.com/', sid: 'session-1' });
  const userId = await signedIn.action(api.functions.workos.syncCurrentUser, { role: 'STUDENT' });
  expect(await t.run((ctx) => ctx.db.get(userId))).toMatchObject({ firstName: 'School', lastName: 'Name', nameSource: 'sso' });
});
