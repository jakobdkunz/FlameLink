import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  adjustAttendanceCheckedInCounter,
  ensureAttendanceCountersInitialized,
  getActiveEnrollmentCount,
  getCheckedInCountForClassDay,
  rebuildAttendanceCountersForClassDay,
  refreshActiveEnrollmentCount,
} from "./_attendanceAggregates";
import { advanceAttendanceSummaryRevision } from "./_attendanceSummaries";
import { getEasternDayBounds } from "./_tz";
import { MAX_ACTIVE_CODE_ROWS, takeRequired } from "./_bounded";

export const ATTENDANCE_CODE_LENGTH = 4;

const ATTENDANCE_CODE_PATTERN = /^[1-9][0-9]{3}$/;
const ATTENDANCE_CODE_MIN = 10 ** (ATTENDANCE_CODE_LENGTH - 1);
const ATTENDANCE_CODE_SPACE = 9 * 10 ** (ATTENDANCE_CODE_LENGTH - 1);
const CHECK_IN_WINDOW_MS = 30 * 60 * 1000;
const CHECK_IN_MAX_ATTEMPTS = 6;
const CHECK_IN_BLOCK_MS = 30 * 60 * 1000;
const DEFAULT_CODE_EXPIRY_MS = 24 * 60 * 60 * 1000;
const RESET_ATTENDANCE_MAX_ROWS_PER_TABLE = 2_000;
const RESET_ATTENDANCE_MAX_COUNTER_SHARDS = 64;
const GENERIC_CHECK_IN_FAILURE = "The code you entered is invalid, expired, or for a course you are not enrolled in.";

type RateLimitBucket = Doc<"rateLimits">;

type CheckInSuccess = {
  ok: true;
  recordId: Id<"attendanceRecords">;
};

type CheckInFailure = {
  ok: false;
  error: string;
  attemptsLeft?: number;
  blockedUntil?: number;
};

type CheckInResult = CheckInSuccess | CheckInFailure;

type ResolvedCheckInTarget = {
  classDayId: Id<"classDays">;
  sectionId: Id<"sections">;
};

export function attendanceCodeValidationError() {
  return `Enter the ${ATTENDANCE_CODE_LENGTH}-digit code from your instructor.`;
}

export function normalizeAttendanceCode(value: string) {
  return value.trim();
}

export function isValidAttendanceCode(value: string) {
  return ATTENDANCE_CODE_PATTERN.test(value);
}

export function generateAttendanceCode() {
  return (ATTENDANCE_CODE_MIN + Math.floor(Math.random() * ATTENDANCE_CODE_SPACE)).toString();
}

export function attendancePausedMessage(sectionTitle: string) {
  return `Attendance is paused for ${sectionTitle}. Ask your instructor to resume attendance or to manually mark your attendance.`;
}

async function archiveActiveAttendanceCode(ctx: MutationCtx, activeCode: Doc<"activeAttendanceCodes">) {
  await ctx.db.delete(activeCode._id);
}

async function archiveActiveAttendanceCodesForSection(ctx: MutationCtx, sectionId: Id<"sections">, now: number) {
  const activeCodes = await takeRequired(ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId)),
    MAX_ACTIVE_CODE_ROWS, "Active attendance codes");
  for (const activeCode of activeCodes) {
    await archiveActiveAttendanceCode(ctx, activeCode);
  }
}

async function activeCodeIsInUse(ctx: MutationCtx, code: string, now: number) {
  const activeCode = await ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_code_expiresAt", (q) => q.eq("code", code).gte("expiresAt", now))
    .first();
  return activeCode !== null;
}

async function codeIsUnavailable(ctx: MutationCtx, code: string, now: number) {
  return await activeCodeIsInUse(ctx, code, now);
}

