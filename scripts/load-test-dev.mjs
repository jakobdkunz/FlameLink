/**
 * Bounded, read-only load against the configured Convex development deployment.
 * It deliberately cannot target production or reach the Free S16 concurrency caps.
 *
 * Run: pnpm load:dev --requests=300 --query-concurrency=12 --sessions=700
 *                    --hold-seconds=10 --exports=2
 */
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { ConvexClient, ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';

const LIMITS = {
  requests: 600,
  queryConcurrency: 14,
  sessions: 800,
  holdSeconds: 30,
  exports: 5,
  functionCalls: 5_000,
};
const DEFAULTS = { requests: 36, queryConcurrency: 8, sessions: 20, holdSeconds: 5, exports: 2 };
const STOP_LATENCY_MS = 5_000;
const teacherEmail = 'james.mitchell@example.com';
const studentEmails = [
  'alice.anderson@example.com',
  'bob.bennett@example.com',
  'carol.chen@example.com',
  'dave.davis@example.com',
  'eve.edwards@example.com',
];
const refs = {
  userByEmail: makeFunctionReference('functions/auth:getUserByEmail'),
  teacherSections: makeFunctionReference('functions/sections:getByTeacher'),
  studentEnrollments: makeFunctionReference('functions/enrollments:getByStudent'),
  studentHistory: makeFunctionReference('functions/history:getStudentHistory'),
  sectionHistory: makeFunctionReference('functions/history:getSectionHistory'),
  exportPage: makeFunctionReference('functions/history:exportSectionHistory'),
  exportFacts: makeFunctionReference('functions/history:exportSectionHistoryFacts'),
};

function options() {
  const parsed = { ...DEFAULTS };
  for (const arg of process.argv.slice(2)) {
    const match = /^--(requests|query-concurrency|sessions|hold-seconds|exports)=(\d+)$/.exec(arg);
    if (!match) throw new Error(`Unknown option: ${arg}`);
    const key = match[1].replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
    parsed[key] = Number(match[2]);
  }
  for (const [key, maximum] of Object.entries(LIMITS)) {
    if (key === 'functionCalls') continue;
    const minimum = key === 'queryConcurrency' ? 1 : 0;
    if (!Number.isSafeInteger(parsed[key]) || parsed[key] < minimum || parsed[key] > maximum) {
      throw new Error(`${key} must be between ${minimum} and ${maximum}`);
    }
  }
  return parsed;
}

function developmentUrl() {
  const lines = readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/);
  const entries = Object.fromEntries(
    lines
      .map((line) => /^([A-Z_]+)=(.*)$/.exec(line))
      .filter(Boolean)
      .map((match) => [match[1], match[2].trim().replace(/^['"]|['"]$/g, '')]),
  );
  const deployment = entries.CONVEX_DEPLOYMENT?.match(/^dev:([a-z0-9-]+)$/)?.[1];
  const url = entries.CONVEX_URL;
  if (!deployment || url !== `https://${deployment}.convex.cloud`) {
    throw new Error(
      'Refusing to load test: .env.local must name a matching Convex dev deployment and URL',
    );
  }
  return url;
}

function percentile(samples, percentage) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil((percentage / 100) * sorted.length) - 1]);
}

function summary(samples) {
  return {
    count: samples.length,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
    maxMs: samples.length ? Math.round(Math.max(...samples)) : null,
  };
}

async function main() {
  const run = options();
  const url = developmentUrl();
  const http = new ConvexHttpClient(url, { logger: false });
  let functionCalls = 0;
  async function query(ref, args) {
    if (++functionCalls > LIMITS.functionCalls) throw new Error('Function-call safety cap reached');
    return http.query(ref, args);
  }

  // This succeeds only when this deployment has seeded demo users and DEMO_MODE=true.
  const [teacher, ...students] = await Promise.all([
    query(refs.userByEmail, { email: teacherEmail }),
    ...studentEmails.map((email) => query(refs.userByEmail, { email })),
  ]);
  if (!teacher || students.some((student) => !student)) {
    throw new Error('Seeded demo instructor and students are required');
  }
  const sections = await query(refs.teacherSections, {
    teacherId: teacher._id,
    demoUserEmail: teacherEmail,
  });
  const section = sections.find((item) => (item.activeEnrollmentCount ?? 0) > 0);
  if (!section) throw new Error('Demo instructor has no populated course');

  const workloads = [
    [
      'instructor courses',
      refs.teacherSections,
      () => ({ teacherId: teacher._id, demoUserEmail: teacherEmail }),
    ],
    [
      'student courses',
      refs.studentEnrollments,
      (index) => ({
        studentId: students[index % students.length]._id,
        demoUserEmail: studentEmails[index % students.length],
      }),
    ],
    [
      'student history',
      refs.studentHistory,
      (index) => ({
        studentId: students[index % students.length]._id,
        offset: index % 10,
        limit: 1 + (index % 20),
        demoUserEmail: studentEmails[index % students.length],
      }),
    ],
    [
      'instructor history',
      refs.sectionHistory,
      (index) => ({
        sectionId: section._id,
        offset: index % 10,
        limit: 1 + (index % 20),
        studentOffset: index % 12,
        studentLimit: 20 - (index % 5),
        demoUserEmail: teacherEmail,
      }),
    ],
  ];
  const queryResults = {};
  const each = Math.floor(run.requests / workloads.length);
  let extra = run.requests % workloads.length;
  let stopped = null;
  const clients = [];
  const sessionDurations = [];
  const sessionErrors = [];
  let subscriptionUpdates = 0;
  const exportDurations = [];
  const exportSizes = [];
  try {
    // Wait for each small cohort before opening the next. Stop ramping on errors.
    for (let offset = 0; offset < run.sessions; offset += 25) {
      const firstValues = [];
      for (let i = offset; i < Math.min(offset + 25, run.sessions); i++) {
        if (++functionCalls > LIMITS.functionCalls)
          throw new Error('Function-call safety cap reached');
        const client = new ConvexClient(url, {
          logger: false,
          onServerDisconnectError: (message) => {
            sessionErrors.push(message);
            stopped = 'subscription disconnected';
          },
        });
        clients.push(client);
        const started = performance.now();
        firstValues.push(
          new Promise((resolve) => {
            let settled = false;
            const timeout = setTimeout(() => {
              if (settled) return;
              settled = true;
              sessionErrors.push('Initial subscription timed out');
              resolve();
            }, 15_000);
            client.onUpdate(
              refs.studentEnrollments,
              {
                studentId: students[i % students.length]._id,
                demoUserEmail: studentEmails[i % students.length],
              },
              () => {
                if (settled) {
                  subscriptionUpdates += 1;
                  if (subscriptionUpdates > 100) {
                    stopped = 'too many subscription updates';
                    void client.close();
                  }
                  return;
                }
                settled = true;
                clearTimeout(timeout);
                sessionDurations.push(performance.now() - started);
                resolve();
              },
              (error) => {
                if (settled) {
                  sessionErrors.push(String(error));
                  stopped = 'subscription error after connection';
                  return;
                }
                settled = true;
                clearTimeout(timeout);
                sessionErrors.push(String(error));
                resolve();
              },
            );
          }),
        );
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await Promise.all(firstValues);
      if (sessionErrors.length > 0) {
        stopped = 'subscription error during ramp';
        break;
      }
    }

    for (const [label, ref, argsForIndex] of workloads) {
      if (stopped) break;
      const count = each + (extra-- > 0 ? 1 : 0);
      const durations = [];
      const errors = [];
      for (let offset = 0; offset < count; offset += run.queryConcurrency) {
        const batchDurations = [];
        await Promise.all(
          Array.from(
            { length: Math.min(run.queryConcurrency, count - offset) },
            async (_, index) => {
              const started = performance.now();
              try {
                await query(ref, argsForIndex(offset + index));
                const elapsed = performance.now() - started;
                durations.push(elapsed);
                batchDurations.push(elapsed);
              } catch (error) {
                errors.push(String(error));
              }
            },
          ),
        );
        if (errors.length > 0 || batchDurations.some((elapsed) => elapsed > STOP_LATENCY_MS)) {
          stopped =
            errors.length > 0
              ? `query error in ${label}`
              : `query exceeded ${STOP_LATENCY_MS} ms in ${label}`;
          break;
        }
      }
      queryResults[label] = { ...summary(durations), errors: errors.length, firstError: errors[0] };
    }

    for (let i = 0; i < run.exports && !stopped; i++) {
      const started = performance.now();
      let cursor = null;
      let students = 0;
      let days = 0;
      do {
        const page = await query(refs.exportPage, {
          sectionId: section._id,
          cursor,
          demoUserEmail: teacherEmail,
        });
        students += page.students.length;
        days = page.days.length;
        for (const person of page.students) {
          let attendanceCursor = person.attendanceCursor;
          let manualCursor = person.manualCursor;
          while (attendanceCursor !== null || manualCursor !== null) {
            const facts = await query(refs.exportFacts, {
              sectionId: section._id,
              studentId: person.id,
              attendanceCursor,
              manualCursor,
              demoUserEmail: teacherEmail,
            });
            attendanceCursor = facts.attendanceCursor;
            manualCursor = facts.manualCursor;
          }
        }
        cursor = page.isDone ? null : page.continueCursor;
      } while (cursor !== null);
      exportDurations.push(performance.now() - started);
      exportSizes.push({ students, days });
    }

    if (run.sessions > 0 && !stopped)
      await new Promise((resolve) => setTimeout(resolve, run.holdSeconds * 1_000));
  } finally {
    await Promise.all(clients.map((client) => client.close()));
  }

  const result = {
    developmentDeployment: true,
    sampleCourse: { students: section.activeEnrollmentCount ?? null },
    instructorAndStudentQueries: queryResults,
    fullExportFetch: { ...summary(exportDurations), sizes: exportSizes },
    concurrentSubscriptions: {
      ...summary(sessionDurations),
      opened: clients.length,
      updates: subscriptionUpdates,
      errors: sessionErrors.length,
      firstError: sessionErrors[0],
    },
    estimatedFunctionCalls: functionCalls,
    stopped,
  };
  console.log(JSON.stringify(result, null, 2));
  if (
    stopped ||
    Object.values(queryResults).some((item) => item.errors > 0) ||
    sessionErrors.length > 0
  ) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
