# Convex query-bound audit

Production code under `convex/functions` has no `.collect()` calls. The architecture check rejects new ones. A query that needs every matching row now either pages through the data or uses `takeRequired`, which reads at most one row beyond an explicit limit and raises an error rather than returning an incomplete result.

## Paginated workflows

- Standalone and Canvas attendance exports share a 20-enrollment page reader. Each call returns class days, enrollment windows, and raw attendance/manual-change facts for that page. Both browsers apply the shared status rule and assemble the CSV locally. The complete CSV no longer passes through one Convex response, and Canvas no longer calculates every status cell on the server.
- The general teacher-only user directory is paginated at at most 100 users per call. The standalone roster editor no longer reads that institution-wide directory; it queries only students enrolled in its section.

## Complete reads kept within one call

Some operations require a complete set for a correct answer or an atomic mutation. `takeRequired` keeps that contract explicit. The limits cover the expected 1,000-student course and 45 active attendance days, but they are application limits rather than general Convex limits.

| Data | Checked maximum | Why it stays in one call |
| --- | ---: | --- |
| Course enrollment rows, including removed memberships | 5,000 | Roster reconciliation, history search, and some attendance counter repairs need all memberships. |
| Active or historical courses for one student | 500 | Student section and activity views combine all of that student's courses. |
| Owned or co-instructed courses for one teacher | 1,000 each | Existing authorization and dashboard helpers build a complete accessible-course set. |
| Instructors for a section | 100 | The course instructor list and Canvas roster sync are complete snapshots. |
| Attendance or manual-change rows for one class day | 5,000 each | Day views and counter repairs need the complete day. |
| Word-cloud answers for one session | 25,000 | Result queries count words across up to 25 answers from each of 1,000 students; the raw-answer view also returns the complete set. |
| Poll answers for one session | 5,000 | Result queries count options across the session. |
| Active-code rows for one section | 100 | Legacy duplicate cleanup archives every current code atomically. |

The export reader separately caps each student's attendance and manual-change facts at 200 rows per type per section. That supports 45 days with room for historical records. An export that exceeds this limit fails explicitly instead of producing a partial CSV. The same applies to any complete read above its listed maximum.

If the product needs larger courses, longer section histories, or sessions beyond these bounds, the next changes are targeted: page roster/search and raw-answer views, make Canvas roster sync incremental, and maintain poll/word-cloud result counters on writes. Those changes alter API or write-time behavior and should be done alongside their consumers rather than by silently truncating reads.
