import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { checkAndIncrementRateLimit } from "./_rateLimit";

export const WORD_CLOUD_MAX_ANSWER_CHARACTERS = 25;
export const WORD_CLOUD_MAX_ANSWERS_PER_STUDENT = 25;
export const ACTIVITY_PROMPT_MAX_CHARACTERS = 500;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 20;
export const POLL_OPTION_MAX_CHARACTERS = 100;

export type ActivityKind = "wordcloud" | "poll" | "bible";

function rateLimitError() {
  return new Error("Rate limited. Please wait a moment and try again.");
}

function normalizePrompt(prompt: string) {
  const normalized = prompt.trim();
  if (normalized.length === 0 || normalized.length > ACTIVITY_PROMPT_MAX_CHARACTERS) {
    throw new Error(`Prompt must be 1-${ACTIVITY_PROMPT_MAX_CHARACTERS} chars`);
  }
  return normalized;
}

function normalizePollOptions(options: string[]) {
  const normalized = options.map((option) => option.trim()).filter(Boolean);
  if (normalized.length < POLL_MIN_OPTIONS || normalized.length > POLL_MAX_OPTIONS) {
    throw new Error(`Provide ${POLL_MIN_OPTIONS}-${POLL_MAX_OPTIONS} options`);
  }
  if (normalized.some((option) => option.length > POLL_OPTION_MAX_CHARACTERS)) {
    throw new Error(`Option text must be 1-${POLL_OPTION_MAX_CHARACTERS} chars`);
  }
  return normalized;
}

export async function startWordCloudSession(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    teacherId: Id<"users">;
    prompt: string;
    showPromptToStudents?: boolean;
    allowMultipleAnswers?: boolean;
  },
) {
  const prompt = normalizePrompt(args.prompt);
  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.teacherId,
    `wc:start:${args.sectionId}`,
    5 * 60 * 1000,
    60,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  const existing = await ctx.db
    .query("wordCloudSessions")
    .withIndex("by_section_active", (query) =>
      query.eq("sectionId", args.sectionId).eq("closedAt", undefined),
    )
    .first();
  const now = Date.now();
  if (existing) await ctx.db.patch(existing._id, { closedAt: now });

  return await ctx.db.insert("wordCloudSessions", {
    sectionId: args.sectionId,
    prompt,
    showPromptToStudents: args.showPromptToStudents ?? true,
    allowMultipleAnswers: args.allowMultipleAnswers ?? false,
    createdAt: now,
    instructorLastSeenAt: now,
  });
}

export async function startPollSession(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    teacherId: Id<"users">;
    prompt: string;
    options: string[];
    showResults?: boolean;
  },
) {
  const prompt = normalizePrompt(args.prompt);
  const options = normalizePollOptions(args.options);
  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.teacherId,
    `poll:start:${args.sectionId}`,
    5 * 60 * 1000,
    60,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  const existing = await ctx.db
    .query("pollSessions")
    .withIndex("by_section_active", (query) =>
      query.eq("sectionId", args.sectionId).eq("closedAt", undefined),
    )
    .first();
  const now = Date.now();
  if (existing) await ctx.db.patch(existing._id, { closedAt: now });

  return await ctx.db.insert("pollSessions", {
    sectionId: args.sectionId,
    prompt,
    optionsJson: JSON.stringify(options),
    showResults: args.showResults ?? true,
    createdAt: now,
    instructorLastSeenAt: now,
  });
}

export async function startBiblePassageSession(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    teacherId: Id<"users">;
    reference: string;
    translationId: string;
    translationName: string;
    text: string;
    versesJson?: string;
  },
) {
  const reference = args.reference.trim();
  const text = args.text.trim();
  if (reference.length === 0 || reference.length > 80) {
    throw new Error("Reference must be 1-80 characters");
  }
  if (text.length === 0) throw new Error("Passage text is required");

  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.teacherId,
    `bible:start:${args.sectionId}`,
    10 * 60 * 1000,
    30,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  const existing = await ctx.db
    .query("biblePassageSessions")
    .withIndex("by_section_active", (query) =>
      query.eq("sectionId", args.sectionId).eq("closedAt", undefined),
    )
    .first();
  const now = Date.now();
  if (existing) await ctx.db.patch(existing._id, { closedAt: now });

  return await ctx.db.insert("biblePassageSessions", {
    sectionId: args.sectionId,
    reference,
    translationId: args.translationId,
    translationName: args.translationName,
    text,
    versesJson: args.versesJson,
    createdAt: now,
    instructorLastSeenAt: now,
  });
}

