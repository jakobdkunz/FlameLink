import { convexTest } from 'convex-test';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { findUserByInstitutionEmail } from '../convex/functions/_identity';
import { checkAndIncrementRateLimit } from '../convex/functions/_rateLimit';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');

afterEach(() => vi.restoreAllMocks());

it('detects multiple identity owners without loading every link', async () => {
  const t = convexTest(schema, modules);
  const { firstUser, secondUser } = await t.run(async (ctx) => {
    const firstUser = await ctx.db.insert('users', {
      email: 'shared@example.com',
      firstName: 'First',
      lastName: 'User',
      role: 'STUDENT',
      institutionKey: 'school',
    });
    const secondUser = await ctx.db.insert('users', {
      email: 'shared@example.com',
      firstName: 'Second',
      lastName: 'User',
      role: 'STUDENT',
      institutionKey: 'school',
    });
    for (const [subject, userId] of [
      ['first-sso', firstUser],
      ['first-canvas', firstUser],
      ['second-sso', secondUser],
    ] as const) {
      await ctx.db.insert('identityLinks', {
        userId,
        provider: subject.includes('canvas') ? 'canvas' : 'sso',
        institutionKey: 'school',
        issuer: `issuer-${subject}`,
        subject,
        email: 'shared@example.com',
        createdAt: 1,
        updatedAt: 1,
      });
    }
    return { firstUser, secondUser };
  });

  expect(firstUser).not.toBe(secondUser);
  await expect(
    t.run((ctx) => findUserByInstitutionEmail(ctx, 'school', 'shared@example.com'))
  ).rejects.toThrow('Multiple users are linked to this institution email');
});

it('limits the legacy email fallback to users without an institution', async () => {
  const t = convexTest(schema, modules);
  const legacyUser = await t.run(async (ctx) => {
    await ctx.db.insert('users', {
      email: 'legacy@example.com',
      firstName: 'Other',
      lastName: 'Institution',
      role: 'STUDENT',
      institutionKey: 'other-school',
    });
    return await ctx.db.insert('users', {
      email: 'legacy@example.com',
      firstName: 'Legacy',
      lastName: 'User',
      role: 'STUDENT',
    });
  });

  const found = await t.run((ctx) =>
    findUserByInstitutionEmail(ctx, 'target-school', 'legacy@example.com')
  );
  expect(found?._id).toBe(legacyUser);
});

it('finds an active rate-limit block without scanning historical windows', async () => {
  const now = 1_000_000;
  vi.spyOn(Date, 'now').mockReturnValue(now);
  const t = convexTest(schema, modules);
  const userId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      email: 'limited@example.com',
      firstName: 'Limited',
      lastName: 'User',
      role: 'STUDENT',
    });
    await ctx.db.insert('rateLimits', {
      userId,
      key: 'test',
      windowStart: now - 10_000,
      count: 7,
      blockedUntil: now + 20_000,
    });
    await ctx.db.insert('rateLimits', {
      userId,
      key: 'test',
      windowStart: now - 1_000,
      count: 1,
    });
    return userId;
  });

  const result = await t.run((ctx) =>
    checkAndIncrementRateLimit(ctx, userId, 'test', 30_000, 10, 30_000)
  );
  expect(result).toEqual({
    allowed: false,
    attempts: 1,
    limit: 10,
    resetAt: now + 20_000,
  });
});
