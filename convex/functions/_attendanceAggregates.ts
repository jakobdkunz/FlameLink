import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getEasternDayBounds } from "./_tz";
import { MAX_CLASS_DAY_ROWS, MAX_COURSE_MEMBERSHIP_ROWS, takeRequired } from "./_bounded";

const ATTENDANCE_COUNTER_SHARDS = 32;

async function getAttendanceCounterShards(
  ctx: QueryCtx | MutationCtx,
  classDayId: Id<"classDays">
) {
  const shards = await ctx.db
    .query("attendanceCountShards")
    .withIndex("by_classDay", (q) => q.eq("classDayId", classDayId))
    .take(ATTENDANCE_COUNTER_SHARDS + 1);
  if (shards.length > ATTENDANCE_COUNTER_SHARDS) {
    throw new Error("Attendance counter shard invariant exceeded");
  }
  return shards;
}

function attendanceCounterShard(studentId: Id<"users">) {
  const value = String(studentId);
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % ATTENDANCE_COUNTER_SHARDS;
}

async function countActiveEnrollments(ctx: QueryCtx | MutationCtx, sectionId: Id<"sections">) {
  const enrollments = await takeRequired(ctx.db
    .query("enrollments")
    .withIndex("by_section_removedAt", (q) =>
      q.eq("sectionId", sectionId).eq("removedAt", undefined)
    ), MAX_COURSE_MEMBERSHIP_ROWS, "Active enrollments");
  return enrollments.length;
}

export async function getActiveEnrollmentCount(ctx: QueryCtx | MutationCtx, section: Doc<"sections">) {
  return section.activeEnrollmentCount;
}

export async function refreshActiveEnrollmentCount(ctx: MutationCtx, sectionId: Id<"sections">) {
  const activeEnrollmentCount = await countActiveEnrollments(ctx, sectionId);
  await ctx.db.patch(sectionId, { activeEnrollmentCount });
  return activeEnrollmentCount;
}

export async function adjustActiveEnrollmentCount(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  delta: number
) {
  const section = await ctx.db.get(sectionId);
  if (!section) return 0;
  const activeEnrollmentCount = Math.max(0, section.activeEnrollmentCount + delta);
  await ctx.db.patch(sectionId, { activeEnrollmentCount });
  return activeEnrollmentCount;
}

async function studentHasPresentRecord(
  ctx: QueryCtx | MutationCtx,
  classDayId: Id<"classDays">,
  studentId: Id<"users">
) {
  const record = await ctx.db
    .query("attendanceRecords")
    .withIndex("by_classDay_student", (q) =>
      q.eq("classDayId", classDayId).eq("studentId", studentId)
    )
    .first();
  return record?.status === "PRESENT";
}

async function computeCheckedInCount(ctx: QueryCtx | MutationCtx, classDay: Doc<"classDays">) {
  const enrollments = await takeRequired(ctx.db
    .query("enrollments")
    .withIndex("by_section_removedAt", (q) =>
      q.eq("sectionId", classDay.sectionId).eq("removedAt", undefined)
    ), MAX_COURSE_MEMBERSHIP_ROWS, "Active enrollments");
  const activeStudentIds = new Set(enrollments.map((enrollment) => enrollment.studentId));
  const attendancePresent = await takeRequired(ctx.db
    .query("attendanceRecords")
    .withIndex("by_classDay_status", (q) => q.eq("classDayId", classDay._id).eq("status", "PRESENT")),
    MAX_CLASS_DAY_ROWS, "Present attendance records");
  return attendancePresent.filter((record) => activeStudentIds.has(record.studentId)).length;
}

export async function getCheckedInCountForClassDay(
  ctx: QueryCtx | MutationCtx,
  classDay: Doc<"classDays">
) {
  if (classDay.attendanceCountersInitialized !== true) {
    return await computeCheckedInCount(ctx, classDay);
  }
  const shards = await getAttendanceCounterShards(ctx, classDay._id);
  return shards.reduce((sum, shard) => sum + shard.checkedInCount, 0);
}

