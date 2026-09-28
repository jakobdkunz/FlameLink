import * as rv from "./_returnValidators";
import { requireManualManagement } from "./_identityPolicy";
import { MAX_SECTION_INSTRUCTORS, MAX_USER_COURSES, takeRequired } from "./_bounded";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireCurrentUser, teacherCanAccessSection, getTeacherAccessibleSections, requireTeacherOwnsSection } from "./_auth";

export const get = query({
  returns: v.union(rv.sectionDoc, v.null()),
  args: { id: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const section = await ctx.db.get(args.id);
    if (!section) return null;
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    // Allow teachers who own or co-instruct the section; allow students if enrolled
    if (user.role === "TEACHER" && await teacherCanAccessSection(ctx, args.id, user._id)) return section;
    if (user.role === "STUDENT" && section.archivedAt === undefined) {
      const enrollment = await ctx.db
        .query("enrollments")
        .withIndex("by_section_student", (q) => q.eq("sectionId", args.id).eq("studentId", user._id))
        .first();
      if (enrollment && enrollment.removedAt === undefined) return section;
    }
    throw new Error("Forbidden");
  },
});

export const getAccessStatus = query({
  returns: v.union(v.object({ status: v.literal("not_found") }), v.object({ status: v.literal("forbidden") }), v.object({ status: v.literal("ok"), section: rv.sectionDoc })),
  args: { id: v.string(), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const normalizedId = await ctx.db.normalizeId("sections", args.id);
    if (!normalizedId) return { status: "not_found" as const };

    const section = await ctx.db.get(normalizedId);
    if (!section) return { status: "not_found" as const };

    let user: Awaited<ReturnType<typeof requireCurrentUser>> | null = null;
    try {
      user = await requireCurrentUser(ctx, args.demoUserEmail);
    } catch {
      user = null;
    }
    if (!user) return { status: "forbidden" as const };

    if (user.role === "TEACHER" && await teacherCanAccessSection(ctx, normalizedId, user._id)) {
      return { status: "ok" as const, section };
    }
    if (user.role === "STUDENT" && section.archivedAt === undefined) {
      const enrollment = await ctx.db
        .query("enrollments")
        .withIndex("by_section_student", (q) => q.eq("sectionId", normalizedId).eq("studentId", user._id))
        .first();
      if (enrollment && enrollment.removedAt === undefined) {
        return { status: "ok" as const, section };
      }
    }
    return { status: "forbidden" as const };
  },
});

export const getByTeacher = query({
  returns: v.array(rv.sectionDoc),
  args: { teacherId: v.id("users"), archived: v.optional(v.boolean()), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    return (await getTeacherAccessibleSections(ctx, user._id)).filter(s => (s.archivedAt !== undefined) === (args.archived === true));
  },
});

export const create = mutation({
  returns: v.id("sections"),
  args: {
    title: v.string(),
    gradient: v.optional(v.string()),
    permittedAbsences: v.optional(v.number()),
    permittedAbsencesMode: v.optional(v.union(v.literal("policy"), v.literal("custom"))),
    policyTimesPerWeek: v.optional(v.number()),
    policyDuration: v.optional(v.union(v.literal("semester"), v.literal("8week"))),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    requireManualManagement();
    const title = (args.title || "").trim();
    if (title.length === 0 || title.length > 200) throw new Error("Title must be 1-200 chars");
    async function generateUniqueJoinCode(): Promise<string> {
      let attempts = 0;
      while (attempts < 60) {
        const n = Math.floor(Math.random() * 1000000);
        const candidate = String(n).padStart(6, '0');
        const existing = await ctx.db
          .query("sections")
          .withIndex("by_joinCode", (q) => q.eq("joinCode", candidate))
          .first();
        if (!existing) return candidate;
        attempts++;
      }
      throw new Error("Failed to generate join code. Please try again.");
    }
    const joinCode = await generateUniqueJoinCode();

    return await ctx.db.insert("sections", {
      title,
      gradient: args.gradient ?? "gradient-1",
      teacherId: user._id,
      source: "manual",
      joinCode,
      activeEnrollmentCount: 0,
      attendanceSummaryRevision: 0,
      permittedAbsences: args.permittedAbsences,
      permittedAbsencesMode: args.permittedAbsencesMode,
      policyTimesPerWeek: args.policyTimesPerWeek,
      policyDuration: args.policyDuration,
    });
  },
});

