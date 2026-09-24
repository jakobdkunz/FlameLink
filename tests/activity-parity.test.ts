import { createHmac } from 'node:crypto';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import schema from '../convex/schema';
import { buildAttendanceExport } from '../packages/lib/src/attendance-export';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
const sessionSecret = 'activity-parity-secret';

beforeEach(() => {
  vi.stubEnv('DEMO_MODE', 'false');
  vi.stubEnv('LTI_GATEWAY_SESSION_SECRET', sessionSecret);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function canvasToken(args: {
  subject: string;
  role: 'teacher' | 'student';
  sectionId: Id<'sections'>;
}) {
  const payload = Buffer.from(JSON.stringify({
    sub: args.subject,
    role: args.role,
    issuer: 'canvas-parity',
    audience: 'tool',
    courseId: 'canvas-course',
    sectionId: args.sectionId,
    launchedAt: Date.now(),
  })).toString('base64url');
  return `${payload}.${createHmac('sha256', sessionSecret).update(payload).digest('base64url')}`;
}

async function fixture() {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const teacherId = await ctx.db.insert('users', {
      email: 'teacher@test.com',
      firstName: 'Test',
      lastName: 'Teacher',
      role: 'TEACHER',
      tokenIdentifier: 'workos|teacher',
    });
    const studentId = await ctx.db.insert('users', {
      email: 'student@test.com',
      firstName: 'Test',
      lastName: 'Student',
      role: 'STUDENT',
      tokenIdentifier: 'workos|student',
    });
    const sectionId = await ctx.db.insert('sections', {
      title: 'Parity',
      teacherId,
      source: 'canvas',
      canvasCourseId: 'canvas-course',
      activeEnrollmentCount: 1,
      attendanceSummaryRevision: 0,
    });
    await ctx.db.insert('enrollments', { sectionId, studentId, createdAt: Date.now() });
    await ctx.db.insert('identityLinks', {
      userId: teacherId,
      provider: 'canvas',
      institutionKey: 'canvas-parity',
      issuer: 'canvas-parity',
      subject: 'canvas-teacher',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await ctx.db.insert('identityLinks', {
      userId: studentId,
      provider: 'canvas',
      institutionKey: 'canvas-parity',
      issuer: 'canvas-parity',
      subject: 'canvas-student',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    return { teacherId, studentId, sectionId };
  });

  return {
    t,
    ...data,
    teacher: t.withIdentity({ tokenIdentifier: 'workos|teacher' }),
    student: t.withIdentity({ tokenIdentifier: 'workos|student' }),
    teacherToken: canvasToken({ subject: 'canvas-teacher', role: 'teacher', sectionId: data.sectionId }),
    studentToken: canvasToken({ subject: 'canvas-student', role: 'student', sectionId: data.sectionId }),
  };
}

it('uses the same start validation and normalization in standalone and Canvas activities', async () => {
  const { t, teacher, teacherToken, sectionId } = await fixture();
  await expect(teacher.mutation(api.functions.wordcloud.startWordCloud, {
    sectionId,
    prompt: '   ',
  })).rejects.toThrow('Prompt must be 1-500 chars');
  await expect(t.mutation(api.functions.canvas.startCanvasWordCloud, {
    sectionId,
    canvasSessionToken: teacherToken,
    prompt: '   ',
  })).rejects.toThrow('Prompt must be 1-500 chars');

  const longOption = 'x'.repeat(101);
  await expect(teacher.mutation(api.functions.polls.startPoll, {
    sectionId,
    prompt: 'Question',
    options: ['Yes', longOption],
  })).rejects.toThrow('Option text must be 1-100 chars');
  await expect(t.mutation(api.functions.canvas.startCanvasPoll, {
    sectionId,
    canvasSessionToken: teacherToken,
    prompt: 'Question',
    options: ['Yes', longOption],
  })).rejects.toThrow('Option text must be 1-100 chars');

  const standaloneId = await teacher.mutation(api.functions.wordcloud.startWordCloud, {
    sectionId,
    prompt: '  Describe today  ',
  });
  const canvasId = await t.mutation(api.functions.canvas.startCanvasWordCloud, {
    sectionId,
    canvasSessionToken: teacherToken,
    prompt: '  Describe today  ',
  });
  await t.run(async (ctx) => {
    expect((await ctx.db.get(standaloneId))?.prompt).toBe('Describe today');
    expect((await ctx.db.get(canvasId))?.prompt).toBe('Describe today');
  });
});

it('applies the same word-cloud submission rules in standalone and Canvas', async () => {
  const { t, student, studentToken, studentId, sectionId } = await fixture();
  const sessions = await t.run(async (ctx) => ({
    standalone: await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Standalone',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    }),
    canvas: await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Canvas',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    }),
  }));

  await student.mutation(api.functions.wordcloud.submitAnswer, {
    sessionId: sessions.standalone,
    text: 'Hello',
  });
  await t.mutation(api.functions.canvas.submitCanvasWordCloudAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: sessions.canvas,
    text: 'Hello',
  });
  await expect(student.mutation(api.functions.wordcloud.submitAnswer, {
    sessionId: sessions.standalone,
    text: '  hello  ',
  })).rejects.toThrow('already submitted');
  await expect(t.mutation(api.functions.canvas.submitCanvasWordCloudAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: sessions.canvas,
    text: '  hello  ',
  })).rejects.toThrow('already submitted');

  const capped = await t.run(async (ctx) => {
    const standalone = await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Standalone cap',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    });
    const canvas = await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Canvas cap',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    });
    for (const sessionId of [standalone, canvas]) {
      for (let index = 0; index < 25; index += 1) {
        await ctx.db.insert('wordCloudAnswers', {
          sessionId,
          studentId,
          text: `word-${index}`,
          createdAt: Date.now(),
        });
      }
    }
    return { standalone, canvas };
  });
  await expect(student.mutation(api.functions.wordcloud.submitAnswer, {
    sessionId: capped.standalone,
    text: 'new',
  })).rejects.toThrow('Submission limit reached');
  await expect(t.mutation(api.functions.canvas.submitCanvasWordCloudAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: capped.canvas,
    text: 'new',
  })).rejects.toThrow('Submission limit reached');

  await t.run(async (ctx) => {
    for (const sessionId of [sessions.standalone, sessions.canvas]) {
      expect(await ctx.db.query('rateLimits').withIndex('by_user_key', (query) =>
        query.eq('userId', studentId).eq('key', `wc:answer:${sessionId}`),
      ).first()).not.toBeNull();
    }
  });
});

it('rejects closed activity submissions and invalid poll choices through both entry points', async () => {
  const { t, student, studentToken, sectionId } = await fixture();
  const sessions = await t.run(async (ctx) => ({
    wordCloud: await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Closed',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
      closedAt: Date.now(),
    }),
    poll: await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Closed',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: Date.now(),
      closedAt: Date.now(),
    }),
    standalonePoll: await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Open',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: Date.now(),
    }),
    canvasPoll: await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Open',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: Date.now(),
    }),
  }));

  await expect(student.mutation(api.functions.wordcloud.submitAnswer, {
    sessionId: sessions.wordCloud,
    text: 'late',
  })).rejects.toThrow('session not found');
  await expect(t.mutation(api.functions.canvas.submitCanvasWordCloudAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: sessions.wordCloud,
    text: 'late',
  })).rejects.toThrow('session not found');
  await expect(student.mutation(api.functions.polls.submitAnswer, {
    sessionId: sessions.poll,
    optionIdx: 0,
  })).rejects.toThrow('session not found');
  await expect(t.mutation(api.functions.canvas.submitCanvasPollAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: sessions.poll,
    optionIdx: 0,
  })).rejects.toThrow('session not found');

  await expect(student.mutation(api.functions.polls.submitAnswer, {
    sessionId: sessions.standalonePoll,
    optionIdx: 2,
  })).rejects.toThrow('Invalid poll option');
  await expect(t.mutation(api.functions.canvas.submitCanvasPollAnswer, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: sessions.canvasPoll,
    optionIdx: 2,
  })).rejects.toThrow('Invalid poll option');
});

