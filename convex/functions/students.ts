import { v } from "convex/values";
import { query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireStudent } from "./_auth";

export const getActiveInteractive = query({
  args: { studentId: v.id("users"), tick: v.optional(v.number()), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    try {
    // Only allow the student themselves to query their active interactive.
    // Be defensive: on any auth mismatch, return null instead of throwing to avoid crashing the client UI.
    const currentStudent = await requireStudent(ctx, args.demoUserEmail);
    if (currentStudent._id !== args.studentId) return null;
    // Get student's enrollments
    const enrollments = await ctx.db
      .query("enrollments")
      .withIndex("by_student", (q) => q.eq("studentId", args.studentId))
      .collect();

    const sections = await Promise.all(enrollments.filter(e => e.removedAt === undefined).map(e => ctx.db.get(e.sectionId)));
    const sectionIds = sections.flatMap(s => s && s.archivedAt === undefined ? [s._id] : []);
    // If the student isn't enrolled in any sections, there can't be any activities
    if (sectionIds.length === 0) return null;

    const now = Date.now();
    const STALE_MS = 30 * 1000; // consider sessions stale if no heartbeat for 30s

    // fetch all active sessions across types using typed per-table loops
    const wordClouds = await (async () => {
      const all: Array<{ _id: Id<"wordCloudSessions">; sectionId: Id<"sections">; createdAt: number; instructorLastSeenAt?: number } & Record<string, unknown>> = [];
      for (const sid of sectionIds) {
        const row = await ctx.db
          .query("wordCloudSessions")
          .withIndex("by_section_active", (q) => q.eq("sectionId", sid).eq("closedAt", undefined))
          .first();
        if (row) all.push(row as any);
      }
      return all;
    })();

    const polls = await (async () => {
      const all: Array<{ _id: Id<"pollSessions">; sectionId: Id<"sections">; createdAt: number; instructorLastSeenAt?: number } & Record<string, unknown>> = [];
      for (const sid of sectionIds) {
        const row = await ctx.db
          .query("pollSessions")
          .withIndex("by_section_active", (q) => q.eq("sectionId", sid).eq("closedAt", undefined))
          .first();
        if (row) all.push(row as any);
      }
      return all;
    })();

    const biblePassages = await (async () => {
      const all: Array<{ _id: Id<"biblePassageSessions">; sectionId: Id<"sections">; reference: string; translationId: string; translationName: string; text: string; createdAt: number; instructorLastSeenAt?: number } & Record<string, unknown>> = [];
      for (const sid of sectionIds) {
        const row = await ctx.db
          .query("biblePassageSessions")
          .withIndex("by_section_active", (q) => q.eq("sectionId", sid).eq("closedAt", undefined))
          .first();
        if (row) all.push(row as any);
      }
      return all;
    })();

    type SessionTable = "wordCloudSessions" | "pollSessions" | "biblePassageSessions";
    type AnySession = { _id: Id<SessionTable>; sectionId: Id<"sections">; createdAt: number; instructorLastSeenAt?: number } & Record<string, unknown>;
    const toLastSeen = (s: AnySession) => (s.instructorLastSeenAt ?? s.createdAt);
    const notStale = (s: AnySession) => (now - toLastSeen(s)) <= STALE_MS;

    const candidates: Array<{ kind: 'wordcloud'|'poll'|'bible'; session: AnySession }> = [];
    for (const wc of wordClouds) if (notStale(wc)) candidates.push({ kind: 'wordcloud', session: wc as AnySession });
    for (const p of polls) if (notStale(p)) candidates.push({ kind: 'poll', session: p as AnySession });
    for (const bp of biblePassages) {
      if (!notStale(bp)) continue;
      candidates.push({ kind: 'bible', session: bp as AnySession });
    }

    if (candidates.length === 0) return null;

    // Prioritize the newest activity by createdAt first (overwrite behavior),
    // then use recency of heartbeat as a tie-breaker.
    candidates.sort((a, b) => {
      const ca = (a.session.createdAt || 0);
      const cb = (b.session.createdAt || 0);
      if (cb !== ca) return cb - ca;
      const la = toLastSeen(a.session);
      const lb = toLastSeen(b.session);
      return lb - la;
    });

    const top = candidates[0];
    if (top.kind === 'wordcloud') {
      // Determine if the student already submitted for this session (any answer)
      const existingWc = await ctx.db
        .query("wordCloudAnswers")
        .withIndex("by_session_student", (q) => q.eq("sessionId", top.session._id as Id<'wordCloudSessions'>).eq("studentId", args.studentId))
        .first();
      return {
        kind: 'wordcloud' as const,
        sessionId: top.session._id,
        prompt: top.session.prompt,
        showPromptToStudents: top.session.showPromptToStudents,
        allowMultipleAnswers: top.session.allowMultipleAnswers,
        sectionId: top.session.sectionId,
        hasSubmitted: Boolean(existingWc),
      } as const;
    }
    if (top.kind === 'poll') {
      const pollSession = top.session as unknown as { prompt?: unknown; optionsJson?: unknown; showResults: boolean; sectionId: Id<'sections'>; _id: Id<'pollSessions'> };
      let options: string[] = [];
      try {
        options = JSON.parse(String(pollSession.optionsJson ?? '[]')) as string[];
      } catch {
        options = [];
      }
      // Determine if the student already submitted for this poll session
      const existingPoll = await ctx.db
        .query("pollAnswers")
        .withIndex("by_session_student", (q) => q.eq("sessionId", pollSession._id as Id<'pollSessions'>).eq("studentId", args.studentId))
        .first();
      return {
        kind: 'poll' as const,
        sessionId: pollSession._id,
        prompt: String(pollSession.prompt || ''),
        options,
        showResults: pollSession.showResults,
        sectionId: pollSession.sectionId,
        hasSubmitted: Boolean(existingPoll),
      } as const;
    }
    // bible passage
    return {
      kind: 'bible' as const,
      sessionId: top.session._id,
      reference: top.session.reference,
      translationId: top.session.translationId,
      translationName: top.session.translationName,
      text: top.session.text,
      versesJson: (top.session as any).versesJson ?? null,
      sectionId: top.session.sectionId,
    };
    } catch (err) {
      console.error('students.getActiveInteractive error', err);
      return null;
    }
  },
});