export const backfillJoinCodesForTeacher = mutation({
  returns: v.object({ ok: v.literal(true), updated: v.number() }),
  args: { demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    async function generateUniqueJoinCode(): Promise<string> {
      let attempts = 0;
      while (attempts < 60) {
        const n = Math.floor(Math.random() * 1000000);
        const candidate = String(n).padStart(6, '0');
        const existing = await ctx.db
          .query("sections")
          .withIndex("by_joinCode", (q) => q.eq("joinCode", candidate))
          .first();
        if (!existing) return candidate;
        attempts++;
      }
      throw new Error("Failed to generate join code.");
    }
    const teacherSections = await getTeacherAccessibleSections(ctx, user._id as Id<'users'>);
    let updated = 0;
    for (const s of teacherSections) {
      const hasCode = typeof (s as { joinCode?: unknown }).joinCode === 'string' && ((s as { joinCode?: string }).joinCode || '').length > 0;
      if (!hasCode) {
        const code = await generateUniqueJoinCode();
        await ctx.db.patch(s._id as Id<'sections'>, { joinCode: code });
        updated++;
      }
    }
    return { ok: true as const, updated };
  }
});

export const list = query({
  returns: v.array(rv.sectionDoc),
  args: { demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    return (await getTeacherAccessibleSections(ctx, user._id)).filter(s => s.archivedAt === undefined);
  },
});

export const update = mutation({
  returns: v.null(),
  args: {
    id: v.id("sections"),
    title: v.optional(v.string()),
    gradient: v.optional(v.string()),
    permittedAbsences: v.optional(v.number()),
    clearPermittedAbsences: v.optional(v.boolean()),
    permittedAbsencesMode: v.optional(v.union(v.literal("policy"), v.literal("custom"))),
    policyTimesPerWeek: v.optional(v.number()),
    policyDuration: v.optional(v.union(v.literal("semester"), v.literal("8week"))),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    const { id, ...updates } = args;
    const section = await ctx.db.get(id);
    if (!section || !(await teacherCanAccessSection(ctx, id, user._id))) throw new Error("Forbidden");
    const safe: {
      title?: string;
      gradient?: string;
      permittedAbsences?: number;
      permittedAbsencesMode?: "policy" | "custom";
      policyTimesPerWeek?: number;
      policyDuration?: "semester" | "8week";
    } = {};
    if (updates.title !== undefined) {
      const t = (updates.title || "").trim();
      if (t.length === 0 || t.length > 200) throw new Error("Title must be 1-200 chars");
      safe.title = t;
    }
    if (updates.gradient !== undefined) {
      const g = (updates.gradient || "").trim();
      if (g.length === 0 || g.length > 100) throw new Error("Invalid gradient");
      safe.gradient = g;
    }
    if (updates.permittedAbsences !== undefined) {
      const n = Number(updates.permittedAbsences);
      if (!Number.isFinite(n) || n < 0 || n > 60) throw new Error("Permitted absences must be 0-60");
      safe.permittedAbsences = Math.floor(n);
    }
    if (updates.permittedAbsencesMode !== undefined) {
      safe.permittedAbsencesMode = updates.permittedAbsencesMode;
    }
    if (updates.policyTimesPerWeek !== undefined) {
      const n = Number(updates.policyTimesPerWeek);
      if (!Number.isFinite(n) || n < 1 || n > 3) throw new Error("policyTimesPerWeek must be 1, 2, or 3");
      safe.policyTimesPerWeek = Math.floor(n);
    }
    if (updates.policyDuration !== undefined) {
      safe.policyDuration = updates.policyDuration;
    }
    // If explicitly clearing permitted absences, unset the optional field
    if (args.clearPermittedAbsences) {
      const patch = {
        ...safe,
        permittedAbsences: undefined,
        permittedAbsencesMode: undefined,
        policyTimesPerWeek: undefined,
        policyDuration: undefined,
      };
      return await ctx.db.patch(id, patch);
    }
    return await ctx.db.patch(id, safe);
  },
});

export const deleteSection = mutation({
  args: { id: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    throw new Error("Course deletion is no longer available. Archive the course instead.");
  },
});

