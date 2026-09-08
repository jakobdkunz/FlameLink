import type { FunctionArgs, FunctionReturnType, ApiFromModules } from 'convex/server';
import { api } from '../convex/_generated/api';
import type { updateStudent } from '../convex/functions/enrollments';
import type { Id } from '../convex/_generated/dataModel';

type NotAny<T> = 0 extends (1 & T) ? false : true;
type Assert<T extends true> = T;

declare const sectionId: Id<'sections'>;
declare const studentId: Id<'users'>;
type RosterApi = ApiFromModules<{ roster: { updateStudent: typeof updateStudent } }>;
declare function edit(args: FunctionArgs<RosterApi['roster']['updateStudent']>): void;

edit({ sectionId, studentId, firstName: 'Test', lastName: 'Student', email: 'test@example.com' });
// @ts-expect-error Course scope is required, even when a student ID is known.
edit({ studentId, firstName: 'Test', lastName: 'Student', email: 'test@example.com' });
// @ts-expect-error A user ID cannot be substituted for a section ID.
edit({ sectionId: studentId, studentId, firstName: 'Test', lastName: 'Student', email: 'test@example.com' });

export type TypedRosterArgs = Assert<NotAny<FunctionArgs<typeof api.functions.enrollments.updateStudent>>>;
export type TypedRosterResult = Assert<NotAny<FunctionReturnType<typeof api.functions.enrollments.addStudent>>>;
export type TypedHistory = Assert<NotAny<FunctionReturnType<typeof api.functions.history.getSectionHistory>>>;
