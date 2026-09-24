import { v } from "convex/values";
import schema from "../schema";

// Build document validators from the database schema so optional legacy fields
// remain in sync with the data returned by ctx.db.get and indexed queries.
export const userDoc = v.object({
  ...schema.tables.users.validator.fields,
  _id: v.id("users"),
  _creationTime: v.number(),
});
export const sectionDoc = v.object({
  ...schema.tables.sections.validator.fields,
  _id: v.id("sections"),
  _creationTime: v.number(),
});
export const enrollmentDoc = v.object({
  ...schema.tables.enrollments.validator.fields,
  _id: v.id("enrollments"),
  _creationTime: v.number(),
});
export const classDayDoc = v.object({
  ...schema.tables.classDays.validator.fields,
  _id: v.id("classDays"),
  _creationTime: v.number(),
});
export const attendanceRecordDoc = v.object({
  ...schema.tables.attendanceRecords.validator.fields,
  _id: v.id("attendanceRecords"),
  _creationTime: v.number(),
});
export const manualStatusChangeDoc = v.object({
  ...schema.tables.manualStatusChanges.validator.fields,
  _id: v.id("manualStatusChanges"),
  _creationTime: v.number(),
});
export const wordCloudSessionDoc = v.object({
  ...schema.tables.wordCloudSessions.validator.fields,
  _id: v.id("wordCloudSessions"),
  _creationTime: v.number(),
});
export const wordCloudAnswerDoc = v.object({
  ...schema.tables.wordCloudAnswers.validator.fields,
  _id: v.id("wordCloudAnswers"),
  _creationTime: v.number(),
});
export const pollSessionDoc = v.object({
  ...schema.tables.pollSessions.validator.fields,
  _id: v.id("pollSessions"),
  _creationTime: v.number(),
});
export const bibleSessionDoc = v.object({
  ...schema.tables.biblePassageSessions.validator.fields,
  _id: v.id("biblePassageSessions"),
  _creationTime: v.number(),
});

export const attendanceStatus = schema.tables.attendanceRecords.validator.fields.status;
export const checkInResult = v.union(
  v.object({ ok: v.literal(true), recordId: v.id("attendanceRecords") }),
  v.object({
    ok: v.literal(false),
    error: v.string(),
    attemptsLeft: v.optional(v.number()),
    blockedUntil: v.optional(v.number()),
  }),
);

export const attendanceStatusResponse = v.object({
  hasActiveAttendance: v.boolean(),
  totalStudents: v.number(),
  checkedIn: v.number(),
  progress: v.number(),
  attendanceCode: v.union(v.string(), v.null()),
  expiresAt: v.union(v.number(), v.null()),
  codeIsActive: v.boolean(),
  codeExpired: v.boolean(),
  codePaused: v.boolean(),
});
export const canvasStartAttendanceResponse = v.object({
  ...attendanceStatusResponse.fields,
  classDayId: v.id("classDays"),
});
export const resetAttendanceResponse = v.object({
  classDayId: v.union(v.id("classDays"), v.null()),
  attendanceRecordsDeleted: v.number(),
  manualChangesDeleted: v.number(),
});

const person = v.object({
  id: v.id("users"),
  firstName: v.string(),
  lastName: v.string(),
  email: v.string(),
});
const manualChange = v.object({
  status: attendanceStatus,
  teacherName: v.string(),
  createdAt: v.number(),
});

