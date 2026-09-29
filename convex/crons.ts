import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "prune expired attendance code lookups",
  { hours: 1 },
  internal.functions.attendance.pruneExpiredAttendanceCodeLookups,
  {}
);

// 08:17 UTC is 03:17 EST or 04:17 EDT. Only the public demo enables this job.
crons.daily(
  "reset public demo overnight",
  { hourUTC: 8, minuteUTC: 17 },
  internal.functions.demo.resetDemoDataNightly,
  {}
);

export default crons;
