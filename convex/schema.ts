import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    email: v.string(),
    firstName: v.string(),
    lastName: v.string(),
    nameSource: v.optional(v.union(v.literal("workos"), v.literal("sso"), v.literal("canvas"), v.literal("manual"))),
    role: v.union(v.literal("TEACHER"), v.literal("STUDENT")),
    institutionKey: v.optional(v.string()),
    // External auth provider token identifier (e.g., WorkOS user ID)
    tokenIdentifier: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_institution_email", ["institutionKey", "email"])
    .index("by_role", ["role"])
    .index("by_tokenIdentifier", ["tokenIdentifier"]),

  identityLinks: defineTable({
    userId: v.id("users"),
    provider: v.union(v.literal("canvas"), v.literal("sso")),
    institutionKey: v.string(),
    issuer: v.string(),
    subject: v.string(),
    email: v.optional(v.string()),
    emailVerified: v.optional(v.boolean()),
    canvasDeploymentId: v.optional(v.string()),
    canvasCourseId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastSeenAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_provider_issuer_subject", ["provider", "issuer", "subject"])
    .index("by_institution_email", ["institutionKey", "email"])
    .index("by_institution_email_user", ["institutionKey", "email", "userId"]),

  sections: defineTable({
    archivedAt: v.optional(v.number()),
    title: v.string(),
    gradient: v.optional(v.string()),
    teacherId: v.id("users"),
    source: v.union(v.literal("manual"), v.literal("canvas")),
    canvasIssuer: v.optional(v.string()),
    canvasInstitutionKey: v.optional(v.string()),
    canvasCourseId: v.optional(v.string()),
    canvasCourseLabel: v.optional(v.string()),
    canvasCourseCode: v.optional(v.string()),
    canvasDeploymentId: v.optional(v.string()),
    canvasContextMembershipsUrl: v.optional(v.string()),
    canvasRosterSyncedAt: v.optional(v.number()),
    canvasRosterSyncId: v.optional(v.string()),
    joinCode: v.optional(v.string()),
    activeEnrollmentCount: v.number(),
    attendanceSummaryRevision: v.number(),
    // Optional permitted elective absences for the section
    permittedAbsences: v.optional(v.number()),
    // How permittedAbsences was configured
    permittedAbsencesMode: v.optional(v.union(v.literal("policy"), v.literal("custom"))),
    // If policy mode, capture the policy parameters used
    policyTimesPerWeek: v.optional(v.number()),
    policyDuration: v.optional(v.union(v.literal("semester"), v.literal("8week"))),
    attendanceCheckinPoints: v.optional(v.number()), // Legacy participation setting.
    participationCountsAttendance: v.optional(v.boolean()), // Legacy participation setting.
    participationCreditPointsPossible: v.optional(v.number()),
  })
    .index("by_teacher", ["teacherId"])
    .index("by_canvasCourseId", ["canvasCourseId"])
    .index("by_title", ["title"]) 
    .index("by_joinCode", ["joinCode"]),

  sectionInstructors: defineTable({
    sectionId: v.id("sections"),
    instructorId: v.id("users"),
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
    source: v.optional(v.union(v.literal("manual"), v.literal("canvas"))),
  })
    .index("by_section", ["sectionId"])
    .index("by_section_removedAt", ["sectionId", "removedAt"])
    .index("by_instructor", ["instructorId"])
    .index("by_instructor_removedAt", ["instructorId", "removedAt"])
    .index("by_section_instructor", ["sectionId", "instructorId"]),

  enrollments: defineTable({
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    createdAt: v.number(), // Unix timestamp
    removedAt: v.optional(v.number()), // when unenrolled; kept for history
  })
    .index("by_section", ["sectionId"])
    .index("by_section_removedAt", ["sectionId", "removedAt"])
    .index("by_student", ["studentId"])
    .index("by_student_removedAt", ["studentId", "removedAt"])
    .index("by_section_student", ["sectionId", "studentId"]),

  classDays: defineTable({
    sectionId: v.id("sections"),
    date: v.number(), // Unix timestamp
    attendanceCode: v.string(),
    attendanceCodeExpiresAt: v.optional(v.number()),
    hasActivity: v.optional(v.boolean()),
    attendanceCountersInitialized: v.optional(v.boolean()),
  })
    .index("by_section", ["sectionId"])
    .index("by_section_date", ["sectionId", "date"])
    // Helpful for filtering active days per section if needed in the future
    .index("by_section_active", ["sectionId", "hasActivity"]),

  activeAttendanceCodes: defineTable({
    code: v.string(),
    sectionId: v.id("sections"),
    classDayId: v.id("classDays"),
    expiresAt: v.number(),
    pausedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_code_expiresAt", ["code", "expiresAt"])
    .index("by_section", ["sectionId"])
    .index("by_section_code", ["sectionId", "code"])
    .index("by_expiresAt", ["expiresAt"])
    .index("by_createdAt", ["createdAt"]),

  attendanceCountShards: defineTable({
    classDayId: v.id("classDays"),
    shard: v.number(),
    checkedInCount: v.number(),
    updatedAt: v.number(),
  })
    .index("by_classDay", ["classDayId"])
    .index("by_classDay_shard", ["classDayId", "shard"]),

  studentSectionAttendanceSummaries: defineTable({
    sectionId: v.id("sections"),
    studentId: v.id("users"),
    totalAbsences: v.number(),
    computedAt: v.number(),
    computedForDayStart: v.number(),
    computedForRevision: v.number(),
  })
    .index("by_section", ["sectionId"])
    .index("by_student", ["studentId"])
    .index("by_section_student", ["sectionId", "studentId"]),

  attendanceMigrationOrphans: defineTable({
    sourceTable: v.union(v.literal("attendanceRecords"), v.literal("manualStatusChanges")),
    sourceId: v.string(),
    originalJson: v.string(),
    reason: v.union(v.literal("missingClassDay"), v.literal("missingSection")),
    archivedAt: v.number(),
  }).index("by_source", ["sourceTable", "sourceId"]),

  attendanceRecords: defineTable({
    sectionId: v.id("sections"),
    classDayId: v.id("classDays"),
    studentId: v.id("users"),
    status: v.union(
      v.literal("PRESENT"),
      v.literal("ABSENT"),
      v.literal("EXCUSED"),
      v.literal("NOT_JOINED"),
      v.literal("BLANK")
    ),
  })
    .index("by_classDay", ["classDayId"])
    .index("by_student", ["studentId"])
    .index("by_section_student", ["sectionId", "studentId"])
    .index("by_classDay_status", ["classDayId", "status"])
    .index("by_classDay_student", ["classDayId", "studentId"]),

  manualStatusChanges: defineTable({
    sectionId: v.id("sections"),
    classDayId: v.id("classDays"),
    studentId: v.id("users"),
    teacherId: v.id("users"),
    status: v.union(
      v.literal("PRESENT"),
      v.literal("ABSENT"),
      v.literal("EXCUSED"),
      v.literal("NOT_JOINED"),
      v.literal("BLANK")
    ),
    createdAt: v.number(),
  })
    .index("by_classDay", ["classDayId"])
    .index("by_student", ["studentId"])
    .index("by_section_student", ["sectionId", "studentId"])
    .index("by_teacher", ["teacherId"])
    .index("by_classDay_student", ["classDayId", "studentId"]),

  wordCloudSessions: defineTable({
    sectionId: v.id("sections"),
    prompt: v.string(),
    showPromptToStudents: v.boolean(),
    allowMultipleAnswers: v.boolean(),
    createdAt: v.number(),
    closedAt: v.optional(v.number()),
    instructorLastSeenAt: v.optional(v.number()),
    countsForParticipation: v.optional(v.boolean()),
    points: v.optional(v.number()), // Legacy sessions created before participation scoring changed.
  })
    .index("by_section", ["sectionId"])
    .index("by_section_active", ["sectionId", "closedAt"]),

  wordCloudAnswers: defineTable({
    sessionId: v.id("wordCloudSessions"),
    studentId: v.id("users"),
    text: v.string(),
    createdAt: v.number(),
  })
    .index("by_session", ["sessionId"])
    .index("by_student", ["studentId"])
    .index("by_session_student", ["sessionId", "studentId"])
    .index("by_session_student_text", ["sessionId", "studentId", "text"]),

  pollSessions: defineTable({
    sectionId: v.id("sections"),
    prompt: v.string(),
    optionsJson: v.string(), // JSON string of options array
    showResults: v.boolean(),
    createdAt: v.number(),
    closedAt: v.optional(v.number()),
    instructorLastSeenAt: v.optional(v.number()),
    countsForParticipation: v.optional(v.boolean()),
    points: v.optional(v.number()), // Legacy sessions created before participation scoring changed.
  })
    .index("by_section", ["sectionId"])
    .index("by_section_active", ["sectionId", "closedAt"]),

  pollAnswers: defineTable({
    sessionId: v.id("pollSessions"),
    studentId: v.id("users"),
    optionIdx: v.number(),
    createdAt: v.number(),
  })
    .index("by_session", ["sessionId"])
    .index("by_student", ["studentId"])
    .index("by_session_student", ["sessionId", "studentId"]),

  // Simple rate limiter buckets per user + key
  rateLimits: defineTable({
    userId: v.id("users"),
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
    blockedUntil: v.optional(v.number()),
  })
    .index("by_user_key", ["userId", "key"])
    .index("by_user_key_windowStart", ["userId", "key", "windowStart"])
    .index("by_user_key_blockedUntil", ["userId", "key", "blockedUntil"]),

  // Bible passage live activity sessions
  biblePassageSessions: defineTable({
    sectionId: v.id("sections"),
    reference: v.string(), // e.g., "John 3:16-18"
    translationId: v.string(), // e.g., "web", "kjv"
    translationName: v.string(), // Human-readable translation name
    text: v.string(), // Full passage text as returned by the API
    // Optional serialized verses array from the Bible API, used for rich formatting
    versesJson: v.optional(v.string()),
    createdAt: v.number(),
    closedAt: v.optional(v.number()),
    instructorLastSeenAt: v.optional(v.number()),
  })
    .index("by_section", ["sectionId"])
    .index("by_section_active", ["sectionId", "closedAt"]),

});