it('uses the same close, result-toggle, and heartbeat write rules', async () => {
  const { t, teacher, teacherToken, teacherId, sectionId } = await fixture();
  const now = Date.UTC(2026, 8, 7, 12);
  const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
  const sessions = await t.run(async (ctx) => ({
    standaloneWordCloud: await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Standalone',
      showPromptToStudents: true,
      allowMultipleAnswers: false,
      createdAt: now,
      instructorLastSeenAt: now,
    }),
    canvasWordCloud: await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Canvas',
      showPromptToStudents: true,
      allowMultipleAnswers: false,
      createdAt: now,
      instructorLastSeenAt: now,
    }),
    standalonePoll: await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Standalone',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: now,
      instructorLastSeenAt: now,
    }),
    canvasPoll: await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Canvas',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: now,
      instructorLastSeenAt: now,
    }),
  }));

  await teacher.mutation(api.functions.wordcloud.heartbeat, { sessionId: sessions.standaloneWordCloud });
  await t.mutation(api.functions.canvas.heartbeatCanvasActivity, {
    sectionId,
    canvasSessionToken: teacherToken,
    kind: 'wordcloud',
    sessionId: sessions.canvasWordCloud,
  });
  await t.run(async (ctx) => {
    expect((await ctx.db.get(sessions.standaloneWordCloud))?.instructorLastSeenAt).toBe(now);
    expect((await ctx.db.get(sessions.canvasWordCloud))?.instructorLastSeenAt).toBe(now);
  });

  nowSpy.mockReturnValue(now + 6_000);
  await teacher.mutation(api.functions.wordcloud.heartbeat, { sessionId: sessions.standaloneWordCloud });
  await t.mutation(api.functions.canvas.heartbeatCanvasActivity, {
    sectionId,
    canvasSessionToken: teacherToken,
    kind: 'wordcloud',
    sessionId: sessions.canvasWordCloud,
  });
  await teacher.mutation(api.functions.polls.toggleResults, { sessionId: sessions.standalonePoll });
  const canvasToggle = await t.mutation(api.functions.canvas.toggleCanvasPollResults, {
    sectionId,
    canvasSessionToken: teacherToken,
    sessionId: sessions.canvasPoll,
  });
  await teacher.mutation(api.functions.wordcloud.closeSession, { sessionId: sessions.standaloneWordCloud });
  await t.mutation(api.functions.canvas.closeCanvasActivity, {
    sectionId,
    canvasSessionToken: teacherToken,
    kind: 'wordcloud',
    sessionId: sessions.canvasWordCloud,
  });

  await t.run(async (ctx) => {
    expect((await ctx.db.get(sessions.standaloneWordCloud))?.instructorLastSeenAt).toBe(now + 6_000);
    expect((await ctx.db.get(sessions.canvasWordCloud))?.instructorLastSeenAt).toBe(now + 6_000);
    expect((await ctx.db.get(sessions.standalonePoll))?.showResults).toBe(false);
    expect((await ctx.db.get(sessions.canvasPoll))?.showResults).toBe(false);
    expect(canvasToggle.showResults).toBe(false);
    expect((await ctx.db.get(sessions.standaloneWordCloud))?.closedAt).toBe(now + 6_000);
    expect((await ctx.db.get(sessions.canvasWordCloud))?.closedAt).toBe(now + 6_000);
    for (const sessionId of [sessions.standaloneWordCloud, sessions.canvasWordCloud]) {
      expect(await ctx.db.query('rateLimits').withIndex('by_user_key', (query) =>
        query.eq('userId', teacherId).eq('key', `wc:close:${sessionId}`),
      ).first()).not.toBeNull();
    }
  });
});

