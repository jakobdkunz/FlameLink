import * as rv from "./_returnValidators";
import { MAX_POLL_ANSWERS, takeRequired } from "./_bounded";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireTeacher, requireTeacherOwnsSection, requireStudentEnrollment, requireCurrentUser } from "./_auth";
import {
  closeActivitySession,
  heartbeatActivitySession,
  startPollSession,
  submitPollAnswer,
  togglePollResultsForSession,
} from "./_activities";

export const startPoll = mutation({
  returns: v.id("pollSessions"),
  args: {
    sectionId: v.id("sections"),
    prompt: v.string(),
    options: v.array(v.string()),
    showResults: v.optional(v.boolean()),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    return await startPollSession(ctx, {
      sectionId: args.sectionId,
      teacherId: teacher._id,
      prompt: args.prompt,
      options: args.options,
      showResults: args.showResults,
    });
  },
});

export const getActivePoll = query({
  returns: v.union(rv.pollSessionDoc, v.null()),
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    // Allow teachers who own the section or enrolled students to view basic session info
    try {
      const teacher = await requireTeacher(ctx, args.demoUserEmail);
      await requireTeacherOwnsSection(ctx, args.sectionId as Id<"sections">, teacher._id);
    } catch {
      // If not teacher owner, require student enrollment
      try {
        await requireStudentEnrollment(ctx, args.sectionId as Id<"sections">, args.demoUserEmail);
      } catch {
        throw new Error("Forbidden");
      }
    }
    return await ctx.db
      .query("pollSessions")
      .withIndex("by_section_active", (q) => 
        q.eq("sectionId", args.sectionId).eq("closedAt", undefined)
      )
      .first();
  },
});

export const submitAnswer = mutation({
  returns: v.id("pollAnswers"),
  args: {
    sessionId: v.id("pollSessions"),
    optionIdx: v.number(),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Bind identity; ensure student is enrolled in the session's section
    const { _id: callerId } = await requireCurrentUser(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("Poll session not found");
    await requireStudentEnrollment(ctx, session.sectionId as Id<"sections">, args.demoUserEmail);
    return await submitPollAnswer(ctx, {
      sessionId: args.sessionId,
      studentId: callerId,
      optionIdx: args.optionIdx,
    });
  },
});

export const getResults = query({
  returns: v.union(rv.pollResults, v.null()),
  args: { sessionId: v.id("pollSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    // Only owner teacher or when showResults is true
    if (!session.showResults) {
      try {
        const teacher = await requireTeacher(ctx, args.demoUserEmail);
        await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
      } catch {
        throw new Error("Forbidden");
      }
    } else {
      // If results are public, still require student enrollment or teacher owner
      try {
        await requireStudentEnrollment(ctx, session.sectionId as Id<"sections">, args.demoUserEmail);
      } catch {
        const teacher = await requireTeacher(ctx, args.demoUserEmail);
        await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
      }
    }

    const answers = await takeRequired(ctx.db
      .query("pollAnswers")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)),
      MAX_POLL_ANSWERS, "Poll answers");

    const options = JSON.parse(session.optionsJson);
    const results = options.map((option: string, idx: number) => ({
      option,
      count: answers.filter(a => a.optionIdx === idx).length,
    }));

    return {
      session,
      results,
      totalAnswers: answers.length,
    };
  },
});

export const toggleResults = mutation({
  returns: v.null(),
  args: { sessionId: v.id("pollSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("Poll session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await togglePollResultsForSession(ctx, {
      sessionId: args.sessionId,
      teacherId: teacher._id,
    });
  },
});

export const closePoll = mutation({
  returns: v.null(),
  args: { sessionId: v.id("pollSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("Poll session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await closeActivitySession(ctx, {
      kind: "poll",
      sessionId: args.sessionId,
      teacherId: teacher._id,
    });
  },
});

export const heartbeat = mutation({
  returns: v.null(),
  args: { sessionId: v.id("pollSessions"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await requireTeacher(ctx, args.demoUserEmail);
    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new Error("Poll session not found");
    await requireTeacherOwnsSection(ctx, session.sectionId as Id<"sections">, teacher._id);
    await heartbeatActivitySession(ctx, { kind: "poll", sessionId: args.sessionId });
  },
});
