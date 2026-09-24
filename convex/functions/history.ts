import * as rv from "./_returnValidators";
import { v } from "convex/values";
import { query, mutation } from "../_generated/server";
import type { Id, Doc } from "../_generated/dataModel";
import { requireStudent, requireTeacher, requireTeacherOwnsSection } from "./_auth";
import { getEasternDayBounds } from "./_tz";
import {
  computeAbsenceTotalsForStudents,
  getActiveClassDaysForSection,
  getAttendanceSummaryRows,
  resolveAttendanceCell,
  warmAttendanceSummaryRows,
} from "./_attendanceSummaries";
import { getHistoryRosterIndex, getHistoryRosterPage } from "./_historyRoster";

export const getSectionHistory = query({
  returns: rv.sectionHistory,
  args: {
    sectionId: v.id("sections"),
    offset: v.number(),
    limit: v.number(),
    latest: v.optional(v.boolean()),
    studentOffset: v.optional(v.number()),
    studentLimit: v.optional(v.number()),
    studentSearch: v.optional(v.string()),
    studentIds: v.optional(v.array(v.id("users"))),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Restrict to owner teacher
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    const now = Date.now();
    // Include explicit active days and legacy days with recorded attendance/manual changes.
    const rawDays = await getActiveClassDaysForSection(ctx, args.sectionId as Id<"sections">);
    // Ensure ascending order by date for display
    const allClassDays = rawDays.sort((a, b) => (a.date as number) - (b.date as number));

    // Apply pagination against active class days
    const totalDays = allClassDays.length;
    const limit = Math.max(1, Math.min(60, Math.floor(args.limit)));
    const offset = args.latest
      ? Math.max(0, totalDays - limit)
      : Math.max(0, Math.min(Math.floor(args.offset), Math.max(0, totalDays - limit)));
    const pageForDisplay = allClassDays.slice(offset, offset + limit);
    
    const rosterPage = await getHistoryRosterPage(ctx, {
      sectionId: args.sectionId as Id<"sections">,
      studentOffset: args.studentOffset,
      studentLimit: args.studentLimit,
      studentSearch: args.studentSearch,
      studentIds: args.studentIds,
    });
    const students = rosterPage.students;
    const enrollmentByStudent = rosterPage.enrollmentByStudent;
    const visibleCells = pageForDisplay.flatMap((classDay) =>
      students.map((student) => ({ classDayId: classDay._id, studentId: student._id }))
    );

    // Read only the visible student/day cells instead of every record for each visible day.
    const [attendanceRecords, manualChanges] = visibleCells.length > 0
      ? await Promise.all([
          Promise.all(
            visibleCells.map(({ classDayId, studentId }) =>
              ctx.db
                .query("attendanceRecords")
                .withIndex("by_classDay_student", (q) =>
                  q.eq("classDayId", classDayId).eq("studentId", studentId)
                )
                .first()
            )
          ).then((records) => records.filter((record): record is Doc<"attendanceRecords"> => Boolean(record))),
          Promise.all(
            visibleCells.map(({ classDayId, studentId }) =>
              ctx.db
                .query("manualStatusChanges")
                .withIndex("by_classDay_student", (q) =>
                  q.eq("classDayId", classDayId).eq("studentId", studentId)
                )
                .first()
            )
          ).then((changes) => changes.filter((change): change is Doc<"manualStatusChanges"> => Boolean(change))),
        ])
      : [[], []];
    // Resolve instructor names for manual changes
    const teacherIds = Array.from(
      new Set(
        manualChanges
          .map((mc) => mc.teacherId as Id<'users'>)
          .filter((id): id is Id<'users'> => Boolean(id))
      )
    );
    const teacherDocs = await Promise.all(teacherIds.map((id) => ctx.db.get(id)));
    const teacherNameById = new Map<Id<'users'>, string>(
      teacherDocs
        .filter((t): t is Doc<'users'> => Boolean(t))
        .map((t) => [t._id as Id<'users'>, `${t.firstName} ${t.lastName}`])
    );
    
    // Create lookup maps
    const attendanceMap = new Map<string, Doc<"attendanceRecords">>();
    attendanceRecords.forEach(ar => {
      attendanceMap.set(`${ar.classDayId}-${ar.studentId}`, ar);
    });
    
    const manualChangeMap = new Map<string, Doc<"manualStatusChanges">>();
    manualChanges.forEach(mc => {
      manualChangeMap.set(`${mc.classDayId}-${mc.studentId}`, mc);
    });
    
    // Build student records and track absence totals per student
    const studentRecords = students.map(student => {
      const records = pageForDisplay.map(classDay => {
        const attendanceRecord = attendanceMap.get(`${classDay._id}-${student._id}`);
        const manualChange = manualChangeMap.get(`${classDay._id}-${student._id}`);
        
        const resolved = resolveAttendanceCell({
          classDay,
          enrollment: enrollmentByStudent.get(student._id) ?? null,
          attendance: attendanceRecord ?? null,
          manual: manualChange ?? null,
          now,
        });
        
        return {
          classDayId: classDay._id,
          studentId: student._id,
          status: resolved.status,
          isManual: resolved.isManual,
          originalStatus: resolved.originalStatus,
          manualChange: resolved.isManual ? {
            status: manualChange!.status,
            teacherName: teacherNameById.get(manualChange!.teacherId) || "Instructor",
            createdAt: manualChange!.createdAt,
          } : undefined,
        };
      });
      
      return {
        studentId: student._id,
        records,
      };
    });
    return {
      students: students.map(s => ({
        id: s._id,
        firstName: s.firstName,
        lastName: s.lastName,
        email: s.email,
      })),
      days: pageForDisplay.map(cd => ({
        id: cd._id,
        // Keep ISO string of ET date (YYYY-MM-DD)
        date: new Date(getEasternDayBounds(cd.date as number).startMs).toISOString().split('T')[0],
        attendanceCode: cd.attendanceCode,
      })),
      records: studentRecords,
      totalDays,
      totalStudents: rosterPage.totalStudents,
      offset,
      limit,
      studentOffset: rosterPage.studentOffset,
      studentLimit: rosterPage.studentLimit,
      studentSearch: rosterPage.studentSearch,
    };
  },
});

