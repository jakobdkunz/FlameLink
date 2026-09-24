# Convex query-bound audit

Production code under `convex/functions` has no `.collect()` calls. The architecture check rejects new ones. A query that needs every matching row now either pages through the data or uses `takeRequired`, which reads at most one row beyond an explicit limit and raises an error rather than returning an incomplete result.

## Paginated workflows

- Standalone and Canvas attendance exports share a 20-enrollment page reader. Each call returns class days, enrollment windows, and the first bounded page of attendance/manual-change facts for each student. If a student has a longer history, the browser fetches additional fact pages before writing that CSV row. Both browsers apply the shared status rule and assemble the CSV locally. The complete CSV never passes through one Convex response.
- Canvas roster sync upserts 50 members per mutation and reconciles 100 existing enrollments per mutation, rather than processing the entire Canvas roster in one transaction.
- The general teacher-only user directory is paginated at at most 100 users per call. The standalone roster editor no longer reads that institution-wide directory; it queries only students enrolled in its section.

## Complete reads kept within one call

Some operations require a complete set for a correct answer or an atomic mutation. `takeRequired` keeps that contract explicit. The limits cover the expected 1,000-student course and 45 active attendance days, but they are application limits rather than general Convex limits.

| Data | Checked maximum | Why it stays in one call |
| --- | ---: | --- |
| Course enrollment rows, including removed memberships | 5,000 | History search and some attendance counter repairs need all memberships. Canvas roster reconciliation is paginated. |
| Active or historical courses for one student | 500 | Student section and activity views combine all of that student's courses. |
| Owned or co-instructed courses for one teacher | 1,000 each | Existing authorization and dashboard helpers build a complete accessible-course set. |
| Instructors for a section | 100 | The course instructor list and Canvas roster sync are complete snapshots. |
| Attendance or manual-change rows for one class day | 5,000 each | Day views and counter repairs need the complete day. |
| Word-cloud answers for one session | 25,000 | Result queries count words across up to 25 answers from each of 1,000 students; the raw-answer view also returns the complete set. |
| Poll answers for one session | 5,000 | Result queries count options across the session. |
| Active-code rows for one section | 100 | Legacy duplicate cleanup archives every current code atomically. |

The export reader fetches each student's attendance and manual-change facts in pages of 200 per type. There is no 200-record export cutoff. If any page fails, the browser stops before downloading a partial CSV. Complete reads above their listed maximum still fail explicitly.

If the product needs larger courses, longer section histories, or sessions beyond these bounds, the next changes are targeted: page roster/search and raw-answer views, and maintain poll/word-cloud result counters on writes. Those changes alter API or write-time behavior and should be done alongside their consumers rather than by silently truncating reads.