it('aggregates word-cloud and poll results the same way', async () => {
  const { t, teacher, teacherToken, studentId, sectionId } = await fixture();
  const sessions = await t.run(async (ctx) => {
    const standaloneWordCloud = await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Words',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    });
    const canvasWordCloud = await ctx.db.insert('wordCloudSessions', {
      sectionId,
      prompt: 'Words',
      showPromptToStudents: true,
      allowMultipleAnswers: true,
      createdAt: Date.now(),
    });
    const standalonePoll = await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Pick',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: Date.now(),
    });
    const canvasPoll = await ctx.db.insert('pollSessions', {
      sectionId,
      prompt: 'Pick',
      optionsJson: JSON.stringify(['A', 'B']),
      showResults: true,
      createdAt: Date.now(),
    });
    for (const sessionId of [standaloneWordCloud, canvasWordCloud]) {
      for (const text of ['Alpha', 'Alpha', 'Beta']) {
        await ctx.db.insert('wordCloudAnswers', { sessionId, studentId, text, createdAt: Date.now() });
      }
    }
    for (const sessionId of [standalonePoll, canvasPoll]) {
      for (const optionIdx of [0, 0, 1]) {
        await ctx.db.insert('pollAnswers', { sessionId, studentId, optionIdx, createdAt: Date.now() });
      }
    }
    return { standaloneWordCloud, canvasWordCloud, standalonePoll, canvasPoll };
  });

  const standaloneWords = await teacher.query(api.functions.wordcloud.getResults, {
    sessionId: sessions.standaloneWordCloud,
  });
  const canvasWords = await t.query(api.functions.canvas.getCanvasWordCloudResults, {
    sectionId,
    canvasSessionToken: teacherToken,
    sessionId: sessions.canvasWordCloud,
  });
  expect(canvasWords.results).toEqual(standaloneWords?.results);
  expect(canvasWords.totalAnswers).toBe(standaloneWords?.totalAnswers);

  const standalonePoll = await teacher.query(api.functions.polls.getResults, {
    sessionId: sessions.standalonePoll,
  });
  const canvasPoll = await t.query(api.functions.canvas.getCanvasPollResults, {
    sectionId,
    canvasSessionToken: teacherToken,
    sessionId: sessions.canvasPoll,
  });
  expect(canvasPoll.results).toEqual(standalonePoll?.results);
  expect(canvasPoll.totalAnswers).toBe(standalonePoll?.totalAnswers);
});

