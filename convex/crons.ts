import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "prune expired attendance code lookups",
  { hours: 1 },
  internal.functions.attendance.pruneExpiredAttendanceCodeLookups,
  {}
);

export default crons;