export async function rebuildAttendanceCountersForClassDay(
  ctx: MutationCtx,
  classDayId: Id<"classDays">
) {
  const classDay = await ctx.db.get(classDayId);
  if (!classDay) return 0;

  const existingShards = await getAttendanceCounterShards(ctx, classDayId);
  await Promise.all(existingShards.map((shard) => ctx.db.delete(shard._id)));

  const enrollments = await takeRequired(ctx.db
    .query("enrollments")
    .withIndex("by_section_removedAt", (q) =>
      q.eq("sectionId", classDay.sectionId).eq("removedAt", undefined)
    ), MAX_COURSE_MEMBERSHIP_ROWS, "Active enrollments");
  const activeStudentIds = new Set(
    enrollments.map((enrollment) => enrollment.studentId as Id<"users">)
  );
  const attendancePresent = await takeRequired(ctx.db
    .query("attendanceRecords")
    .withIndex("by_classDay_status", (q) => q.eq("classDayId", classDayId).eq("status", "PRESENT")),
    MAX_CLASS_DAY_ROWS, "Present attendance records");

  const counts = new Map<number, number>();
  for (const record of attendancePresent) {
    const studentId = record.studentId as Id<"users">;
    if (!activeStudentIds.has(studentId)) continue;
    const shard = attendanceCounterShard(studentId);
    counts.set(shard, (counts.get(shard) ?? 0) + 1);
  }

  const now = Date.now();
  await Promise.all(
    Array.from(counts.entries()).map(([shard, checkedInCount]) =>
      ctx.db.insert("attendanceCountShards", {
        classDayId,
        shard,
        checkedInCount,
        updatedAt: now,
      })
    )
  );
  await ctx.db.patch(classDayId, { attendanceCountersInitialized: true });
  return attendancePresent.filter((record) => activeStudentIds.has(record.studentId as Id<"users">)).length;
}

export async function ensureAttendanceCountersInitialized(
  ctx: MutationCtx,
  classDayId: Id<"classDays">
) {
  const classDay = await ctx.db.get(classDayId);
  if (!classDay || classDay.attendanceCountersInitialized === true) return;
  await rebuildAttendanceCountersForClassDay(ctx, classDayId);
}

export async function adjustAttendanceCheckedInCounter(
  ctx: MutationCtx,
  classDayId: Id<"classDays">,
  studentId: Id<"users">,
  delta: number
) {
  if (delta === 0) return;
  const classDay = await ctx.db.get(classDayId);
  if (!classDay || classDay.attendanceCountersInitialized !== true) return;

  const shard = attendanceCounterShard(studentId);
  const existing = await ctx.db
    .query("attendanceCountShards")
    .withIndex("by_classDay_shard", (q) => q.eq("classDayId", classDayId).eq("shard", shard))
    .first();
  const checkedInCount = Math.max(0, (existing?.checkedInCount ?? 0) + delta);
  if (existing) {
    if (checkedInCount === 0) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.patch(existing._id, { checkedInCount, updatedAt: Date.now() });
    }
  } else if (checkedInCount > 0) {
    await ctx.db.insert("attendanceCountShards", {
      classDayId,
      shard,
      checkedInCount,
      updatedAt: Date.now(),
    });
  }
}

export async function adjustLiveAttendanceCountersForEnrollmentChange(
  ctx: MutationCtx,
  sectionId: Id<"sections">,
  studentId: Id<"users">,
  delta: 1 | -1
) {
  const { startMs, nextStartMs } = getEasternDayBounds(Date.now());
  const classDay = await ctx.db
    .query("classDays")
    .withIndex("by_section_date", (q) =>
      q.eq("sectionId", sectionId).gte("date", startMs).lt("date", nextStartMs)
    )
    .first();
  if (!classDay || classDay.attendanceCountersInitialized !== true) return;
  if (await studentHasPresentRecord(ctx, classDay._id, studentId)) {
    await adjustAttendanceCheckedInCounter(ctx, classDay._id, studentId, delta);
  }
}
