import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

interface RateLimitResult {
  allowed: boolean;
  attempts: number;
  limit: number;
  resetAt?: number;
}

/**
 * A simple, generous rate limiter using the existing `rateLimits` table pattern.
 * It prevents accidental infinite loops from burning quotas while being human-friendly.
 */
export async function checkAndIncrementRateLimit(
  ctx: MutationCtx,
  userId: Id<"users">,
  key: string,
  windowMs: number,
  maxAttempts: number,
  blockMs?: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const [bucket, blocked] = await Promise.all([
    ctx.db
      .query("rateLimits")
      .withIndex("by_user_key_windowStart", (q) =>
        q.eq("userId", userId).eq("key", key).gt("windowStart", now - windowMs)
      )
      .order("desc")
      .first(),
    ctx.db
      .query("rateLimits")
      .withIndex("by_user_key_blockedUntil", (q) =>
        q.eq("userId", userId).eq("key", key).gt("blockedUntil", now)
      )
      .order("desc")
      .first(),
  ]);

  if (blocked) {
    return {
      allowed: false,
      attempts: (bucket?.count ?? 0),
      limit: maxAttempts,
      resetAt: blocked.blockedUntil,
    };
  }

  if (!bucket) {
    const attempts = 1;
    const blockedUntil = attempts > maxAttempts && blockMs ? now + blockMs : undefined;
    await ctx.db.insert("rateLimits", {
      userId,
      key,
      windowStart: now,
      count: attempts,
      blockedUntil,
    });
    if (attempts > maxAttempts) {
      return { allowed: false, attempts, limit: maxAttempts, resetAt: blockedUntil };
    }
    return { allowed: true, attempts, limit: maxAttempts };
  }

  const attempts = bucket.count + 1;
  if (attempts > maxAttempts) {
    const blockedUntil = blockMs ? now + blockMs : undefined;
    await ctx.db.patch(bucket._id, {
      count: attempts,
      blockedUntil,
    });
    return { allowed: false, attempts, limit: maxAttempts, resetAt: blockedUntil };
  }

  await ctx.db.patch(bucket._id, { count: attempts });
  return { allowed: true, attempts, limit: maxAttempts };
}