export const setArchived = mutation({
  args: { id: v.id("sections"), archived: v.boolean(), demoUserEmail: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    const section = await ctx.db.get(args.id);
    if (!section || !(await teacherCanAccessSection(ctx, args.id, user._id))) throw new Error("Forbidden");
    if ((section.archivedAt !== undefined) === args.archived) return null;
    const now = Date.now();
    await ctx.db.patch(args.id, { archivedAt: args.archived ? now : undefined });
    if (args.archived) {
      // End live sessions without rewriting the roster or historical attendance.
      const codes = await ctx.db.query("activeAttendanceCodes").withIndex("by_section", q => q.eq("sectionId", args.id)).take(100);
      if (codes.length === 100) throw new Error("Too many active codes. Contact support to archive this course.");
      for (const code of codes) await ctx.db.delete(code._id);
      for (const table of ["wordCloudSessions", "pollSessions", "biblePassageSessions"] as const) {
        const sessions = await ctx.db.query(table).withIndex("by_section_active", q => q.eq("sectionId", args.id).eq("closedAt", undefined)).take(100);
        if (sessions.length === 100) throw new Error("Too many active activities. Contact support to archive this course.");
        for (const session of sessions) await ctx.db.patch(session._id, { closedAt: now });
      }
    }
    return null;
  },
});

export const getByIds = query({
  returns: v.array(rv.sectionDoc),
  args: { ids: v.array(v.id("sections")), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    const docs = (await Promise.all(args.ids.map((id) => ctx.db.get(id)))).filter(s => user.role === "TEACHER" || s?.archivedAt === undefined);
    const sections = docs.filter(Boolean) as Doc<"sections">[];
    if (user.role === "TEACHER") {
      const allowed = new Set<Id<'sections'>>();
      await Promise.all(sections.map(async (s) => {
        if (await teacherCanAccessSection(ctx, s._id, user._id)) {
          allowed.add(s._id);
        }
      }));
      return sections.filter((s) => allowed.has(s._id));
    }
    // Student: return only sections where the student is enrolled
    const enrollments = await takeRequired(ctx.db
      .query("enrollments")
      .withIndex("by_student_removedAt", (q) =>
        q.eq("studentId", user._id).eq("removedAt", undefined)
      ), MAX_USER_COURSES, "Student sections");
    const allowed = new Set(enrollments.map((e) => e.sectionId));
    return sections.filter((s) => allowed.has(s._id));
  },
});

// Return section details including instructor info for authorized student
export const getDetailsByIds = query({
  returns: rv.sectionDetails,
  args: { ids: v.array(v.id("sections")), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    const docs = (await Promise.all(args.ids.map((id) => ctx.db.get(id)))).filter(s => user.role === "TEACHER" || s?.archivedAt === undefined);
    const sections = (docs.filter(Boolean) as Array<{
      _id: Id<'sections'>;
      title: string;
      gradient?: string;
      teacherId: Id<'users'>;
      permittedAbsences?: number | null;
    }>);

    if (user.role === "TEACHER") {
      // Teachers can view sections they own or co-instruct
      const own = [];
      for (const s of sections) {
        if (await teacherCanAccessSection(ctx, s._id, user._id)) own.push(s);
      }
      const teacher = await ctx.db.get(user._id as Id<'users'>);
      return own.map((s) => ({
        id: s._id,
        title: s.title,
        gradient: s.gradient ?? "gradient-1",
        permittedAbsences: s.permittedAbsences ?? null,
        teacher: teacher
          ? { id: teacher._id as Id<'users'>, firstName: teacher.firstName as string, lastName: teacher.lastName as string, email: teacher.email as string }
          : { id: user._id, firstName: "", lastName: "", email: "" },
      }));
    }

    // Student: return only sections where the student is enrolled
    const enrollments = await takeRequired(ctx.db
      .query("enrollments")
      .withIndex("by_student_removedAt", (q) =>
        q.eq("studentId", user._id).eq("removedAt", undefined)
      ), MAX_USER_COURSES, "Student sections");
    const allowed = new Set(enrollments.map((e) => e.sectionId));
    const filtered = sections.filter((s) => allowed.has(s._id));
    // Fetch instructor docs
    const teacherIds = Array.from(new Set(filtered.map((s) => s.teacherId)));
    const teacherDocs = await Promise.all(teacherIds.map((id) => ctx.db.get(id)));
    const teacherById = new Map<Id<'users'>, { firstName: string; lastName: string; email: string }>();
    for (const t of teacherDocs) {
      if (!t) continue;
      teacherById.set(t._id as Id<'users'>, {
        firstName: (t.firstName as string) || "",
        lastName: (t.lastName as string) || "",
        email: (t.email as string) || "",
      });
    }

    return filtered.map((s) => ({
      id: s._id,
      title: s.title,
      gradient: s.gradient ?? "gradient-1",
      permittedAbsences: s.permittedAbsences ?? null,
      teacher: {
        id: s.teacherId,
        firstName: teacherById.get(s.teacherId)?.firstName || "",
        lastName: teacherById.get(s.teacherId)?.lastName || "",
        email: teacherById.get(s.teacherId)?.email || "",
      },
    }));
  },
});