export async function updateBiblePassageSession(
  ctx: MutationCtx,
  args: {
    sectionId: Id<"sections">;
    sessionId: Id<"biblePassageSessions">;
    reference: string;
    translationId: string;
    translationName: string;
    text: string;
    versesJson?: string;
  },
) {
  const session = await ctx.db.get(args.sessionId);
  if (!session || session.sectionId !== args.sectionId || session.closedAt !== undefined) {
    throw new Error("Bible passage session not found");
  }
  const reference = args.reference.trim();
  const text = args.text.trim();
  if (reference.length === 0 || reference.length > 80) {
    throw new Error("Reference must be 1-80 characters");
  }
  if (text.length === 0) throw new Error("Passage text is required");

  await ctx.db.patch(args.sessionId, {
    reference,
    translationId: args.translationId,
    translationName: args.translationName,
    text,
    versesJson: args.versesJson,
    instructorLastSeenAt: Date.now(),
  });
  return args.sessionId;
}

export async function submitWordCloudAnswer(
  ctx: MutationCtx,
  args: {
    sessionId: Id<"wordCloudSessions">;
    studentId: Id<"users">;
    text: string;
    expectedSectionId?: Id<"sections">;
  },
) {
  const session = await ctx.db.get(args.sessionId);
  if (
    !session ||
    session.closedAt !== undefined ||
    (args.expectedSectionId !== undefined && session.sectionId !== args.expectedSectionId)
  ) {
    throw new Error("Word cloud session not found");
  }

  const text = args.text.trim();
  if (text.length === 0) throw new Error("Text required");
  if (text.length > WORD_CLOUD_MAX_ANSWER_CHARACTERS) {
    throw new Error(`Max ${WORD_CLOUD_MAX_ANSWER_CHARACTERS} characters`);
  }

  const existingAnswers = await ctx.db
    .query("wordCloudAnswers")
    .withIndex("by_session_student", (query) =>
      query.eq("sessionId", args.sessionId).eq("studentId", args.studentId),
    )
    .take(WORD_CLOUD_MAX_ANSWERS_PER_STUDENT);

  if (!session.allowMultipleAnswers && existingAnswers.length > 0) {
    throw new Error("Multiple answers not allowed");
  }
  if (existingAnswers.length >= WORD_CLOUD_MAX_ANSWERS_PER_STUDENT) {
    throw new Error("Submission limit reached");
  }
  const normalizedText = text.toLowerCase();
  if (existingAnswers.some((answer) => answer.text.trim().toLowerCase() === normalizedText)) {
    throw new Error("You already submitted this word");
  }

  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.studentId,
    `wc:answer:${args.sessionId}`,
    10 * 60 * 1000,
    240,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  return await ctx.db.insert("wordCloudAnswers", {
    sessionId: args.sessionId,
    studentId: args.studentId,
    text,
    createdAt: Date.now(),
  });
}