async function evictOldestActiveCode(ctx: MutationCtx, now: number) {
  const oldestActive = await ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_createdAt")
    .order("asc")
    .first();
  if (!oldestActive) return null;

  await archiveActiveAttendanceCode(ctx, oldestActive);
  const classDay = await ctx.db.get(oldestActive.classDayId);
  if (classDay?.attendanceCode === oldestActive.code) {
    await ctx.db.patch(oldestActive.classDayId, { attendanceCodeExpiresAt: now });
  }
  return oldestActive.code;
}

async function allocateAttendanceCode(ctx: MutationCtx, now: number) {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const code = generateAttendanceCode();
    if (!(await codeIsUnavailable(ctx, code, now))) return code;
  }

  const startOffset = Math.floor(Math.random() * ATTENDANCE_CODE_SPACE);
  for (let offset = 0; offset < ATTENDANCE_CODE_SPACE; offset += 1) {
    const code = (ATTENDANCE_CODE_MIN + ((startOffset + offset) % ATTENDANCE_CODE_SPACE)).toString();
    if (!(await codeIsUnavailable(ctx, code, now))) return code;
  }

  const evictedActiveCode = await evictOldestActiveCode(ctx, now);
  if (evictedActiveCode) return evictedActiveCode;

  throw new Error("Unable to allocate an attendance code. Please try again.");
}

async function upsertActiveAttendanceCode(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    classDayId: Id<"classDays">;
    code: string;
    expiresAt: number;
    now: number;
  }
) {
  const existing = await ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_section", (q) => q.eq("sectionId", args.sectionId))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      code: args.code,
      classDayId: args.classDayId,
      expiresAt: args.expiresAt,
      pausedAt: undefined,
      updatedAt: args.now,
    });
    return existing._id;
  }
  return await ctx.db.insert("activeAttendanceCodes", {
    code: args.code,
    sectionId: args.sectionId,
    classDayId: args.classDayId,
    expiresAt: args.expiresAt,
    createdAt: args.now,
    updatedAt: args.now,
  });
}

export async function startOrRotateAttendanceForSection(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    date?: number;
    expiresInMs?: number;
  }
) {
  const now = Date.now();
  const { startMs, nextStartMs } = getEasternDayBounds(args.date ?? now);
  const existingClassDay = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q
        .eq("sectionId", args.sectionId)
        .gte("date", startMs)
        .lt("date", nextStartMs)
    )
    .first();

  await archiveActiveAttendanceCodesForSection(ctx, args.sectionId, now);
  await refreshActiveEnrollmentCount(ctx, args.sectionId);

  const attendanceCode = await allocateAttendanceCode(ctx, now);
  const requestedExpiry = now + (args.expiresInMs ?? DEFAULT_CODE_EXPIRY_MS);
  const attendanceCodeExpiresAt = args.date === undefined
    ? Math.min(requestedExpiry, nextStartMs)
    : requestedExpiry;

  if (existingClassDay) {
    if (existingClassDay.hasActivity !== true) {
      await advanceAttendanceSummaryRevision(ctx, args.sectionId);
    }
    await ctx.db.patch(existingClassDay._id, {
      attendanceCode,
      attendanceCodeExpiresAt,
      hasActivity: true,
    });
    await rebuildAttendanceCountersForClassDay(ctx, existingClassDay._id);
    const classDay = (await ctx.db.get(existingClassDay._id)) ?? {
      ...existingClassDay,
      attendanceCode,
      attendanceCodeExpiresAt,
      attendanceCountersInitialized: true,
    };
    await upsertActiveAttendanceCode(ctx, {
      sectionId: args.sectionId,
      classDayId: existingClassDay._id,
      code: attendanceCode,
      expiresAt: attendanceCodeExpiresAt,
      now,
    });
    return classDay;
  }

  await advanceAttendanceSummaryRevision(ctx, args.sectionId);
  const classDayId = await ctx.db.insert("classDays", {
    sectionId: args.sectionId,
    date: startMs,
    attendanceCode,
    attendanceCodeExpiresAt,
    hasActivity: true,
    attendanceCountersInitialized: true,
  });
  const classDay = await ctx.db.get(classDayId);
  if (!classDay) throw new Error("Unable to create class day");
  await upsertActiveAttendanceCode(ctx, {
    sectionId: args.sectionId,
    classDayId,
    code: attendanceCode,
    expiresAt: attendanceCodeExpiresAt,
    now,
  });
  return classDay;
}

