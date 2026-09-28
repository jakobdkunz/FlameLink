import { createHmac } from 'node:crypto';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, internal } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import schema from '../convex/schema';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
const sessionSecret = 'roster-batch-test-secret';

beforeEach(() => vi.stubEnv('LTI_GATEWAY_SESSION_SECRET', sessionSecret));
afterEach(() => vi.unstubAllEnvs());

function teacherToken(sectionId: Id<'sections'>, subject = 'teacher') {
  const payload = Buffer.from(JSON.stringify({
    sub: subject, role: 'teacher', issuer: 'canvas-test', audience: 'tool',
    courseId: 'course', sectionId, launchedAt: Date.now(),
  })).toString('base64url');
  return `${payload}.${createHmac('sha256', sessionSecret).update(payload).digest('base64url')}`;
}

it('syncs members and removes stale enrollments across bounded roster pages', async () => {
  const t = convexTest(schema, modules);
  const sectionId = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', {
      email: 'teacher@example.com', firstName: 'Test', lastName: 'Teacher', role: 'TEACHER',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Canvas Course', teacherId, source: 'canvas', canvasIssuer: 'canvas-test',
      canvasInstitutionKey: 'canvas-test', canvasCourseId: 'course',
      activeEnrollmentCount: 110, attendanceSummaryRevision: 0,
    });
    await ctx.db.insert('identityLinks', {
      userId: teacherId, provider: 'canvas', institutionKey: 'canvas-test',
      issuer: 'canvas-test', subject: 'teacher', email: 'teacher@example.com',
      createdAt: Date.now(), updatedAt: Date.now(),
    });
    for (let index = 0; index < 110; index += 1) {
      const studentId = await ctx.db.insert('users', {
        email: `student${index}@example.com`, firstName: 'Student', lastName: String(index), role: 'STUDENT',
      });
      await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: Date.now() });
    }
    return sectionId;
  });
  const base = { sectionId, canvasSessionToken: teacherToken(sectionId), syncId: 'sync-one' };
  const members = [
    { user_id: 'teacher', email: 'teacher@example.com', roles: ['Instructor'] },
    ...Array.from({ length: 125 }, (_, index) => ({
      user_id: `student-${index + 30}`, email: `student${index + 30}@example.com`, roles: ['Learner'],
    })),
  ];
  await t.mutation(api.functions.canvas.beginCanvasRosterSync, base);
  const instructorIds = new Set<Id<'users'>>();
  const studentIds = new Set<Id<'users'>>();
  let primaryInstructor: Id<'users'> | null = null;
  for (let offset = 0; offset < members.length; offset += 50) {
    const batch = await t.mutation(api.functions.canvas.syncCanvasRosterBatch, {
      ...base, members: members.slice(offset, offset + 50),
    });
    for (const id of batch.instructorIds) {
      primaryInstructor ??= id;
      instructorIds.add(id);
    }
    for (const id of batch.studentIds) studentIds.add(id);
  }
  let cursor: string | null = null;
  let pages = 0;
  for (;;) {
    const page = await t.mutation(api.functions.canvas.finishCanvasRosterSyncPage, {
      ...base, cursor, activeInstructorIds: [...instructorIds], activeStudentIds: [...studentIds],
      chosenPrimaryInstructor: primaryInstructor,
    });
    pages += 1;
    if (page.isDone) {
      expect(page.studentCount).toBe(125);
      break;
    }
    cursor = page.continueCursor;
  }
  expect(pages).toBeGreaterThan(1);
  await t.run(async (ctx) => {
    const section = (await ctx.db.get(sectionId))!;
    expect(section.activeEnrollmentCount).toBe(125);
    expect(section.canvasRosterSyncId).toBeUndefined();
    expect(section.canvasRosterSyncedAt).toBeTypeOf('number');
    const rows = await ctx.db.query('enrollments').withIndex('by_section', q => q.eq('sectionId', sectionId)).collect();
    expect(rows.filter(row => row.removedAt === undefined)).toHaveLength(125);
    expect(rows.filter(row => row.removedAt !== undefined)).toHaveLength(30);
  });
  await t.mutation(api.functions.canvas.beginCanvasRosterSync, { ...base, syncId: 'newer-sync' });
  await expect(t.mutation(api.functions.canvas.finishCanvasRosterSyncPage, {
    ...base, cursor: null, activeInstructorIds: [...instructorIds], activeStudentIds: [...studentIds],
    chosenPrimaryInstructor: primaryInstructor,
  })).rejects.toThrow(/superseded/);
});

