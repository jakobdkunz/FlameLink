/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as crons from "../crons.js";
import type * as functions__activities from "../functions/_activities.js";
import type * as functions__attendanceAggregates from "../functions/_attendanceAggregates.js";
import type * as functions__attendanceCore from "../functions/_attendanceCore.js";
import type * as functions__attendanceSummaries from "../functions/_attendanceSummaries.js";
import type * as functions__auth from "../functions/_auth.js";
import type * as functions__bounded from "../functions/_bounded.js";
import type * as functions__canvasAuth from "../functions/_canvasAuth.js";
import type * as functions__export from "../functions/_export.js";
import type * as functions__historyRoster from "../functions/_historyRoster.js";
import type * as functions__identity from "../functions/_identity.js";
import type * as functions__identityPolicy from "../functions/_identityPolicy.js";
import type * as functions__manualAttendance from "../functions/_manualAttendance.js";
import type * as functions__rateLimit from "../functions/_rateLimit.js";
import type * as functions__returnValidators from "../functions/_returnValidators.js";
import type * as functions__roster from "../functions/_roster.js";
import type * as functions__tz from "../functions/_tz.js";
import type * as functions_attendance from "../functions/attendance.js";
import type * as functions_auth from "../functions/auth.js";
import type * as functions_bible from "../functions/bible.js";
import type * as functions_canvas from "../functions/canvas.js";
import type * as functions_demo from "../functions/demo.js";
import type * as functions_enrollments from "../functions/enrollments.js";
import type * as functions_history from "../functions/history.js";
import type * as functions_identityPolicy from "../functions/identityPolicy.js";
import type * as functions_migrations from "../functions/migrations.js";
import type * as functions_polls from "../functions/polls.js";
import type * as functions_sections from "../functions/sections.js";
import type * as functions_seed from "../functions/seed.js";
import type * as functions_students from "../functions/students.js";
import type * as functions_users from "../functions/users.js";
import type * as functions_wordcloud from "../functions/wordcloud.js";
import type * as functions_workos from "../functions/workos.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  "functions/_activities": typeof functions__activities;
  "functions/_attendanceAggregates": typeof functions__attendanceAggregates;
  "functions/_attendanceCore": typeof functions__attendanceCore;
  "functions/_attendanceSummaries": typeof functions__attendanceSummaries;
  "functions/_auth": typeof functions__auth;
  "functions/_bounded": typeof functions__bounded;
  "functions/_canvasAuth": typeof functions__canvasAuth;
  "functions/_export": typeof functions__export;
  "functions/_historyRoster": typeof functions__historyRoster;
  "functions/_identity": typeof functions__identity;
  "functions/_identityPolicy": typeof functions__identityPolicy;
  "functions/_manualAttendance": typeof functions__manualAttendance;
  "functions/_rateLimit": typeof functions__rateLimit;
  "functions/_returnValidators": typeof functions__returnValidators;
  "functions/_roster": typeof functions__roster;
  "functions/_tz": typeof functions__tz;
  "functions/attendance": typeof functions_attendance;
  "functions/auth": typeof functions_auth;
  "functions/bible": typeof functions_bible;
  "functions/canvas": typeof functions_canvas;
  "functions/demo": typeof functions_demo;
  "functions/enrollments": typeof functions_enrollments;
  "functions/history": typeof functions_history;
  "functions/identityPolicy": typeof functions_identityPolicy;
  "functions/migrations": typeof functions_migrations;
  "functions/polls": typeof functions_polls;
  "functions/sections": typeof functions_sections;
  "functions/seed": typeof functions_seed;
  "functions/students": typeof functions_students;
  "functions/users": typeof functions_users;
  "functions/wordcloud": typeof functions_wordcloud;
  "functions/workos": typeof functions_workos;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
