# Attendance integrity rollout

## Status (2026-09-04)

| Deployment | Audit | Enforcement |
| --- | --- | --- |
| `fabulous-peccary-560` (mobile auth development) | Repaired legacy course IDs. Archived 2 attendance records and 2 manual changes referencing deleted class days. | Course IDs required. |
| `effervescent-lyrebird-276` (main development / local Canvas) | 1,051 attendance records and 286 manual changes; no missing IDs, mismatches, or orphans. | Course IDs required. |
| `careful-cheetah-951` (production) | Repaired 374 attendance records and 342 manual changes; archived 4 orphaned facts. Compared snapshots to verify every original status/document was preserved in its live or archived record. | Course IDs and section/summary metadata required. |
| `acoustic-corgi-662` (public demo) | Repaired 1,044 attendance records and 282 manual changes across 8 courses. No orphans; snapshot comparison verified all statuses were preserved. Demo student history totals match the complete timeline. | Course IDs and section/summary metadata required; demo mode retained. |

Private snapshot backups for the three accessible deployments are stored outside
the repository at `/Users/jdk0248/.codex/backups/flamelink/2026-09-04/`.

## Completed production rollout

The owner confirmed that slideshow and points features were intentionally removed
and authorized deploying this checkout to production. The backend was deployed in
two stages: compatible optional fields, then data migration, then required fields.
Production snapshots before and after the migration are stored alongside the
earlier audits. Existing course deletion behavior was deliberately not changed.

The public demo was subsequently migrated using the same two-stage rollout.
It belongs to a different Convex project: select it explicitly with
`CONVEX_DEPLOYMENT=prod:acoustic-corgi-662`. For data/export/run commands also
pass `--deployment-name acoustic-corgi-662` to avoid selecting that project's
separate development deployment. Backups are `acoustic-demo-before.zip` and
`acoustic-demo-after.zip` in the directory above.

Both development deployments received the same required-field enforcement.
Section source, active enrollment count, and attendance summary revision are now
required; demo/seed and regular/Canvas course writers initialize them. Cached
summary date/revision are also required. Legacy unverifiable cache rows are
discarded rather than assigned fabricated metadata; totals rebuild on demand.

## Applying to another legacy deployment

Review its deployed features before changing code. Do not remove unrelated
functions without explicit approval. The migration must run before requiring
fields on a deployment that still contains older data.

1. Make every attendance/manual-change writer populate the course ID from its
   validated class day. Initially keep the schema field optional.
2. Deploy the archive table and internal `backfillAttendanceSectionIds` migration
   with that compatible backend. Take a fresh snapshot before executing it.
3. Run the migration with `quarantineOrphans: true` only after reviewing orphan
   records. It processes bounded pages, repairs missing/mismatched IDs, invalidates
   cached teacher totals, and archives unresolvable documents before deletion.
4. Run `backfillRequiredSectionMetadata` and
   `discardLegacyAttendanceSummaryCache`. The former recalculates enrollment
   counts one course per transaction; the latter only deletes unverifiable caches.
5. Verify every page completed successfully and no live facts are missing their
   course ID or referencing missing parents. Compare complete timelines with totals.
6. Only then require the course-ID and metadata fields and deploy. Convex schema
   validation is the final gate; do not bypass validation.

The archive has no public reader/writer. It preserves the full original document,
including its ID and timestamps, rather than inventing a course or discarding it.
The migration is internal and manually initiated, not a recurring cron job.

Regression coverage: `tests/attendance-history-integrity.test.ts` reproduces the
legacy 8-versus-2 mismatch, verifies repair and cache invalidation, checks manual
overrides, and asserts that both course-ID schema fields remain required.