export async function createOrRotateClassDayWithCode(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    date: number;
    attendanceCode: string;
    attendanceCodeExpiresAt?: number;
  }
) {
  const code = normalizeAttendanceCode(args.attendanceCode);
  if (!isValidAttendanceCode(code)) {
    throw new Error(attendanceCodeValidationError());
  }

  const { startMs, nextStartMs } = getEasternDayBounds(args.date);
  const existing = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q
        .eq("sectionId", args.sectionId)
        .gte("date", startMs)
        .lt("date", nextStartMs)
    )
      .first();

  const now = Date.now();
  const nextHasActivity = Boolean(args.attendanceCodeExpiresAt && args.attendanceCodeExpiresAt > now);
  await archiveActiveAttendanceCodesForSection(ctx, args.sectionId, now);
  await refreshActiveEnrollmentCount(ctx, args.sectionId);

  if (existing) {
    if (existing.hasActivity !== true && nextHasActivity) {
      await advanceAttendanceSummaryRevision(ctx, args.sectionId);
    }
    await ctx.db.patch(existing._id, {
      attendanceCode: code,
      attendanceCodeExpiresAt: args.attendanceCodeExpiresAt,
      hasActivity: nextHasActivity || existing.hasActivity,
    });
    await rebuildAttendanceCountersForClassDay(ctx, existing._id);
    if (args.attendanceCodeExpiresAt && args.attendanceCodeExpiresAt > now) {
      await upsertActiveAttendanceCode(ctx, {
        sectionId: args.sectionId,
        classDayId: existing._id,
        code,
        expiresAt: args.attendanceCodeExpiresAt,
        now,
      });
    }
    return existing._id;
  }

  if (nextHasActivity) {
    await advanceAttendanceSummaryRevision(ctx, args.sectionId);
  }
  const classDayId = await ctx.db.insert("classDays", {
    sectionId: args.sectionId,
    date: startMs,
    attendanceCode: code,
    attendanceCodeExpiresAt: args.attendanceCodeExpiresAt,
    hasActivity: nextHasActivity,
    attendanceCountersInitialized: true,
  });
  if (args.attendanceCodeExpiresAt && args.attendanceCodeExpiresAt > now) {
    await upsertActiveAttendanceCode(ctx, {
      sectionId: args.sectionId,
      classDayId,
      code,
      expiresAt: args.attendanceCodeExpiresAt,
      now,
    });
  }
  return classDayId;
}

export async function getLiveAttendanceCodeLookup(ctx: QueryCtx | MutationCtx, classDay: Doc<"classDays">, now = Date.now()) {
  if (!classDay.attendanceCodeExpiresAt || classDay.attendanceCodeExpiresAt < now) return null;
  const activeCode = await ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_section_code", (q) =>
      q.eq("sectionId", classDay.sectionId).eq("code", classDay.attendanceCode)
    )
    .first();
  if (!activeCode) return null;
  if (activeCode.classDayId !== classDay._id) return null;
  if (activeCode.expiresAt !== classDay.attendanceCodeExpiresAt) return null;
  if (activeCode.expiresAt < now) return null;
  return activeCode;
}