export const getSectionHistoryRosterIndex = query({
  returns: rv.historyRosterIndex,
  args: {
    sectionId: v.id("sections"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    return await getHistoryRosterIndex(ctx, args.sectionId as Id<"sections">);
  },
});

export const getSectionAttendanceSummaries = query({
  returns: rv.attendanceSummaries,
  args: {
    sectionId: v.id("sections"),
    studentIds: v.array(v.id("users")),
    currentDayStart: v.number(),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    const rows = await getAttendanceSummaryRows(
      ctx,
      args.sectionId as Id<"sections">,
      args.studentIds as Id<"users">[],
      args.currentDayStart,
    );
    return {
      summaries: rows.map((row) => ({
        studentId: row.studentId,
        totalAbsences: row.totalAbsences,
        computedAt: row.computedAt,
      })),
    };
  },
});

export const warmSectionAttendanceSummaries = mutation({
  returns: rv.attendanceSummaries,
  args: {
    sectionId: v.id("sections"),
    studentIds: v.array(v.id("users")),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id, true);
    return {
      summaries: await warmAttendanceSummaryRows(
        ctx,
        args.sectionId as Id<"sections">,
        args.studentIds as Id<"users">[]
      ),
    };
  },
});

export const getStudentHistory = query({
  returns: rv.studentHistory,
  args: {
    studentId: v.id("users"),
    offset: v.number(),
    limit: v.number(),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Only allow the student to access their own consolidated history.
    // Teachers should use section-scoped history above.
    const currentStudent = await requireStudent(ctx, args.demoUserEmail);
    if (currentStudent._id !== args.studentId) throw new Error("Forbidden");
    const now = Date.now();
    // Get all sections the student is enrolled in
    const enrollments = await ctx.db
      .query("enrollments")
      .withIndex("by_student_removedAt", (q) =>
        q.eq("studentId", args.studentId).eq("removedAt", undefined)
      )
      .collect();

    const sections = (await Promise.all(enrollments.map(e => ctx.db.get(e.sectionId))))
      .filter((s): s is Doc<"sections"> => s !== null && s.archivedAt === undefined);
    const sectionIds = sections.map(s => s._id);

    // Get all class days across these sections
    const rawDays = sectionIds.length > 0
      ? (await Promise.all(
          sectionIds.map((id) => getActiveClassDaysForSection(ctx, id as Id<"sections">))
        )).flat()
      : [];

    // Build mapping from local-day key -> per-section classDay
    const dateKeyToSectionDay = new Map<number, Map<Id<'sections'>, Doc<'classDays'>>>();
    for (const cd of rawDays) {
      const { startMs } = getEasternDayBounds(cd.date as number);
      const key = startMs;
      let map = dateKeyToSectionDay.get(key);
      if (!map) {
        map = new Map();
        dateKeyToSectionDay.set(key, map);
      }
      if (!map.has(cd.sectionId as Id<'sections'>)) {
        map.set(cd.sectionId as Id<'sections'>, cd as Doc<'classDays'>);
      }
    }

    // Unique date keys, newest first, using only active days
    const allDateKeys = Array.from(dateKeyToSectionDay.keys()).sort((a, b) => b - a);

    // Apply pagination on active date keys
    const totalDays = allDateKeys.length;
    const pageDateKeys = allDateKeys.slice(args.offset, args.offset + args.limit);
    // Reuse the loaded day index; older dates in other courses do not imply
    // that an individual course has more history.
    const sectionsWithMoreDays = new Set<Id<'sections'>>();
    for (const key of allDateKeys.slice(args.offset + args.limit)) {
      for (const sectionId of dateKeyToSectionDay.get(key)!.keys()) {
        sectionsWithMoreDays.add(sectionId);
      }
    }

    // Collect classDayIds for selected page (across sections) to fetch records/overrides for this student
    const pageClassDayIds: Id<'classDays'>[] = [] as unknown as Id<'classDays'>[];
    for (const key of pageDateKeys) {
      const sectionMap = dateKeyToSectionDay.get(key)!;
      for (const [, cd] of sectionMap) pageClassDayIds.push(cd._id as Id<'classDays'>);
    }

    // Get attendance records for this student on the selected class days
    const attendanceRecords = pageClassDayIds.length > 0
      ? (await Promise.all(
          pageClassDayIds.map((classDayId) =>
            ctx.db
              .query("attendanceRecords")
              .withIndex("by_classDay_student", (q) =>
                q.eq("classDayId", classDayId).eq("studentId", args.studentId),
              )
              .first(),
          ),
        )).filter((record): record is Doc<"attendanceRecords"> => Boolean(record))
      : [];

    // Get manual status changes for this student on the selected class days
    const manualChanges = pageClassDayIds.length > 0
      ? (await Promise.all(
          pageClassDayIds.map((classDayId) =>
            ctx.db
              .query("manualStatusChanges")
              .withIndex("by_classDay_student", (q) =>
                q.eq("classDayId", classDayId).eq("studentId", args.studentId),
              )
              .first(),
          ),
        )).filter((change): change is Doc<"manualStatusChanges"> => Boolean(change))
      : [];

    // Resolve instructor names for manual changes
    const teacherIds = Array.from(new Set(manualChanges.map((mc) => mc.teacherId as Id<'users'>)));
    const teacherDocs = await Promise.all(teacherIds.map((id) => ctx.db.get(id)));
    const teacherNameById = new Map<Id<'users'>, string>(
      teacherDocs
        .filter((t): t is Doc<'users'> => Boolean(t))
        .map((t) => [t._id as Id<'users'>, `${t.firstName} ${t.lastName}`])
    );

    // Create lookup maps keyed by classDayId
    const attendanceByClassDay = new Map<Id<'classDays'>, Doc<'attendanceRecords'>>();
    for (const ar of attendanceRecords) attendanceByClassDay.set(ar.classDayId as Id<'classDays'>, ar as Doc<'attendanceRecords'>);

    const manualByClassDay = new Map<Id<'classDays'>, Doc<'manualStatusChanges'>>();
    for (const mc of manualChanges) manualByClassDay.set(mc.classDayId as Id<'classDays'>, mc as Doc<'manualStatusChanges'>);

    // Track enrollment windows per section
    const enrollmentBySection = new Map(enrollments.map((e) => [e.sectionId, e]));

    // Build records by section for the paginated dates
    const records = sections
      .map((section) => {
        if (!section) return null;

        const byDate: Record<string, {
          status: string;
          originalStatus: string;
          isManual: boolean;
          manualChange: { status: string; teacherName: string; createdAt: number } | null;
        }> = {};

        for (const key of pageDateKeys) {
          const isoDate = new Date(key).toISOString().split('T')[0];
          const sectionMap = dateKeyToSectionDay.get(key)!;
          const classDay = sectionMap.get(section._id as Id<'sections'>);
          if (!classDay) continue; // no class for this section on that date → leave as BLANK by omission

          const attendanceRecord = attendanceByClassDay.get(classDay._id as Id<'classDays'>);
          const manualChange = manualByClassDay.get(classDay._id as Id<'classDays'>);

          const resolved = resolveAttendanceCell({
            classDay,
            enrollment: enrollmentBySection.get(section._id) ?? null,
            attendance: attendanceRecord ?? null,
            manual: manualChange ?? null,
            now,
          });

          byDate[isoDate] = {
            status: resolved.status,
            originalStatus: resolved.originalStatus,
            isManual: resolved.isManual,
            manualChange: resolved.isManual
              ? {
                  status: manualChange!.status,
                  teacherName: teacherNameById.get(manualChange!.teacherId) || "Instructor",
                  createdAt: manualChange!.createdAt,
                }
              : null,
          };
        }

        return { sectionId: section._id, byDate, hasMore: sectionsWithMoreDays.has(section._id) };
      })
      .filter(Boolean);

    const totalAbsenceEntries = await Promise.all(
      sectionIds.map(async (sectionId) => {
        const totals = await computeAbsenceTotalsForStudents(
          ctx,
          sectionId as Id<"sections">,
          [args.studentId],
          now,
        );
        return [sectionId, totals.get(String(args.studentId)) ?? 0] as const;
      }),
    );
    const totalAbsencesBySection = new Map(totalAbsenceEntries);

    return {
      sections: sections.filter(Boolean).map((s) => ({ id: s!._id, title: s!.title })),
      days: pageDateKeys.map((key) => ({ date: new Date(key).toISOString().split('T')[0] })),
      records,
      totals: Array.from(totalAbsencesBySection.entries()).map(([sectionId, total]) => ({ sectionId, total })),
      totalDays,
      offset: args.offset,
      limit: args.limit,
    };
  },
});

