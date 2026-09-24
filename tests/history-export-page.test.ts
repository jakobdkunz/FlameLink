import { convexTest } from 'convex-test';
import { expect, it } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { buildAttendanceExport } from '../packages/lib/src/attendance-export';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');

it('exports all students through bounded pages while resolving CSV in the client', async () => {
  const t = convexTest(schema, modules);
  const date = Date.UTC(2026, 0, 5, 12);
  const sectionId = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', {
      email: 'teacher@example.com', firstName: 'Test', lastName: 'Teacher',
      role: 'TEACHER', tokenIdentifier: 'test|teacher',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Export', teacherId, source: 'manual',
      activeEnrollmentCount: 22, attendanceSummaryRevision: 0,
    });
    const dayId = await ctx.db.insert('classDays', {
      sectionId, date, attendanceCode: '1234', hasActivity: true,
    });
    for (let index = 0; index < 22; index += 1) {
      const studentId = await ctx.db.insert('users', {
        email: `student${index}@example.com`, firstName: `Student${index}`, lastName: 'Test', role: 'STUDENT',
      });
      await ctx.db.insert('enrollments', {
        sectionId, studentId, createdAt: date - 86_400_000,
      });
      if (index === 0) {
        await ctx.db.insert('attendanceRecords', {
          sectionId, classDayId: dayId, studentId, status: 'PRESENT',
        });
      }
    }
    return sectionId;
  });
  const teacher = t.withIdentity({ tokenIdentifier: 'test|teacher' });
  const cursors: Array<string | null> = [];
  const csv = await buildAttendanceExport(async (cursor) => {
    cursors.push(cursor);
    return teacher.query(api.functions.history.exportSectionHistory, { sectionId, cursor });
  });
  const lines = (await csv.text()).trim().split('\n');
  expect(cursors).toHaveLength(2);
  expect(lines).toHaveLength(23);
  expect(lines[1]).toContain('PRESENT');
  expect(lines[2]).toContain('ABSENT');
});

it('exports a student with more than 200 attendance and manual history rows', async () => {
  const t = convexTest(schema, modules);
  const firstDay = Date.UTC(2026, 0, 1, 12);
  const sectionId = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', {
      email: 'long-teacher@example.com', firstName: 'Long', lastName: 'Teacher',
      role: 'TEACHER', tokenIdentifier: 'test|long-teacher',
    });
    const studentId = await ctx.db.insert('users', {
      email: 'long-student@example.com', firstName: 'Long', lastName: 'Student', role: 'STUDENT',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Long History', teacherId, source: 'manual',
      activeEnrollmentCount: 1, attendanceSummaryRevision: 0,
    });
    await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: firstDay - 86_400_000 });
    for (let index = 0; index < 205; index += 1) {
      const classDayId = await ctx.db.insert('classDays', {
        sectionId, date: firstDay + index * 86_400_000, attendanceCode: '1234', hasActivity: true,
      });
      await ctx.db.insert('attendanceRecords', { sectionId, classDayId, studentId, status: 'PRESENT' });
      await ctx.db.insert('manualStatusChanges', {
        sectionId, classDayId, studentId, teacherId, status: 'EXCUSED', createdAt: firstDay + index * 86_400_000,
      });
    }
    return sectionId;
  });
  const teacher = t.withIdentity({ tokenIdentifier: 'test|long-teacher' });
  let extraPages = 0;
  const csv = await buildAttendanceExport(
    (cursor) => teacher.query(api.functions.history.exportSectionHistory, { sectionId, cursor }),
    { fetchFactsPage: async (studentId, attendanceCursor, manualCursor) => {
      extraPages += 1;
      return teacher.query(api.functions.history.exportSectionHistoryFacts, {
        sectionId, studentId: studentId as Id<'users'>, attendanceCursor, manualCursor,
      });
    } },
  );
  const lines = (await csv.text()).trim().split('\n');
  expect(extraPages).toBe(1);
  expect(lines).toHaveLength(2);
  expect(lines[0].split(',')).toHaveLength(208);
  expect(lines[1].split(',').slice(3)).toEqual(Array(205).fill('EXCUSED'));
});