export async function getAttendanceStatusForSection(
  ctx: QueryCtx | MutationCtx,
  sectionId: Id<"sections">,
  date = Date.now(),
) {
  const { startMs, nextStartMs } = getEasternDayBounds(date);
  const [section, classDay] = await Promise.all([
    ctx.db.get(sectionId),
    ctx.db.query("classDays")
      .withIndex("by_section_date", (q) => q.eq("sectionId", sectionId).gte("date", startMs).lt("date", nextStartMs))
      .first(),
  ]);
  if (!section) throw new Error("Section not found");
  const totalStudents = await getActiveEnrollmentCount(ctx, section);
  if (!classDay) {
    return {
      hasActiveAttendance: false,
      totalStudents,
      checkedIn: 0,
      progress: 0,
      attendanceCode: null,
      expiresAt: null,
      codeIsActive: false,
      codeExpired: false,
      codePaused: false,
    };
  }
  const [checkedIn, liveCode] = await Promise.all([
    getCheckedInCountForClassDay(ctx, classDay),
    getLiveAttendanceCodeLookup(ctx, classDay),
  ]);
  const codeIsActive = Boolean(liveCode);
  return {
    hasActiveAttendance: true,
    totalStudents,
    checkedIn,
    progress: totalStudents > 0 ? Math.round((checkedIn / totalStudents) * 100) : 0,
    attendanceCode: classDay.attendanceCode,
    expiresAt: classDay.attendanceCodeExpiresAt ?? null,
    codeIsActive,
    codeExpired: Boolean(classDay.attendanceCode) && !codeIsActive,
    codePaused: Boolean(liveCode?.pausedAt),
  };
}

export async function setAttendancePausedForSection(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    paused: boolean;
    date?: number;
  }
) {
  const now = Date.now();
  const { startMs, nextStartMs } = getEasternDayBounds(args.date ?? now);
  const classDay = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q.eq("sectionId", args.sectionId).gte("date", startMs).lt("date", nextStartMs)
    )
    .first();
  if (!classDay) throw new Error("Start attendance before pausing it.");

  const activeCode = await getLiveAttendanceCodeLookup(ctx, classDay, now);
  if (!activeCode) throw new Error("This attendance code has expired. Create a new code to continue.");

  await ctx.db.patch(activeCode._id, {
    pausedAt: args.paused ? activeCode.pausedAt ?? now : undefined,
    updatedAt: now,
  });

  return {
    paused: args.paused,
    attendanceCode: activeCode.code,
    expiresAt: activeCode.expiresAt,
  };
}

export async function resetAttendanceForSection(
  ctx: MutationCtx,
  sectionId: Id<"sections">
) {
  const { startMs, nextStartMs } = getEasternDayBounds(Date.now());
  const classDay = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q.eq("sectionId", sectionId).gte("date", startMs).lt("date", nextStartMs)
    )
    .first();

  if (!classDay) {
    return {
      classDayId: null,
      attendanceRecordsDeleted: 0,
      manualChangesDeleted: 0,
    };
  }

  const [attendanceRecords, manualChanges, counterShards] = await Promise.all([
    ctx.db
      .query("attendanceRecords")
      .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
      .take(RESET_ATTENDANCE_MAX_ROWS_PER_TABLE + 1),
    ctx.db
      .query("manualStatusChanges")
      .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
      .take(RESET_ATTENDANCE_MAX_ROWS_PER_TABLE + 1),
    ctx.db
      .query("attendanceCountShards")
      .withIndex("by_classDay", (q) => q.eq("classDayId", classDay._id))
      .take(RESET_ATTENDANCE_MAX_COUNTER_SHARDS + 1),
  ]);

  if (
    attendanceRecords.length > RESET_ATTENDANCE_MAX_ROWS_PER_TABLE ||
    manualChanges.length > RESET_ATTENDANCE_MAX_ROWS_PER_TABLE ||
    counterShards.length > RESET_ATTENDANCE_MAX_COUNTER_SHARDS
  ) {
    throw new Error("Attendance could not be reset safely. Contact FlameLink support.");
  }

  await Promise.all([
    ...attendanceRecords.map((record) => ctx.db.delete(record._id)),
    ...manualChanges.map((change) => ctx.db.delete(change._id)),
    ...counterShards.map((shard) => ctx.db.delete(shard._id)),
  ]);

  if (attendanceRecords.length > 0 || manualChanges.length > 0) {
    await advanceAttendanceSummaryRevision(ctx, sectionId);
  }

  return {
    classDayId: classDay._id,
    attendanceRecordsDeleted: attendanceRecords.length,
    manualChangesDeleted: manualChanges.length,
  };
}

