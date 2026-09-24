/**
 * Small, read-only smoke load against the configured Convex development deployment.
 * It deliberately cannot target production or exceed its fixed request/session caps.
 *
 * Run: node scripts/load-test-dev.mjs [--requests=36] [--sessions=20]
 *                                     [--hold-seconds=5] [--exports=2]
 */
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { ConvexClient, ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const LIMITS = { requests: 120, sessions: 50, holdSeconds: 30, exports: 5, functionCalls: 1_000 };
const DEFAULTS = { requests: 36, sessions: 20, holdSeconds: 5, exports: 2 };
const teacherEmail = "james.mitchell@example.com";
const studentEmail = "alice.anderson@example.com";
const refs = {
  userByEmail: makeFunctionReference("functions/auth:getUserByEmail"),
  teacherSections: makeFunctionReference("functions/sections:getByTeacher"),
  studentEnrollments: makeFunctionReference("functions/enrollments:getByStudent"),
  sectionHistory: makeFunctionReference("functions/history:getSectionHistory"),
  exportPage: makeFunctionReference("functions/history:exportSectionHistory"),
  exportFacts: makeFunctionReference("functions/history:exportSectionHistoryFacts"),
};

function options() {
  const parsed = { ...DEFAULTS };
  for (const arg of process.argv.slice(2)) {
    const match = /^--(requests|sessions|hold-seconds|exports)=(\d+)$/.exec(arg);
    if (!match) throw new Error(`Unknown option: ${arg}`);
    const key = match[1] === "hold-seconds" ? "holdSeconds" : match[1];
    parsed[key] = Number(match[2]);
  }
  for (const [key, maximum] of Object.entries(LIMITS)) {
    if (key === "functionCalls") continue;
    if (!Number.isSafeInteger(parsed[key]) || parsed[key] < 0 || parsed[key] > maximum) {
      throw new Error(`${key} must be between 0 and ${maximum}`);
    }
  }
  return parsed;
}

function developmentUrl() {
  const lines = readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/);
  const entries = Object.fromEntries(lines.map((line) => /^([A-Z_]+)=(.*)$/.exec(line)).filter(Boolean)
    .map((match) => [match[1], match[2].trim().replace(/^['"]|['"]$/g, "")]));
  const deployment = entries.CONVEX_DEPLOYMENT?.match(/^dev:([a-z0-9-]+)$/)?.[1];
  const url = entries.CONVEX_URL;
  if (!deployment || url !== `https://${deployment}.convex.cloud`) {
    throw new Error("Refusing to load test: .env.local must name a matching Convex dev deployment and URL");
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
    if (++functionCalls > LIMITS.functionCalls) throw new Error("Function-call safety cap reached");
    return http.query(ref, args);
  }

  // This succeeds only when this deployment has seeded demo users and DEMO_MODE=true.
  const [teacher, student] = await Promise.all([
    query(refs.userByEmail, { email: teacherEmail }),
    query(refs.userByEmail, { email: studentEmail }),
  ]);
  if (!teacher || !student) throw new Error("Seeded demo instructor and student are required");
  const sections = await query(refs.teacherSections, { teacherId: teacher._id, demoUserEmail: teacherEmail });
  const section = sections.find((item) => (item.activeEnrollmentCount ?? 0) > 0);
  if (!section) throw new Error("Demo instructor has no populated course");

  const workloads = [
    ["instructor courses", refs.teacherSections, { teacherId: teacher._id, demoUserEmail: teacherEmail }],
    ["student courses", refs.studentEnrollments, { studentId: student._id, demoUserEmail: studentEmail }],
    ["instructor history", refs.sectionHistory, {
      sectionId: section._id, offset: 0, limit: 30, latest: true,
      studentOffset: 0, studentLimit: 20, demoUserEmail: teacherEmail,
    }],
  ];
  const queryResults = {};
  const each = Math.floor(run.requests / workloads.length);
  let extra = run.requests % workloads.length;
  for (const [label, ref, args] of workloads) {
    const count = each + (extra-- > 0 ? 1 : 0);
    const durations = [];
    const errors = [];
    for (let offset = 0; offset < count; offset += 8) {
      await Promise.all(Array.from({ length: Math.min(8, count - offset) }, async () => {
        const started = performance.now();
        try {
          await query(ref, args);
          durations.push(performance.now() - started);
        } catch (error) {
          errors.push(String(error));
        }
      }));
    }
    queryResults[label] = { ...summary(durations), errors: errors.length, firstError: errors[0] };
  }

  const exportDurations = [];
  const exportSizes = [];
  for (let i = 0; i < run.exports; i++) {
    const started = performance.now();
    let cursor = null;
    let students = 0;
    let days = 0;
    do {
      const page = await query(refs.exportPage, { sectionId: section._id, cursor, demoUserEmail: teacherEmail });
      students += page.students.length;
      days = page.days.length;
      for (const person of page.students) {
        let attendanceCursor = person.attendanceCursor;
        let manualCursor = person.manualCursor;
        while (attendanceCursor !== null || manualCursor !== null) {
          const facts = await query(refs.exportFacts, {
            sectionId: section._id, studentId: person.id,
            attendanceCursor, manualCursor, demoUserEmail: teacherEmail,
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

  const clients = [];
  const sessionDurations = [];
  const sessionErrors = [];
  try {
    const firstValues = [];
    for (let i = 0; i < run.sessions; i++) {
      if (++functionCalls > LIMITS.functionCalls) throw new Error("Function-call safety cap reached");
      const client = new ConvexClient(url, { logger: false });
      clients.push(client);
      const started = performance.now();
      firstValues.push(new Promise((resolve) => {
        let settled = false;
        const timeout = setTimeout(() => {
          if (settled) return;
          settled = true;
          sessionErrors.push("Initial subscription timed out");
          resolve();
        }, 15_000);
        client.onUpdate(refs.studentEnrollments,
          { studentId: student._id, demoUserEmail: studentEmail },
          () => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            sessionDurations.push(performance.now() - started);
            resolve();
          },
          (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            sessionErrors.push(String(error));
            resolve();
          });
      }));
      // Spread connections out so the test measures steady load, not a login stampede.
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await Promise.all(firstValues);
    if (run.sessions > 0) await new Promise((resolve) => setTimeout(resolve, run.holdSeconds * 1_000));
  } finally {
    await Promise.all(clients.map((client) => client.close()));
  }

  const result = {
    developmentDeployment: true,
    sampleCourse: { students: section.activeEnrollmentCount ?? null },
    instructorAndStudentQueries: queryResults,
    fullExportFetch: { ...summary(exportDurations), sizes: exportSizes },
    concurrentSubscriptions: { ...summary(sessionDurations), errors: sessionErrors.length, firstError: sessionErrors[0] },
    estimatedFunctionCalls: functionCalls,
  };
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(queryResults).some((item) => item.errors > 0) || sessionErrors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
