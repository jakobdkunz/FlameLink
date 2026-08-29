import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "prune expired attendance code lookups",
  { hours: 1 },
  internal.functions.attendance.pruneExpiredAttendanceCodeLookups,
  {}
);

crons.interval(
  "finalize ended class day absence totals",
  { hours: 1 },
  internal.functions.attendance.finalizeEndedClassDayAbsenceTotals,
  { limit: 50 }
);

export default crons;