// Export all days and student statuses for a section as a flat matrix
export const exportSectionHistory = query({
  returns: rv.historyExport,
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<'sections'>, teacher._id);
    const now = Date.now();

    // Get all active class days for this section, ordered by date asc
    const classDays = (await getActiveClassDaysForSection(ctx, args.sectionId as Id<"sections">))
      .sort((a, b) => (a.date as number) - (b.date as number));
    const classDayIds = classDays.map(cd => cd._id as Id<'classDays'>);

    // Get enrollments and students
    const enrollments = await ctx.db
      .query("enrollments")
      .withIndex("by_section", (q) => q.eq("sectionId", args.sectionId))
      .collect();
    const studentIds = enrollments.map(e => e.studentId as Id<'users'>);
    const enrollmentByStudent = new Map(enrollments.map(e => [e.studentId as Id<'users'>, e]));
    const studentDocs = await Promise.all(studentIds.map(id => ctx.db.get(id)));
    const students = studentDocs
      .filter((s): s is Doc<'users'> => Boolean(s))
      .map(s => ({ id: s._id as Id<'users'>, firstName: s.firstName, lastName: s.lastName, email: s.email }));

    // Attendance and manual changes
    const attendanceRecords = classDayIds.length > 0
      ? (await Promise.all(
          classDayIds.map((id) =>
            ctx.db
              .query("attendanceRecords")
              .withIndex("by_classDay", (q) => q.eq("classDayId", id))
              .collect()
          )
        )).flat()
      : [];
    const manualChanges = classDayIds.length > 0
      ? (await Promise.all(
          classDayIds.map((id) =>
            ctx.db
              .query("manualStatusChanges")
              .withIndex("by_classDay", (q) => q.eq("classDayId", id))
              .collect()
          )
        )).flat()
      : [];

    const attendanceMap = new Map<string, Doc<'attendanceRecords'>>();
    for (const ar of attendanceRecords) attendanceMap.set(`${ar.classDayId}-${ar.studentId}`, ar as Doc<'attendanceRecords'>);
    const manualMap = new Map<string, Doc<'manualStatusChanges'>>();
    for (const mc of manualChanges) manualMap.set(`${mc.classDayId}-${mc.studentId}`, mc as Doc<'manualStatusChanges'>);

    // Build day headers (ISO YYYY-MM-DD in ET)
    const days = classDays.map(cd => new Date(getEasternDayBounds(cd.date as number).startMs).toISOString().split('T')[0]);

    // Build rows per student with final status per day
    const rows = students.map((s) => {
      const statuses = classDays.map((classDay): "PRESENT" | "ABSENT" | "EXCUSED" | "NOT_JOINED" | "BLANK" => {
        const k = `${classDay._id}-${s.id}`;
        const ar = attendanceMap.get(k);
        const mc = manualMap.get(k);
        return resolveAttendanceCell({
          classDay,
          enrollment: enrollmentByStudent.get(s.id as Id<"users">) ?? null,
          attendance: ar ?? null,
          manual: mc ?? null,
          now,
        }).status;
      });
      return { firstName: s.firstName, lastName: s.lastName, email: s.email, statuses };
    });

    return { days, rows };
  },
});