export const historyRosterIndex = v.object({
  students: v.array(person),
  totalStudents: v.number(),
});
export const attendanceSummaries = v.object({
  summaries: v.array(v.object({
    studentId: v.id("users"),
    totalAbsences: v.number(),
    computedAt: v.number(),
  })),
});
export const sectionHistory = v.object({
  students: v.array(v.object({
    ...person.fields,
    totalAbsences: v.optional(v.number()),
  })),
  days: v.array(v.object({
    id: v.id("classDays"),
    date: v.string(),
    attendanceCode: v.string(),
  })),
  records: v.array(v.object({
    studentId: v.id("users"),
    records: v.array(v.object({
      classDayId: v.id("classDays"),
      studentId: v.id("users"),
      status: attendanceStatus,
      originalStatus: attendanceStatus,
      isManual: v.boolean(),
      manualChange: v.optional(manualChange),
    })),
  })),
  totalDays: v.number(),
  totalStudents: v.number(),
  offset: v.number(),
  limit: v.number(),
  studentOffset: v.number(),
  studentLimit: v.number(),
  studentSearch: v.string(),
});
export const studentHistory = v.object({
  sections: v.array(v.object({ id: v.id("sections"), title: v.string() })),
  days: v.array(v.object({ date: v.string() })),
  records: v.array(v.union(v.null(), v.object({
    sectionId: v.id("sections"),
    byDate: v.record(v.string(), v.object({
      status: v.string(),
      originalStatus: v.string(),
      isManual: v.boolean(),
      manualChange: v.union(v.null(), v.object({
        status: v.string(),
        teacherName: v.string(),
        createdAt: v.number(),
      })),
    })),
    hasMore: v.optional(v.boolean()),
  }))),
  totals: v.array(v.object({ sectionId: v.id("sections"), total: v.number() })),
  totalDays: v.number(),
  offset: v.number(),
  limit: v.number(),
});
export const historyExport = v.object({
  days: v.array(v.string()),
  rows: v.array(v.object({
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    statuses: v.array(attendanceStatus),
  })),
});

export const wordCloudResults = v.object({
  session: wordCloudSessionDoc,
  results: v.array(v.object({ text: v.string(), count: v.number() })),
  totalAnswers: v.number(),
});
export const pollResults = v.object({
  session: pollSessionDoc,
  results: v.array(v.object({ option: v.string(), count: v.number() })),
  totalAnswers: v.number(),
});

export const activeInteractive = v.union(
  v.null(),
  v.object({
    kind: v.literal("wordcloud"),
    sessionId: v.id("wordCloudSessions"),
    sectionId: v.id("sections"),
    prompt: v.string(),
    showPromptToStudents: v.boolean(),
    allowMultipleAnswers: v.boolean(),
    hasSubmitted: v.boolean(),
  }),
  v.object({
    kind: v.literal("poll"),
    sessionId: v.id("pollSessions"),
    sectionId: v.id("sections"),
    prompt: v.string(),
    options: v.array(v.string()),
    showResults: v.boolean(),
    hasSubmitted: v.boolean(),
  }),
  v.object({
    kind: v.literal("bible"),
    sessionId: v.id("biblePassageSessions"),
    sectionId: v.id("sections"),
    reference: v.string(),
    translationId: v.string(),
    translationName: v.string(),
    text: v.string(),
    versesJson: v.optional(v.union(v.string(), v.null())),
  }),
);

export const canvasCourseSnapshot = v.union(v.null(), v.object({
  sessionRole: v.union(v.literal("teacher"), v.literal("student")),
  sessionName: v.union(v.string(), v.null()),
  sessionEmail: v.union(v.string(), v.null()),
  sessionCourseTitle: v.union(v.string(), v.null()),
  sessionCourseLabel: v.union(v.string(), v.null()),
  launchedAt: v.number(),
  section: v.object({
    id: v.id("sections"),
    title: v.string(),
    gradient: v.string(),
    source: v.union(v.literal("canvas"), v.literal("manual")),
    canvasCourseId: v.union(v.string(), v.null()),
    canvasCourseLabel: v.union(v.string(), v.null()),
    canvasCourseCode: v.union(v.string(), v.null()),
    canvasDeploymentId: v.union(v.string(), v.null()),
    canvasInstitutionKey: v.union(v.string(), v.null()),
    canvasContextMembershipsUrl: v.union(v.string(), v.null()),
    canvasRosterSyncedAt: v.union(v.number(), v.null()),
    permittedAbsences: v.union(v.number(), v.null()),
    permittedAbsencesMode: v.union(v.literal("policy"), v.literal("custom"), v.null()),
    policyTimesPerWeek: v.union(v.number(), v.null()),
    policyDuration: v.union(v.literal("semester"), v.literal("8week"), v.null()),
  }),
  instructors: v.array(v.object({ ...person.fields, isPrimary: v.boolean() })),
  students: v.array(person),
  studentCount: v.number(),
  instructorCount: v.number(),
}));

export const sectionDetails = v.array(v.object({
  id: v.id("sections"),
  title: v.string(),
  gradient: v.string(),
  permittedAbsences: v.union(v.number(), v.null()),
  teacher: person,
}));
export const sectionInstructors = v.array(v.object({ ...person.fields, isPrimary: v.boolean() }));
