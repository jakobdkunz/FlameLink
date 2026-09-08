# Convex `.collect()` audit

This audit covers non-generated code in `convex/functions`. A `.collect()` is risky when its indexed result can grow without a product-level bound, because Convex reads the entire result into one function invocation.

The straightforward cases have been changed:

- Identity lookup now uses a compound index to find at most two distinct owners, and user lookups use `.take(2)`.
- Activity rate limiting now uses indexed lookups for the current window and any active block.
- Attendance-code collision checks use an expiry-aware index and `.first()`.
- Attendance counter reads are capped at the fixed 32-shard invariant.
- The development rate-limit reset updates only the bucket that the check-in path reads.
- Active enrollment and co-instructor queries now use `removedAt` indexes instead of loading historical rows and filtering them in memory.

There are 32 remaining `.collect()` call sites. They do not have a safe local replacement because the current behavior needs the complete result. Truncating any of these with `.take()` would silently omit data.

| File | Calls | Why the full result is used | Appropriate larger change |
| --- | ---: | --- | --- |
| `users.ts` | 2 | Returns the complete teacher/student directory for a role. | Paginate the endpoint and its consumers. |
| `enrollments.ts` | 2 | Returns complete section rosters or all of one student's memberships. | Paginate the public APIs; preserve the optional removed-membership view. |
| `students.ts` | 1 | Finds activities across every active section for a student. | Add a direct activity feed/index or paginate section traversal. |
| `_auth.ts` | 2 | Builds the complete set of sections a teacher owns or co-instructs. | Change callers to authorize or page sections individually. |
| `sections.ts` | 3 | Resolves all active student memberships or all section instructors. | Paginate section lists and instructor lists. |
| `canvas.ts` | 5 | Builds an instructor snapshot, fully reconciles Canvas rosters, and aggregates all activity answers. | Make roster sync incremental/paginated; store activity aggregates. |
| `history.ts` | 4 | Builds consolidated student history and complete section exports. | Page database reads rather than only slicing results after loading them, or run exports as batched jobs. |
| `_historyRoster.ts` | 2 | Builds a complete roster map for history search and exports. | Add indexed search/pagination or a maintained roster projection. |
| `attendance.ts` | 2 | Returns all attendance and manual-change rows for a class day. | Paginate a combined class-day view. |
| `wordcloud.ts` | 2 | Computes complete word counts and returns raw answers. | Maintain counts as answers are written; paginate the raw-answer view. |
| `polls.ts` | 1 | Computes complete option totals. | Maintain per-option counters as answers are written. |
| `_attendanceAggregates.ts` | 5 | Rebuilds or falls back from counters using every active enrollment and present record. | Finish counter backfill, then move rebuilds to bounded batches. |
| `_attendanceCore.ts` | 1 | Deletes every stale active-code row for a section so duplicate legacy rows self-heal. | Enforce one active code per section, clean existing duplicates, then use `.first()`. |

The activity-result and history/export groups are the most likely to hit Convex limits as classes and history grow. The section lists and per-class-day attendance reads are lower risk, but they still need pagination before the product supports unusually large institutions or rosters.