async function getCheckInBucket(ctx: MutationCtx, userId: Id<"users">, key: string, now: number) {
  const buckets = await ctx.db
    .query("rateLimits")
    .withIndex("by_user_key", (q) => q.eq("userId", userId).eq("key", key))
    .order("desc")
    .take(1);

  const blocked = buckets.find((bucket) => bucket.blockedUntil && bucket.blockedUntil > now);
  if (blocked) {
    return {
      blocked,
      bucket: null,
    };
  }

  const currentBucket = buckets.find((bucket) => now - bucket.windowStart < CHECK_IN_WINDOW_MS);
  if (currentBucket) {
    return {
      blocked: null,
      bucket: currentBucket,
    };
  }

  return {
    blocked: null,
    bucket: null,
  };
}

async function recordCheckInFailure(
  ctx: MutationCtx,
  args: {
    bucket: RateLimitBucket | null;
    userId: Id<"users">;
    key: string;
    now: number;
    error: string;
  }
): Promise<CheckInFailure> {
  const nextCount = (args.bucket?.count ?? 0) + 1;
  const blockedUntil = nextCount > CHECK_IN_MAX_ATTEMPTS ? args.now + CHECK_IN_BLOCK_MS : undefined;
  if (args.bucket) {
    await ctx.db.patch(args.bucket._id, { count: nextCount, blockedUntil });
  } else {
    await ctx.db.insert("rateLimits", {
      userId: args.userId,
      key: args.key,
      windowStart: args.now,
      count: nextCount,
      blockedUntil,
    });
  }
  const attemptsLeft = Math.max(0, CHECK_IN_MAX_ATTEMPTS - nextCount);
  return {
    ok: false,
    error:
      blockedUntil === undefined
        ? `${args.error} (${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} remaining)`
        : "Too many attempts. Please wait 30 minutes and try again.",
    attemptsLeft,
    blockedUntil,
  };
}

async function resolveClassDayForCheckIn(
  ctx: MutationCtx,
  args: {
    studentId: Id<"users">;
    code: string;
    sectionId?: Id<"sections">;
    now: number;
  }
): Promise<
  | { ok: true; target: ResolvedCheckInTarget }
  | { ok: false; error: string; countAttempt: boolean }
> {
  const activeCode = args.sectionId
    ? await ctx.db
        .query("activeAttendanceCodes")
        .withIndex("by_section_code", (q) =>
          q.eq("sectionId", args.sectionId!).eq("code", args.code)
        )
        .first()
    : await ctx.db
        .query("activeAttendanceCodes")
        .withIndex("by_code", (q) => q.eq("code", args.code))
        .first();
  if (!activeCode || activeCode.expiresAt < args.now) {
    return { ok: false as const, error: GENERIC_CHECK_IN_FAILURE, countAttempt: true };
  }

  const enrollment = await ctx.db
    .query("enrollments")
    .withIndex("by_section_student", (q) =>
      q.eq("sectionId", activeCode.sectionId).eq("studentId", args.studentId)
    )
    .first();
  if (!enrollment || enrollment.removedAt !== undefined) {
    return { ok: false as const, error: GENERIC_CHECK_IN_FAILURE, countAttempt: true };
  }
  if (activeCode.pausedAt !== undefined) {
    const section = await ctx.db.get(activeCode.sectionId);
    return {
      ok: false as const,
      error: attendancePausedMessage(section?.title ?? "this class"),
      countAttempt: false,
    };
  }

  return {
    ok: true as const,
    target: {
      classDayId: activeCode.classDayId,
      sectionId: activeCode.sectionId,
    },
  };
}

