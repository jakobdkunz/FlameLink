import { convexTest } from 'convex-test';
import { expect, it } from 'vitest';
import { api } from '../convex/_generated/api';
import schema from '../convex/schema';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');

it('requires a verified identity email in legacy student sign-in', async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert('users', {
      email: 'student@example.com', firstName: 'Test', lastName: 'Student', role: 'STUDENT',
    });
  });
  const identity = { subject: 'workos-user', issuer: 'workos', email: 'student@example.com' };
  await expect(t.withIdentity(identity).mutation(api.functions.auth.authenticateStudent, {
    email: 'student@example.com',
  })).rejects.toThrow(/verified email/);
  await expect(t.withIdentity({ ...identity, emailVerified: true }).mutation(api.functions.auth.authenticateStudent, {
    email: 'student@example.com',
  })).resolves.toMatchObject({ student: { email: 'student@example.com' } });
});
