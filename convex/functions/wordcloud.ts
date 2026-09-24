import * as rv from "./_returnValidators";
import { MAX_WORD_CLOUD_ANSWERS, takeRequired } from "./_bounded";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTeacher, requireTeacherOwnsSection, requireStudentEnrollment, requireCurrentUser } from "./_auth";
import {
  closeActivitySession,
  heartbeatActivitySession,
  startWordCloudSession,
  submitWordCloudAnswer,
} from "./_activities";

export const startWordCloud = mutation({
  returns: v.id("wordCloudSessions"),
  args: {
    sectionId: v.id("sections"),
    prompt: v.string(),
    showPromptToStudents: v.optional(v.boolean()),
    allowMultipleAnswers: v.optional(v.boolean()),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    return await startWordCloudSession(ctx, {
      sectionId: args.sectionId,
      teacherId: teacher._id,
      prompt: args.prompt,
      showPromptToStudents: args.showPromptToStudents,
      allowMultipleAnswers: args.allowMultipleAnswers,
    });
  },
});

export const getActiveWordCloud = query({
  returns: v.union(rv.wordCloudSessionDoc, v.null()),
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    // Allow teachers who own the section or enrolled students
    try {
      const teacher = await requireTeacher(ctx, args.demoUserEmail);
      await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    } catch {
      try {
        await requireStudentEnrollment(ctx, args.sectionId as Id<"sections">, args.demoUserEmail);
      } catch {
        throw new Error("Forbidden");
      }
    }
    return await ctx.db
      .query("wordCloudSessions")
      .withIndex("by_section_active", (q) => 
        q.eq("sectionId", args.sectionId).eq("closedAt", undefined)
      )
      .first();
  },
});

export const submitAnswer = mutation({
  returns: v.id("wordCloudAnswers"),
  args: {
    sessionId: v.id("wordCloudSessions"),
    text: v.string(),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const caller = await requireCurrentUser(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("WordCloud session not found");
    await requireStudentEnrollment(ctx, session.sectionId as Id<"sections">, args.demoUserEmail);
    return await submitWordCloudAnswer(ctx, {
      sessionId: args.sessionId,
      studentId: caller._id,
      text: args.text,
    });
  },
});

export const getResults = query({
  returns: v.union(rv.wordCloudResults, v.null()),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    // Only owner teacher or when public
    if (session.closedAt === undefined) {
      // Active: allow enrolled students or owner
      try {
        await requireStudentEnrollment(ctx, session.sectionId as Id<"sections">, args.demoUserEmail);
      } catch {
        const teacher = await requireTeacher(ctx, args.demoUserEmail);
        await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
      }
    } else {
      // Closed: still restrict to enrolled students or owner
      try {
        await requireStudentEnrollment(ctx, session.sectionId as Id<"sections">, args.demoUserEmail);
      } catch {
        const teacher = await requireTeacher(ctx, args.demoUserEmail);
        await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
      }
    }

    const answers = await takeRequired(ctx.db
      .query("wordCloudAnswers")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)),
      MAX_WORD_CLOUD_ANSWERS, "Word-cloud answers");

    // Group by text and count occurrences
    const wordCounts = new Map<string, number>();
    answers.forEach(answer => {
      const count = wordCounts.get(answer.text) || 0;
      wordCounts.set(answer.text, count + 1);
    });

    const results = Array.from(wordCounts.entries()).map(([text, count]) => ({
      text,
      count,
    })).sort((a, b) => b.count - a.count);

    return {
      session,
      results,
      totalAnswers: answers.length,
    };
  },
});

export const closeWordCloud = mutation({
  returns: v.null(),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("WordCloud session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await closeActivitySession(ctx, {
      kind: "wordcloud",
      sessionId: args.sessionId,
      teacherId: teacher._id,
    });
  },
});

export const heartbeat = mutation({
  returns: v.null(),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("WordCloud session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await heartbeatActivitySession(ctx, { kind: "wordcloud", sessionId: args.sessionId });
  },
});

export const getActiveSession = query({
  returns: v.union(rv.wordCloudSessionDoc, v.null()),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    await requireTeacherOwnsSection(ctx, session.sectionId, teacher._id);
    return session;
  },
});

export const getAnswers = query({
  returns: v.array(rv.wordCloudAnswerDoc),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) return [];
    await requireTeacherOwnsSection(ctx, session.sectionId, teacher._id);
    return await takeRequired(ctx.db
      .query("wordCloudAnswers")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)),
      MAX_WORD_CLOUD_ANSWERS, "Word-cloud answers");
  },
});

export const closeSession = mutation({
  returns: v.null(),
  args: { sessionId: v.id("wordCloudSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("WordCloud session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await closeActivitySession(ctx, {
      kind: "wordcloud",
      sessionId: args.sessionId,
      teacherId: teacher._id,
    });
  },
});