it('opens standalone and Canvas instructor history on the same latest date window', async () => {
  const { t, teacher, teacherToken, sectionId } = await fixture();
  const dayIds = await t.run(async (ctx) => {
    const ids: Id<'classDays'>[] = [];
    for (let index = 0; index < 70; index += 1) {
      ids.push(await ctx.db.insert('classDays', {
        sectionId,
        date: Date.UTC(2026, 0, index + 1, 12),
        attendanceCode: '1234',
        hasActivity: true,
      }));
    }
    return ids;
  });
  const standalone = await teacher.query(api.functions.history.getSectionHistory, {
    sectionId,
    offset: 0,
    limit: 10,
    latest: true,
  });
  const canvas = await t.query(api.functions.canvas.getCanvasSectionHistory, {
    sectionId,
    canvasSessionToken: teacherToken,
    offset: 0,
    limit: 10,
    latest: true,
  });
  expect(standalone.offset).toBe(60);
  expect(canvas.offset).toBe(60);
  expect(standalone.days.map((day) => day.id)).toEqual(dayIds.slice(60));
  expect(canvas.days.map((day) => day.id)).toEqual(dayIds.slice(60));

  const [wideStandalone, wideCanvas] = await Promise.all([
    teacher.query(api.functions.history.getSectionHistory, {
      sectionId,
      offset: 0,
      limit: 60,
      latest: true,
    }),
    t.query(api.functions.canvas.getCanvasSectionHistory, {
      sectionId,
      canvasSessionToken: teacherToken,
      offset: 0,
      limit: 60,
      latest: true,
    }),
  ]);
  expect(wideStandalone.days).toHaveLength(60);
  expect(wideCanvas.days).toHaveLength(60);
  expect(wideCanvas.days.map((day) => day.id)).toEqual(wideStandalone.days.map((day) => day.id));
});

it('reports the enrolled roster before attendance starts in both surfaces', async () => {
  const { t, teacher, teacherToken, sectionId } = await fixture();
  const [standalone, canvas] = await Promise.all([
    teacher.query(api.functions.attendance.getAttendanceStatus, { sectionId }),
    t.query(api.functions.canvas.getCanvasAttendanceStatus, {
      sectionId,
      canvasSessionToken: teacherToken,
    }),
  ]);
  expect(standalone).toEqual(canvas);
  expect(standalone).toMatchObject({ hasActiveAttendance: false, totalStudents: 1 });
});

it('exports more than 200 attendance days identically in standalone and Canvas', async () => {
  const { t, teacher, teacherToken, sectionId, studentId } = await fixture();
  const firstDay = Date.UTC(2026, 0, 1, 12);
  await t.run(async (ctx) => {
    const enrollment = await ctx.db.query('enrollments')
      .withIndex('by_section_student', q => q.eq('sectionId', sectionId).eq('studentId', studentId)).first();
    await ctx.db.patch(enrollment!._id, { createdAt: firstDay - 86_400_000 });
    for (let index = 0; index < 205; index += 1) {
      const classDayId = await ctx.db.insert('classDays', {
        sectionId, date: firstDay + index * 86_400_000,
        attendanceCode: '1234', hasActivity: true,
      });
      await ctx.db.insert('attendanceRecords', { sectionId, classDayId, studentId, status: 'PRESENT' });
    }
  });
  const standalone = await buildAttendanceExport(
    (cursor) => teacher.query(api.functions.history.exportSectionHistory, { sectionId, cursor }),
    { fetchFactsPage: (id, attendanceCursor, manualCursor) =>
      teacher.query(api.functions.history.exportSectionHistoryFacts, {
        sectionId, studentId: id as Id<'users'>, attendanceCursor, manualCursor,
      }) },
  );
  const canvas = await buildAttendanceExport(
    (cursor) => t.query(api.functions.canvas.exportCanvasSectionHistory, {
      sectionId, canvasSessionToken: teacherToken, cursor,
    }),
    { fetchFactsPage: (id, attendanceCursor, manualCursor) =>
      t.query(api.functions.canvas.exportCanvasSectionHistoryFacts, {
        sectionId, canvasSessionToken: teacherToken, studentId: id as Id<'users'>,
        attendanceCursor, manualCursor,
      }) },
  );
  expect(await canvas.text()).toBe(await standalone.text());
});

