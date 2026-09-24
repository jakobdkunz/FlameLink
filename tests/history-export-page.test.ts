import { convexTest } from 'convex-test';
import { expect, it } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';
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
