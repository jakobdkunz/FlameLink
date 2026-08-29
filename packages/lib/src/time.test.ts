import { describe, expect, it } from 'vitest';
import { getEasternDayBounds, getEasternStartOfDay } from './time';

describe('Eastern day boundaries', () => {
  it('uses a 23-hour day when daylight saving time begins', () => {
    const noonOnTransitionDay = Date.parse('2026-03-08T16:00:00.000Z');
    const bounds = getEasternDayBounds(noonOnTransitionDay);
    expect(bounds.nextStartMs - bounds.startMs).toBe(23 * 60 * 60 * 1_000);
  });

  it('uses a 25-hour day when daylight saving time ends', () => {
    const noonOnTransitionDay = Date.parse('2026-11-01T17:00:00.000Z');
    const bounds = getEasternDayBounds(noonOnTransitionDay);
    expect(bounds.nextStartMs - bounds.startMs).toBe(25 * 60 * 60 * 1_000);
  });

  it('returns the same start throughout an Eastern calendar day', () => {
    expect(getEasternStartOfDay(Date.parse('2026-08-28T05:00:00.000Z'))).toBe(
      getEasternStartOfDay(Date.parse('2026-08-29T03:59:59.000Z')),
    );
  });
});