it('opens Canvas student history on the same newest days as standalone', async () => {
  const { t, student, studentToken, studentId, sectionId } = await fixture();
  await t.run(async (ctx) => {
    for (let index = 0; index < 25; index += 1) {
      await ctx.db.insert('classDays', {
        sectionId,
        date: Date.UTC(2026, 0, index + 1, 12),
        attendanceCode: '1234',
        hasActivity: true,
      });
    }
  });
  for (const offset of [0, 12, 24]) {
    const [standalone, canvas] = await Promise.all([
      student.query(api.functions.history.getStudentHistory, { studentId, offset, limit: 12 }),
      t.query(api.functions.canvas.getCanvasStudentHistory, {
        sectionId,
        canvasSessionToken: studentToken,
        offset,
        limit: 12,
      }),
    ]);
    expect(canvas.days).toEqual(standalone.days);
    expect(canvas.totalDays).toBe(standalone.totalDays);
    expect(canvas.days).toHaveLength(Math.min(12, 25 - offset));
  }
});

it('uses the same student visibility for activity results', async () => {
  const { t, teacher, student, studentToken, teacherToken, sectionId } = await fixture();
  const wordSessionId = await teacher.mutation(api.functions.wordcloud.startWordCloud, {
    sectionId,
    prompt: 'One word',
  });
  const pollSessionId = await teacher.mutation(api.functions.polls.startPoll, {
    sectionId,
    prompt: 'Choose one',
    options: ['Yes', 'No'],
    showResults: false,
  });
  expect(await student.query(api.functions.wordcloud.getResults, { sessionId: wordSessionId })).not.toBeNull();
  expect(await t.query(api.functions.canvas.getCanvasWordCloudResults, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: wordSessionId,
  })).toMatchObject({ totalAnswers: 0 });
  await expect(student.query(api.functions.polls.getResults, { sessionId: pollSessionId })).rejects.toThrow('Forbidden');
  await expect(t.query(api.functions.canvas.getCanvasPollResults, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: pollSessionId,
  })).rejects.toThrow('Forbidden');
  await teacher.mutation(api.functions.polls.toggleResults, { sessionId: pollSessionId });
  expect(await student.query(api.functions.polls.getResults, { sessionId: pollSessionId })).not.toBeNull();
  expect(await t.query(api.functions.canvas.getCanvasPollResults, {
    sectionId,
    canvasSessionToken: studentToken,
    sessionId: pollSessionId,
  })).toMatchObject({ totalAnswers: 0 });
  expect(await t.query(api.functions.canvas.getCanvasPollResults, {
    sectionId,
    canvasSessionToken: teacherToken,
    sessionId: pollSessionId,
  })).toMatchObject({ totalAnswers: 0 });
});

it('applies the same manual attendance edits through both instructor entry points', async () => {
  const { t, teacher, teacherToken, studentId, sectionId } = await fixture();
  const classDayId = await t.run(async (ctx) => ctx.db.insert('classDays', {
    sectionId,
    date: Date.now(),
    attendanceCode: '1234',
    hasActivity: true,
  }));
  await teacher.mutation(api.functions.attendance.updateManualStatus, {
    classDayId, studentId, status: 'EXCUSED',
  });
  expect(await t.run(async (ctx) => ctx.db.query('manualStatusChanges')
    .withIndex('by_classDay_student', (q) => q.eq('classDayId', classDayId).eq('studentId', studentId))
    .first())).toMatchObject({ status: 'EXCUSED' });
  await t.mutation(api.functions.canvas.updateCanvasManualStatus, {
    sectionId, canvasSessionToken: teacherToken, classDayId, studentId, status: 'BLANK',
  });
  expect(await t.run(async (ctx) => ctx.db.query('manualStatusChanges')
    .withIndex('by_classDay_student', (q) => q.eq('classDayId', classDayId).eq('studentId', studentId))
    .first())).toBeNull();
  await t.mutation(api.functions.canvas.updateCanvasManualStatus, {
    sectionId, canvasSessionToken: teacherToken, classDayId, studentId, status: 'PRESENT',
  });
  await teacher.mutation(api.functions.attendance.updateManualStatus, {
    classDayId, studentId, status: 'BLANK',
  });
  expect(await t.run(async (ctx) => ctx.db.query('manualStatusChanges')
    .withIndex('by_classDay_student', (q) => q.eq('classDayId', classDayId).eq('studentId', studentId))
    .first())).toBeNull();
});
