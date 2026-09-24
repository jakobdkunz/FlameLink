import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registrations = new Set(['query', 'mutation', 'action', 'internalQuery', 'internalMutation', 'internalAction', 'httpAction']);
const printer = ts.createPrinter({ removeComments: true });
const print = (node, source) => printer.printNode(ts.EmitHint.Unspecified, node, source).replace(/\s+/g, ' ').trim();
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 20);

export function analyzeSource(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const aliases = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    for (const binding of statement.importClause?.namedBindings?.elements ?? []) {
      aliases.set(binding.name.text, binding.propertyName?.text ?? binding.name.text);
    }
  }
  const findings = [];
  const operations = {};
  function owner(node) {
    for (let p = node.parent; p; p = p.parent) {
      if ((ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p) || ts.isMethodDeclaration(p)) && p.name) return p.name.getText(source);
    }
    return '<module>';
  }
  function finding(rule, node) {
    const fingerprint = hash(owner(node) + ':' + print(node.parent ?? node, source));
    findings.push({ file, rule, fingerprint, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
  }
  function walk(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) finding('explicit-any', node);
    if (ts.isIdentifier(node) && node.text === 'anyApi') finding('untyped-api', node);
    if (file.startsWith('convex/functions/') && ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'collect') {
      finding('unbounded-collect', node);
    }
    if (ts.isCatchClause(node) && node.block.statements.length === 0) finding('empty-catch', node);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'catch') {
      const callback = node.arguments[0];
      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
          ts.isBlock(callback.body) && callback.body.statements.length === 0) finding('empty-catch', node);
    }
    if (file.startsWith('convex/') && ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer)) {
      const call = node.initializer;
      const kind = aliases.get(call.expression.getText(source)) ?? call.expression.getText(source);
      if (registrations.has(kind)) {
        const guards = [];
        function guardWalk(child) {
          if (ts.isAwaitExpression(child) && ts.isCallExpression(child.expression)) {
            const expression = child.expression.expression.getText(source);
            if (/^(require|verify|assert)/.test(expression) || expression === 'ctx.auth.getUserIdentity') guards.push(print(child.expression, source));
          }
          ts.forEachChild(child, guardWalk);
        }
        guardWalk(call);
        const options = call.arguments[0];
        const properties = options && ts.isObjectLiteralExpression(options) ? options.properties.map(p => p.name?.getText(source)) : [];
        operations[file.replace(/^convex\//, '').replace(/\.tsx?$/, '') + ':' + node.name.getText(source)] = {
          kind, guards: [...new Set(guards)].sort(), hasArgs: properties.includes('args'), hasReturns: properties.includes('returns'),
        };
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(source);
  for (const match of text.matchAll(/@ts-(ignore|nocheck)\b/g)) {
    findings.push({ file, rule: 'typecheck-suppression', fingerprint: hash(match[0]), line: source.getLineAndCharacterOfPosition(match.index).line + 1 });
  }
  return { findings, operations };
}

export function inspectRepository(directory = root) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: directory, encoding: 'utf8' }).trim().split('\n');
  const findings = [];
  const operations = {};
  for (const file of new Set(files)) {
    if (!/^(apps|packages|convex)\//.test(file) || !/\.tsx?$/.test(file) ||
        /(^|\/)(_generated|node_modules|dist|build|tests|\.next[^/]*)\//.test(file) ||
        /\.(test|spec|d)\.tsx?$/.test(file) || !fs.existsSync(path.join(directory, file))) continue;
    const result = analyzeSource(file, fs.readFileSync(path.join(directory, file), 'utf8'));
    findings.push(...result.findings);
    Object.assign(operations, result.operations);
  }
  return { findings, operations };
}

export function checkArchitecture(actual, baseline, policies, legacyValidators = []) {
  const failures = [];
  const allowances = new Map(baseline.map(entry => [entry.key, entry.count]));
  const seen = new Map();
  for (const finding of actual.findings) {
    const key = [finding.file, finding.rule, finding.fingerprint].join(':');
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > (allowances.get(key) ?? 0)) failures.push(
      finding.rule === 'unbounded-collect'
        ? `${finding.file}:${finding.line}: new unbounded .collect(); use pagination or an explicit checked bound.`
        : `${finding.file}:${finding.line}: new ${finding.rule}. Use typed APIs and handle errors explicitly.`
    );
  }
  for (const [name, operation] of Object.entries(actual.operations)) {
    const policy = policies[name];
    if (!policy) {
      failures.push(`${name}: classify this operation in checks/api-access.json and supply its access tests.`);
      continue;
    }
    if (policy.kind !== operation.kind) failures.push(`${name}: registration visibility/type changed; review its access policy.`);
    if (JSON.stringify(operation.guards) !== JSON.stringify(policy.guards)) failures.push(`${name}: authorization calls or their arguments changed; review access policy and tests.`);
    if (!['course', 'teacher', 'student', 'canvas', 'identity', 'internal', 'public', 'disabled', 'delegated', 'development', 'demo'].includes(policy.access) || !policy.reason?.trim()) failures.push(`${name}: access classification and rationale are required.`);
    if (!operation.kind.startsWith('internal') && !['public', 'disabled', 'delegated', 'development', 'demo'].includes(policy.access) && operation.guards.length === 0) failures.push(`${name}: protected operation has no awaited authorization guard.`);
    if (policy.legacyValidators && !legacyValidators.includes(name)) failures.push(`${name}: new operations cannot claim a legacy validator exemption.`);
    if ((!policy.legacyValidators || !legacyValidators.includes(name)) && (!operation.hasArgs || !operation.hasReturns)) failures.push(`${name}: new operations require args and returns validators.`);
    if (!Array.isArray(policy.tests) || policy.tests.length === 0) failures.push(`${name}: name an executable access-test file.`);
    for (const test of policy.tests ?? []) {
      if (!fs.existsSync(path.join(root, test)) || !/\.(test|spec)\.tsx?$/.test(test)) failures.push(`${name}: missing test file ${test}.`);
    }
  }
  for (const name of Object.keys(policies)) {
    if (!actual.operations[name]) failures.push(`${name}: operation removed; remove/review its stale access policy.`);
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const actual = inspectRepository();
  const baseline = JSON.parse(fs.readFileSync(path.join(root, 'checks/legacy-patterns.json'), 'utf8'));
  const policies = JSON.parse(fs.readFileSync(path.join(root, 'checks/api-access.json'), 'utf8'));
  const legacyValidators = JSON.parse(fs.readFileSync(path.join(root, 'checks/legacy-validators.json'), 'utf8'));
  const failures = checkArchitecture(actual, baseline, policies, legacyValidators);
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else console.log(`Architecture checks passed (${Object.keys(actual.operations).length} classified operations).`);
}
