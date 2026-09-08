# Automated checks

Run `pnpm check` before handing off changes. It runs architecture checks, backend
and application typechecks, lint checks, and tests. No browser, deployed database, or login is
needed. These checks run locally; no GitHub CI workflow is configured.

## New or changed operations

- Declare each Convex operation's access policy in `checks/api-access.json`.
- Use awaited authorization helpers and typed arguments/return validators.
- Add behavior tests for the allowed role, wrong role, and wrong course where applicable.
- Review policy changes alongside implementation changes, not as a way to silence failures.

The generic access suite creates valid records and checks public endpoints without
authentication with demo bypasses disabled. Explicitly delegated Bible actions are
excluded from that generic suite; their internal authorization still needs targeted
coverage. This suite does not prove all authenticated role combinations are safe.

The source check catches missing classifications and changed guard calls/arguments.
It cannot prove control flow, that a guard ran before a read, or that a helper itself
is correct. Behavioral tests remain essential.

## Legacy code

Existing `any`, empty catches, and typecheck suppressions are fingerprinted in
`checks/legacy-patterns.json`. New occurrences fail. Existing missing validators
are listed separately in `checks/legacy-validators.json`. Do not regenerate these
baselines to make a change pass; reduce them when repairing the corresponding debt.
