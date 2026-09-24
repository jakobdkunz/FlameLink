import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { MAX_COURSE_MEMBERSHIP_ROWS, takeRequired } from "./_bounded";

export type HistoryRosterPage = {
  enrollments: Doc<"enrollments">[];
  students: Doc<"users">[];
  enrollmentByStudent: Map<Id<"users">, Doc<"enrollments">>;
  totalStudents: number;
  studentOffset: number;
  studentLimit: number;
  studentSearch: string;
};

export type HistoryRosterIndex = {
  students: Array<{
    id: Id<"users">;
    firstName: string;
    lastName: string;
    email: string;
  }>;
  totalStudents: number;
};

function normalizeStudentSearch(value: string | undefined) {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function studentSearchText(student: Doc<"users">) {
  return `${student.firstName} ${student.lastName} ${student.lastName} ${student.firstName} ${student.email}`.toLowerCase();
}

function sortStudentsByName(a: Doc<"users">, b: Doc<"users">) {
  return (
    a.lastName.localeCompare(b.lastName) ||
    a.firstName.localeCompare(b.firstName) ||
    a.email.localeCompare(b.email)
  );
}

export async function getHistoryRosterPage(
  ctx: QueryCtx,
  args: {
    sectionId: Id<"sections">;
    studentOffset?: number;
    studentLimit?: number;
    studentSearch?: string;
    maxStudentLimit?: number;
    studentIds?: Id<"users">[];
  }
): Promise<HistoryRosterPage> {
  const studentOffset = Math.max(0, Math.floor(args.studentOffset ?? 0));
  const maxStudentLimit = Math.max(1, Math.floor(args.maxStudentLimit ?? 1000));
  const studentLimit = Math.max(1, Math.min(Math.floor(args.studentLimit ?? 25), maxStudentLimit));
  const studentSearch = normalizeStudentSearch(args.studentSearch);
  const enrollments = await takeRequired(ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", args.sectionId)),
    MAX_COURSE_MEMBERSHIP_ROWS, "History roster");

  const enrollmentByStudent = new Map(enrollments.map((enrollment) => [enrollment.studentId, enrollment]));

  if (args.studentIds !== undefined) {
    const enrolledIds = args.studentIds.filter((studentId) => enrollmentByStudent.has(studentId));
    const students = (await Promise.all(enrolledIds.map((studentId) => ctx.db.get(studentId))))
      .filter((student): student is Doc<"users"> => Boolean(student));
    return {
      enrollments,
      students,
      enrollmentByStudent,
      totalStudents: students.length,
      studentOffset: 0,
      studentLimit: students.length || 1,
      studentSearch,
    };
  }

  if (!studentSearch) {
    const pageEnrollments = enrollments.slice(studentOffset, studentOffset + studentLimit);
    const students = (await Promise.all(pageEnrollments.map((enrollment) => ctx.db.get(enrollment.studentId))))
      .filter((student): student is Doc<"users"> => Boolean(student));
    return {
      enrollments,
      students,
      enrollmentByStudent,
      totalStudents: enrollments.length,
      studentOffset,
      studentLimit,
      studentSearch,
    };
  }

  const allStudents = (await Promise.all(enrollments.map((enrollment) => ctx.db.get(enrollment.studentId))))
    .filter((student): student is Doc<"users"> => Boolean(student));
  const matchingStudents = allStudents
    .filter((student) => studentSearchText(student).includes(studentSearch))
    .sort(sortStudentsByName);

  return {
    enrollments,
    students: matchingStudents.slice(studentOffset, studentOffset + studentLimit),
    enrollmentByStudent,
    totalStudents: matchingStudents.length,
    studentOffset,
    studentLimit,
    studentSearch,
  };
}

export async function getHistoryRosterIndex(
  ctx: QueryCtx,
  sectionId: Id<"sections">
): Promise<HistoryRosterIndex> {
  const enrollments = await takeRequired(ctx.db
    .query("enrollments")
    .withIndex("by_section", (q) => q.eq("sectionId", sectionId)),
    MAX_COURSE_MEMBERSHIP_ROWS, "History roster");
  const students = (await Promise.all(enrollments.map((enrollment) => ctx.db.get(enrollment.studentId))))
    .filter((student): student is Doc<"users"> => Boolean(student))
    .sort(sortStudentsByName)
    .map((student) => ({
      id: student._id,
      firstName: student.firstName,
      lastName: student.lastName,
      email: student.email,
    }));

  return {
    students,
    totalStudents: students.length,
  };
}
