import { expect, it } from 'vitest';
import { analyzeSource, checkArchitecture } from '../scripts/architecture-check.mjs';

const file = 'convex/functions/example.ts';
const source = `export const read = query({args: {}, returns: v.null(), handler: async ctx => { await requireTeacher(ctx); return null; }});`;
const policy = {
  'functions/example:read': {
    kind: 'query', access: 'teacher', reason: 'Teacher only',
    guards: ['requireTeacher(ctx)'], tests: ['tests/api-access.test.ts'],
  },
};

it('requires every new operation to declare an access policy', () => {
  expect(checkArchitecture(analyzeSource(file, source), [], {})).toEqual(expect.arrayContaining([expect.stringContaining('classify this operation')]));
});

it.each([
  source.replace('await requireTeacher(ctx);', ''),
  source.replace('await requireTeacher(ctx);', 'requireTeacher(ctx);'),
  source.replace('requireTeacher(ctx)', 'requireTeacher(other)'),
])('detects removed, unawaited, and changed guards', changed => {
  expect(checkArchitecture(analyzeSource(file, changed), [], policy)).toEqual(expect.arrayContaining([expect.stringContaining('authorization calls')]));
});

it('accepts the declared guard and validators', () => {
  expect(checkArchitecture(analyzeSource(file, source), [], policy)).toEqual([]);
});

it('does not allow a new endpoint to claim a legacy validator exemption', () => {
  const policies = { 'functions/example:read': { ...policy['functions/example:read'], legacyValidators: true } };
  expect(checkArchitecture(analyzeSource(file, source.replace('returns: v.null(),', '')), [], policies)).toEqual(expect.arrayContaining([expect.stringContaining('cannot claim')]));
});

it('flags untyped code and empty error handlers, but not words in strings', () => {
  const findings = analyzeSource('apps/example.ts', 'let x: any; work().catch(() => {}); const label = "any";').findings;
  expect(findings.map(f => f.rule)).toEqual(['explicit-any', 'empty-catch']);
});

it('rejects unbounded Convex collect calls', () => {
  const actual = analyzeSource(file, 'export const rows = async ctx => ctx.db.query("users").collect();');
  expect(actual.findings.map(f => f.rule)).toContain('unbounded-collect');
  expect(checkArchitecture(actual, [], {})).toEqual(expect.arrayContaining([expect.stringContaining('unbounded .collect()')]));
});

it('a baseline exemption does not allow another copy of the same problem', () => {
  const actual = analyzeSource('apps/example.ts', 'let x: any;');
  const finding = actual.findings[0];
  const baseline = [{ key: [finding.file, finding.rule, finding.fingerprint].join(':'), count: 1 }];
  expect(checkArchitecture(actual, baseline, {})).toEqual([]);
  expect(checkArchitecture({ ...actual, findings: [...actual.findings, finding] }, baseline, {})).toHaveLength(1);
});