export async function submitPollAnswer(
  ctx: MutationCtx,
  args: {
    sessionId: Id<"pollSessions">;
    studentId: Id<"users">;
    optionIdx: number;
    expectedSectionId?: Id<"sections">;
  },
) {
  const session = await ctx.db.get(args.sessionId);
  if (
    !session ||
    session.closedAt !== undefined ||
    (args.expectedSectionId !== undefined && session.sectionId !== args.expectedSectionId)
  ) {
    throw new Error("Poll session not found");
  }

  let options: unknown;
  try {
    options = JSON.parse(session.optionsJson);
  } catch {
    throw new Error("Poll session is invalid");
  }
  if (!Array.isArray(options) || !options.every((option) => typeof option === "string")) {
    throw new Error("Poll session is invalid");
  }
  if (!Number.isInteger(args.optionIdx) || args.optionIdx < 0 || args.optionIdx >= options.length) {
    throw new Error("Invalid poll option");
  }

  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.studentId,
    `poll:answer:${args.sessionId}`,
    10 * 60 * 1000,
    120,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  const existing = await ctx.db
    .query("pollAnswers")
    .withIndex("by_session_student", (query) =>
      query.eq("sessionId", args.sessionId).eq("studentId", args.studentId),
    )
    .first();
  if (existing) throw new Error("You already voted");

  return await ctx.db.insert("pollAnswers", {
    sessionId: args.sessionId,
    studentId: args.studentId,
    optionIdx: args.optionIdx,
    createdAt: Date.now(),
  });
}

async function getActivitySession(
  ctx: MutationCtx,
  kind: ActivityKind,
  sessionId: string,
): Promise<Doc<"wordCloudSessions"> | Doc<"pollSessions"> | Doc<"biblePassageSessions"> | null> {
  if (kind === "wordcloud") return await ctx.db.get(sessionId as Id<"wordCloudSessions">);
  if (kind === "poll") return await ctx.db.get(sessionId as Id<"pollSessions">);
  return await ctx.db.get(sessionId as Id<"biblePassageSessions">);
}

function activityRateLimitPrefix(kind: ActivityKind) {
  if (kind === "wordcloud") return "wc";
  return kind;
}

function activityLabel(kind: ActivityKind) {
  if (kind === "wordcloud") return "Word cloud";
  if (kind === "poll") return "Poll";
  return "Bible passage";
}

export async function heartbeatActivitySession(
  ctx: MutationCtx,
  args: {
    kind: ActivityKind;
    sessionId: string;
    expectedSectionId?: Id<"sections">;
  },
) {
  const session = await getActivitySession(ctx, args.kind, args.sessionId);
  if (
    !session ||
    session.closedAt !== undefined ||
    (args.expectedSectionId !== undefined && session.sectionId !== args.expectedSectionId)
  ) {
    throw new Error(`${activityLabel(args.kind)} session not found`);
  }
  const now = Date.now();
  if (now - (session.instructorLastSeenAt ?? 0) > 5_000) {
    await ctx.db.patch(session._id, { instructorLastSeenAt: now });
  }
}

export async function closeActivitySession(
  ctx: MutationCtx,
  args: {
    kind: ActivityKind;
    sessionId: string;
    teacherId: Id<"users">;
    expectedSectionId?: Id<"sections">;
  },
) {
  const session = await getActivitySession(ctx, args.kind, args.sessionId);
  if (!session || (args.expectedSectionId !== undefined && session.sectionId !== args.expectedSectionId)) {
    throw new Error(`${activityLabel(args.kind)} session not found`);
  }

  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.teacherId,
    `${activityRateLimitPrefix(args.kind)}:close:${args.sessionId}`,
    5 * 60 * 1000,
    60,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  await ctx.db.patch(session._id, { closedAt: Date.now() });
}

export async function togglePollResultsForSession(
  ctx: MutationCtx,
  args: {
    sessionId: Id<"pollSessions">;
    teacherId: Id<"users">;
    expectedSectionId?: Id<"sections">;
  },
) {
  const session = await ctx.db.get(args.sessionId);
  if (!session || (args.expectedSectionId !== undefined && session.sectionId !== args.expectedSectionId)) {
    throw new Error("Poll session not found");
  }
  const rateLimit = await checkAndIncrementRateLimit(
    ctx,
    args.teacherId,
    `poll:toggle:${args.sessionId}`,
    5 * 60 * 1000,
    60,
  );
  if (!rateLimit.allowed) throw rateLimitError();

  const showResults = !session.showResults;
  await ctx.db.patch(args.sessionId, { showResults });
  return showResults;
}