export async function pruneExpiredAttendanceCodes(ctx: MutationCtx, now = Date.now()) {
  const expiredActiveCodes = await ctx.db
    .query("activeAttendanceCodes")
    .withIndex("by_expiresAt", (q) => q.lt("expiresAt", now))
    .take(100);
  for (const activeCode of expiredActiveCodes) {
    await archiveActiveAttendanceCode(ctx, activeCode);
  }

  return {
    archivedActive: expiredActiveCodes.length,
  };
}

export async function checkInStudentWithAttendanceCode(
  ctx: MutationCtx,
  args: {
    studentId: Id<"users">;
    attendanceCode: string;
    rateLimitKey: string;
    sectionId?: Id<"sections">;
  }
): Promise<CheckInResult> {
  const code = normalizeAttendanceCode(args.attendanceCode);
  if (!isValidAttendanceCode(code)) {
    return {
      ok: false,
      error: attendanceCodeValidationError(),
      attemptsLeft: undefined,
      blockedUntil: undefined,
    };
  }

  const now = Date.now();
  const resolved = await resolveClassDayForCheckIn(ctx, {
    studentId: args.studentId,
    code,
    sectionId: args.sectionId,
    now,
  });
  if (resolved.ok === false && !resolved.countAttempt) {
    return { ok: false, error: resolved.error };
  }

  const { blocked, bucket } = await getCheckInBucket(ctx, args.studentId, args.rateLimitKey, now);
  if (blocked) {
    return {
      ok: false,
      error: "Too many attempts. Please wait 30 minutes and try again.",
      attemptsLeft: 0,
      blockedUntil: blocked.blockedUntil,
    };
  }

  if (resolved.ok === false) {
    return await recordCheckInFailure(ctx, {
      bucket,
      userId: args.studentId,
      key: args.rateLimitKey,
      now,
      error: resolved.error,
    });
  }

  const existingRecord = await ctx.db
    .query("attendanceRecords")
    .withIndex("by_classDay_student", (q) =>
      q.eq("classDayId", resolved.target.classDayId).eq("studentId", args.studentId)
    )
    .first();

  if (existingRecord?.status === "PRESENT") {
    return {
      ok: false,
      error: "You already checked in for this class.",
      attemptsLeft: Math.max(0, CHECK_IN_MAX_ATTEMPTS - (bucket?.count ?? 0)),
    };
  }

  if (existingRecord) {
    await ensureAttendanceCountersInitialized(ctx, resolved.target.classDayId);
    await ctx.db.patch(existingRecord._id, {
      sectionId: resolved.target.sectionId,
      status: "PRESENT",
    });
    await adjustAttendanceCheckedInCounter(ctx, resolved.target.classDayId, args.studentId, 1);
    if (bucket && (bucket.count > 0 || bucket.blockedUntil !== undefined)) {
      await ctx.db.patch(bucket._id, { count: 0, windowStart: now, blockedUntil: undefined });
    }
    return { ok: true, recordId: existingRecord._id };
  }

  await ensureAttendanceCountersInitialized(ctx, resolved.target.classDayId);
  const recordId = await ctx.db.insert("attendanceRecords", {
    sectionId: resolved.target.sectionId,
    classDayId: resolved.target.classDayId,
    studentId: args.studentId,
    status: "PRESENT",
  });
  await adjustAttendanceCheckedInCounter(ctx, resolved.target.classDayId, args.studentId, 1);
  if (bucket && (bucket.count > 0 || bucket.blockedUntil !== undefined)) {
    await ctx.db.patch(bucket._id, { count: 0, windowStart: now, blockedUntil: undefined });
  }
  return { ok: true, recordId };
}
