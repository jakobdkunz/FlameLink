import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api, internal } from '../convex/_generated/api';
import { createHmac } from 'node:crypto';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
beforeEach(() => {
  vi.stubEnv('DEMO_MODE', 'true');
  vi.stubEnv('MANUAL_USER_MANAGEMENT_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

async function fixture() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.functions.seed.seedDemoData, {});
  const data = await t.run(async ctx => {
    const section = (await ctx.db.query('sections').first())!;
    const teacher = (await ctx.db.get(section.teacherId))!;
    const enrollment = (await ctx.db.query('enrollments').withIndex('by_section', q => q.eq('sectionId', section._id)).first())!;
    const student = (await ctx.db.get(enrollment.studentId))!;
    return { section, teacher, student, enrollment };
  });
  return { t, ...data, demoUserEmail: data.teacher.email };
}

it('archives without deleting history, hides student access, and restores without restarting sessions', async () => {
  const { t, section, teacher, student, demoUserEmail } = await fixture();
  await t.mutation(api.functions.attendance.startAttendance, { sectionId: section._id, demoUserEmail });
  const live = await t.query(api.functions.attendance.getAttendanceStatus, { sectionId: section._id, demoUserEmail });
  await t.mutation(api.functions.polls.startPoll, { sectionId: section._id, prompt: 'Test', options: ['A', 'B'], demoUserEmail });
  const before = await t.run(async ctx => ({
    roster: await ctx.db.query('enrollments').collect(),
    records: await ctx.db.query('attendanceRecords').collect(),
  }));
  await t.mutation(api.functions.sections.setArchived, { id: section._id, archived: true, demoUserEmail });
  expect((await t.mutation(api.functions.attendance.checkIn, { attendanceCode: live.attendanceCode!, demoUserEmail: student.email })).ok).toBe(false);
  expect((await t.query(api.functions.sections.getByTeacher, { teacherId: teacher._id, demoUserEmail })).some(s => s._id === section._id)).toBe(false);
  expect((await t.query(api.functions.sections.getByTeacher, { teacherId: teacher._id, archived: true, demoUserEmail })).map(s => s._id)).toContain(section._id);
  expect(await t.query(api.functions.sections.getAccessStatus, { id: section._id, demoUserEmail: student.email })).toEqual({ status: 'forbidden' });
  expect((await t.query(api.functions.history.getStudentHistory, { studentId: student._id, offset: 0, limit: 10, demoUserEmail: student.email })).sections.some(s => s.id === section._id)).toBe(false);
  await t.run(async ctx => {
    expect(await ctx.db.query('enrollments').collect()).toEqual(before.roster);
    expect(await ctx.db.query('attendanceRecords').collect()).toEqual(before.records);
    expect(await ctx.db.query('activeAttendanceCodes').withIndex('by_section', q => q.eq('sectionId', section._id)).first()).toBeNull();
    expect(await ctx.db.query('pollSessions').withIndex('by_section_active', q => q.eq('sectionId', section._id).eq('closedAt', undefined)).first()).toBeNull();
  });
  await t.mutation(api.functions.sections.setArchived, { id: section._id, archived: false, demoUserEmail });
  expect((await t.query(api.functions.sections.getAccessStatus, { id: section._id, demoUserEmail: student.email })).status).toBe('ok');
  expect((await t.query(api.functions.attendance.getAttendanceStatus, { sectionId: section._id, demoUserEmail })).codeIsActive).toBe(false);
});

it('rejects direct mutations and deletion while retaining instructor report access', async () => {
  const { t, section, teacher, student, demoUserEmail } = await fixture();
  await t.mutation(api.functions.sections.setArchived, { id: section._id, archived: true, demoUserEmail });
  await expect(t.mutation(api.functions.attendance.startAttendance, { sectionId: section._id, demoUserEmail })).rejects.toThrow(/archived/);
  await expect(t.mutation(api.functions.enrollments.remove, { sectionId: section._id, studentId: student._id, demoUserEmail })).rejects.toThrow(/archived/);
  await expect(t.mutation(api.functions.enrollments.create, { sectionId: section._id, studentId: student._id, demoUserEmail })).rejects.toThrow(/archived/);
  await expect(t.mutation(api.functions.polls.startPoll, { sectionId: section._id, prompt: 'Test', options: ['A', 'B'], demoUserEmail })).rejects.toThrow(/archived/);
  await expect(t.mutation(api.functions.sections.deleteSection, { id: section._id, demoUserEmail })).rejects.toThrow(/no longer/);
  expect((await t.query(api.functions.sections.getAccessStatus, { id: section._id, demoUserEmail })).status).toBe('ok');
  await expect(t.mutation(api.functions.history.warmSectionAttendanceSummaries, { sectionId: section._id, studentIds: [student._id], demoUserEmail })).resolves.toBeDefined();
  await expect(t.mutation(api.functions.sections.setArchived, { id: section._id, archived: false, demoUserEmail: student.email })).rejects.toThrow(/Forbidden/);
  const other = await t.run(async ctx => (await ctx.db.query('users').withIndex('by_role', q => q.eq('role', 'TEACHER')).collect()).find(u => u._id !== teacher._id)!);
  await t.run(async ctx => {
    const memberships = await ctx.db.query('sectionInstructors').withIndex('by_section_instructor', q => q.eq('sectionId', section._id).eq('instructorId', other._id)).collect();
    for (const membership of memberships) await ctx.db.delete(membership._id);
  });
  await expect(t.mutation(api.functions.sections.setArchived, { id: section._id, archived: false, demoUserEmail: other.email })).rejects.toThrow(/Forbidden/);
  await t.run(async ctx => { await ctx.db.insert('sectionInstructors', { sectionId: section._id, instructorId: other._id, createdAt: Date.now(), source: 'manual' }); });
  await expect(t.mutation(api.functions.sections.setArchived, { id: section._id, archived: false, demoUserEmail: other.email })).resolves.toBeNull();
});

it('revokes existing Canvas sessions for student reads and instructor writes', async () => {
  const { t, section, teacher, student, demoUserEmail } = await fixture();
  const secret = 'archive-test-secret';
  vi.stubEnv('LTI_GATEWAY_SESSION_SECRET', secret);
  await t.run(async ctx => {
    await ctx.db.patch(section._id, { source: 'canvas', canvasIssuer: 'canvas-test', canvasCourseId: 'course' });
    for (const user of [teacher, student]) await ctx.db.insert('identityLinks', {
      provider: 'canvas', issuer: 'canvas-test', subject: user._id, userId: user._id,
      institutionKey: 'canvas-test', createdAt: 1, updatedAt: 1,
    });
  });
  function token(role: 'teacher' | 'student') {
    const payload = Buffer.from(JSON.stringify({
      sub: role === 'teacher' ? teacher._id : student._id, role, issuer: 'canvas-test',
      audience: 'tool', courseId: 'course', sectionId: section._id, launchedAt: Date.now(),
    })).toString('base64url');
    return payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url');
  }
  const teacherToken = token('teacher');
  const studentToken = token('student');
  await expect(t.query(api.functions.canvas.getCanvasCourseSnapshot, { sectionId: section._id, canvasSessionToken: studentToken })).resolves.toBeDefined();
  await t.mutation(api.functions.sections.setArchived, { id: section._id, archived: true, demoUserEmail });
  await expect(t.query(api.functions.canvas.getCanvasCourseSnapshot, { sectionId: section._id, canvasSessionToken: studentToken })).rejects.toThrow(/archived/);
  await expect(t.mutation(api.functions.canvas.startCanvasAttendance, { sectionId: section._id, canvasSessionToken: teacherToken })).rejects.toThrow(/archived/);
});