export const getInstructors = query({
  returns: rv.sectionInstructors,
  args: { sectionId: v.id("sections"), demoUserEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    const section = await ctx.db.get(args.sectionId);
    if (!section) throw new Error("Forbidden");
    const coInstructors = await takeRequired(ctx.db
      .query("sectionInstructors")
      .withIndex("by_section_removedAt", (q) =>
        q.eq("sectionId", args.sectionId).eq("removedAt", undefined)
      ), MAX_SECTION_INSTRUCTORS, "Section instructors");

    const instructorIds = Array.from(
      new Set([
        section.teacherId,
        ...coInstructors.map((row) => row.instructorId),
      ])
    );
    const docs = await Promise.all(instructorIds.map((id) => ctx.db.get(id)));
    const teacherDocs = docs.filter(Boolean) as Array<NonNullable<(typeof docs)[number]>>;
    return teacherDocs.map((doc) => ({
        id: doc._id,
        firstName: doc.firstName,
        lastName: doc.lastName,
        email: doc.email,
        isPrimary: doc._id === section.teacherId,
      }));
  },
});

export const addInstructor = mutation({
  returns: v.object({ ok: v.literal(true), alreadyPrimary: v.optional(v.literal(true)), instructorId: v.optional(v.id("users")), id: v.optional(v.id("sectionInstructors")) }),
  args: {
    sectionId: v.id("sections"),
    instructorId: v.id("users"),
    source: v.optional(v.union(v.literal("manual"), v.literal("canvas"))),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    requireManualManagement();
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    const section = await ctx.db.get(args.sectionId);
    if (!section) throw new Error("Forbidden");
    if (section.source === "canvas") throw new Error("Manage this course roster in Canvas.");
    if (section.teacherId === args.instructorId) {
      return { ok: true as const, alreadyPrimary: true as const };
    }
    const instructor = await ctx.db.get(args.instructorId);
    if (!instructor || instructor.role !== "TEACHER") throw new Error("Instructor must be a teacher");
    const existing = await ctx.db
      .query("sectionInstructors")
      .withIndex("by_section_instructor", (q) =>
        q.eq("sectionId", args.sectionId).eq("instructorId", args.instructorId)
      )
      .first();
    if (existing) {
      if (existing.removedAt !== undefined) {
        await ctx.db.patch(existing._id, {
          removedAt: undefined,
          source: args.source ?? existing.source ?? "manual",
        });
      }
      return { ok: true as const, instructorId: existing.instructorId };
    }
    const id = await ctx.db.insert("sectionInstructors", {
      sectionId: args.sectionId,
      instructorId: args.instructorId,
      createdAt: Date.now(),
      source: args.source ?? "manual",
    });
    return { ok: true as const, instructorId: args.instructorId, id };
  },
});

export const removeInstructor = mutation({
  returns: v.object({ ok: v.literal(true) }),
  args: {
    sectionId: v.id("sections"),
    instructorId: v.id("users"),
    demoUserEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx, args.demoUserEmail);
    if (user.role !== "TEACHER") throw new Error("Forbidden");
    requireManualManagement();
    await requireTeacherOwnsSection(ctx, args.sectionId, user._id);
    const section = await ctx.db.get(args.sectionId);
    if (!section) throw new Error("Forbidden");
    if (section.source === "canvas") throw new Error("Manage this course roster in Canvas.");
    if (section.teacherId === args.instructorId) {
      throw new Error("Cannot remove the primary instructor");
    }
    const existing = await ctx.db
      .query("sectionInstructors")
      .withIndex("by_section_instructor", (q) =>
        q.eq("sectionId", args.sectionId).eq("instructorId", args.instructorId)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { removedAt: Date.now() });
    }
    return { ok: true as const };
  },
});
