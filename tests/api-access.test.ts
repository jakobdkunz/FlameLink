import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import policies from '../checks/api-access.json';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
afterEach(() => vi.unstubAllEnvs());

type ValidatorNode = {
  type: string;
  tableName?: string;
  value?: unknown;
};
type ValidatorField = { optional: boolean; fieldType: ValidatorNode };

function validatorNode(value: unknown): ValidatorNode {
  return value as ValidatorNode;
}

function validatorFields(value: unknown): Record<string, ValidatorField> {
  return value as Record<string, ValidatorField>;
}

// Valid, nonempty documents prevent "missing record" from disguising an access leak.
async function fixture() {
  const t = convexTest(schema, modules);
  const ids: Record<string, string> = {};
  await t.run(async ctx => {
    async function value(validator: ValidatorNode): Promise<unknown> {
      switch (validator.type) {
        case 'id': return await document(String(validator.tableName));
        case 'string': return 'test@example.com';
        case 'number': return 1;
        case 'boolean': return true;
        case 'null': return null;
        case 'literal': return validator.value;
        case 'union': return value(validatorNode((validator.value as unknown[])[0]));
        case 'array': return [await value(validatorNode(validator.value))];
        case 'object': {
          const entries = [];
          for (const [key, field] of Object.entries(validatorFields(validator.value))) {
            if (!field.optional) entries.push([key, await value(field.fieldType)]);
          }
          return Object.fromEntries(entries);
        }
        default: throw new Error('Add fixture support for validator: ' + validator.type);
      }
    }
    async function document(table: string): Promise<string> {
      if (ids[table]) return ids[table];
      const tables = schema.tables as unknown as Record<string, { validator: { json: ValidatorNode } }>;
      const data = await value(tables[table].validator.json);
      const db = ctx.db as unknown as { insert: (tableName: string, document: unknown) => Promise<string> };
      ids[table] = await db.insert(table, data);
      return ids[table];
    }
    for (const table of Object.keys(schema.tables)) await document(table);
  });
  return { t, ids };
}

function argsFor(validator: ValidatorNode, ids: Record<string, string>): unknown {
  switch (validator.type) {
    case 'id': return ids[validator.tableName];
    case 'string': return 'test@example.com';
    case 'number': return 1;
    case 'boolean': return true;
    case 'null': return null;
    case 'literal': return validator.value;
    case 'union': return argsFor(validatorNode((validator.value as unknown[])[0]), ids);
    case 'array': return [argsFor(validatorNode(validator.value), ids)];
    case 'object': return Object.fromEntries(Object.entries(validatorFields(validator.value))
      .filter(([, field]) => !field.optional)
      .map(([key, field]) => [key, argsFor(field.fieldType, ids)]));
    default: throw new Error('Add argument fixture for validator: ' + validator.type);
  }
}

for (const [name, policy] of Object.entries(policies)) {
  if (policy.kind.startsWith('internal') || policy.access === 'delegated') continue;
  it(name + ' does not expose protected data without authentication', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    vi.stubEnv('ALLOW_DEV_UTILITIES', 'false');
    vi.stubEnv('LTI_ALLOW_UNSIGNED_LAUNCH_TOKENS', 'false');
    const { t, ids } = await fixture();
    const [moduleName, exportName] = name.split(':');
    const module = await modules['../convex/' + moduleName + '.ts']() as unknown as Record<string, { exportArgs: () => string }>;
    const args = argsFor(validatorNode(JSON.parse(module[exportName].exportArgs())), ids) as Record<string, unknown>;
    let result;
    try {
      const invoke = (t as unknown as Record<string, (reference: ReturnType<typeof makeFunctionReference>, callArgs: Record<string, unknown>) => Promise<unknown>>)[policy.kind];
      result = await invoke(makeFunctionReference(name), args);
    } catch (error) {
      // A broken fixture or JS crash is not evidence that authorization worked.
      expect(String(error)).not.toMatch(/Validator error|TypeError|ReferenceError|not a function|Could not find/);
      expect(String(error)).toMatch(/Forbidden|Unauthenticated|not authenticated|not found|not configured|Invalid|disabled|no longer|required|requires|gateway proof|Only students|only available in demo mode/i);
      return;
    }
    if (name === 'functions/identityPolicy:get') expect(result).toEqual({ manualManagement: false });
    else if (policy.access === 'public') expect(result).toBe('Hello test@example.com!');
    else if (name === 'functions/auth:ensureDemoDataExists') expect(result).toMatchObject({ seeded: false });
    else expect([null, [], { status: 'forbidden' }, { status: 'not_found' }]).toContainEqual(result);
  });
}