it('keeps the syncing instructor authorized until the final reconciliation page', async () => {
  const t = convexTest(schema, modules);
  const { sectionId, syncingInstructorId } = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', {
      email: 'owner@example.com', firstName: 'Course', lastName: 'Owner', role: 'TEACHER',
    });
    const syncingInstructorId = await ctx.db.insert('users', {
      email: 'former@example.com', firstName: 'Former', lastName: 'Instructor', role: 'TEACHER',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Canvas Course', teacherId: ownerId, source: 'canvas', canvasIssuer: 'canvas-test',
      canvasInstitutionKey: 'canvas-test', canvasCourseId: 'course',
      activeEnrollmentCount: 101, attendanceSummaryRevision: 0,
    });
    for (const [userId, subject, email] of [
      [ownerId, 'owner', 'owner@example.com'],
      [syncingInstructorId, 'former', 'former@example.com'],
    ] as const) {
      await ctx.db.insert('identityLinks', {
        userId, provider: 'canvas', institutionKey: 'canvas-test', issuer: 'canvas-test',
        subject, email, createdAt: Date.now(), updatedAt: Date.now(),
      });
    }
    await ctx.db.insert('sectionInstructors', {
      sectionId, instructorId: syncingInstructorId, createdAt: Date.now(), source: 'canvas',
    });
    for (let index = 0; index < 101; index += 1) {
      const studentId = await ctx.db.insert('users', {
        email: `old${index}@example.com`, firstName: 'Old', lastName: String(index), role: 'STUDENT',
      });
      await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: Date.now() });
    }
    return { sectionId, syncingInstructorId };
  });
  const base = { sectionId, canvasSessionToken: teacherToken(sectionId, 'former'), syncId: 'removal-sync' };
  await t.mutation(api.functions.canvas.beginCanvasRosterSync, base);
  const batch = await t.mutation(api.functions.canvas.syncCanvasRosterBatch, {
    ...base, members: [{ user_id: 'owner', email: 'owner@example.com', roles: ['Instructor'] }],
  });
  const firstPage = await t.mutation(api.functions.canvas.finishCanvasRosterSyncPage, {
    ...base, cursor: null, activeInstructorIds: batch.instructorIds,
    activeStudentIds: [], chosenPrimaryInstructor: batch.instructorIds[0],
  });
  expect(firstPage.isDone).toBe(false);
  const middleInstructor = await t.run(ctx => ctx.db.query('sectionInstructors')
    .withIndex('by_section_instructor', q => q.eq('sectionId', sectionId).eq('instructorId', syncingInstructorId)).first());
  expect(middleInstructor?.removedAt).toBeUndefined();
  const lastPage = await t.mutation(api.functions.canvas.finishCanvasRosterSyncPage, {
    ...base, cursor: firstPage.continueCursor, activeInstructorIds: batch.instructorIds,
    activeStudentIds: [], chosenPrimaryInstructor: batch.instructorIds[0],
  });
  expect(lastPage.isDone).toBe(true);
  const formerInstructor = await t.run(ctx => ctx.db.query('sectionInstructors')
    .withIndex('by_section_instructor', q => q.eq('sectionId', sectionId).eq('instructorId', syncingInstructorId)).first());
  expect(formerInstructor?.removedAt).toBeTypeOf('number');
});

it('uses the Canvas roster name for a linked account and keeps it after SSO sync', async () => {
  vi.stubEnv('SSO_INSTITUTION_KEY', 'canvas-test');
  const t = convexTest(schema, modules);
  const { sectionId, studentId } = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', {
      email: 'teacher@example.com', firstName: 'Course', lastName: 'Owner', role: 'TEACHER',
    });
    await ctx.db.insert('identityLinks', {
      userId: teacherId, provider: 'canvas', institutionKey: 'canvas-test',
      issuer: 'canvas-test', subject: 'teacher', email: 'teacher@example.com',
      createdAt: Date.now(), updatedAt: Date.now(),
    });
    const studentId = await ctx.db.insert('users', {
      email: 'student@example.com', firstName: 'School', lastName: 'Name',
      nameSource: 'sso', role: 'STUDENT', institutionKey: 'canvas-test',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Canvas Course', teacherId, source: 'canvas', canvasIssuer: 'canvas-test',
      canvasInstitutionKey: 'canvas-test', canvasCourseId: 'course',
      activeEnrollmentCount: 0, attendanceSummaryRevision: 0,
    });
    return { sectionId, studentId };
  });
  const base = { sectionId, canvasSessionToken: teacherToken(sectionId), syncId: 'name-sync' };
  await t.mutation(api.functions.canvas.beginCanvasRosterSync, base);
  await t.mutation(api.functions.canvas.syncCanvasRosterBatch, {
    ...base,
    members: [
      { user_id: 'teacher', email: 'teacher@example.com', roles: ['Instructor'] },
      { user_id: 'student', email: 'student@example.com', given_name: 'Canvas', family_name: 'Name', roles: ['Learner'] },
    ],
  });
  expect(await t.run(ctx => ctx.db.get(studentId))).toMatchObject({ firstName: 'Canvas', lastName: 'Name', nameSource: 'canvas' });
  const workosId = await t.mutation(internal.functions.workos.applyVerifiedName, {
    role: 'STUDENT', email: 'student@example.com', firstName: 'New', lastName: 'School',
    source: 'sso', issuer: 'https://api.workos.com/', subject: 'user-1', tokenIdentifier: 'workos|user-1',
  });
  expect(workosId).toBe(studentId);
  expect(await t.run(ctx => ctx.db.get(studentId))).toMatchObject({ firstName: 'Canvas', lastName: 'Name', nameSource: 'canvas' });
});
