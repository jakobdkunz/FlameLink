import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LTI_SESSION_MAX_AGE_MS,
  resolveLtiSessionMaxAgeMs,
} from './session-duration';

describe('LTI client session duration', () => {
  it('always uses 12 hours in production', () => {
    expect(resolveLtiSessionMaxAgeMs({
      nodeEnv: 'production',
      developmentOverride: '70000',
    })).toBe(DEFAULT_LTI_SESSION_MAX_AGE_MS);
  });

  it('allows a bounded development override', () => {
    expect(resolveLtiSessionMaxAgeMs({
      nodeEnv: 'development',
      developmentOverride: '70000',
    })).toBe(70_000);
  });

  it('rejects unsafe or malformed development overrides', () => {
    expect(resolveLtiSessionMaxAgeMs({
      nodeEnv: 'development',
      developmentOverride: '1000',
    })).toBe(DEFAULT_LTI_SESSION_MAX_AGE_MS);
    expect(resolveLtiSessionMaxAgeMs({
      nodeEnv: 'development',
      developmentOverride: 'not-a-number',
    })).toBe(DEFAULT_LTI_SESSION_MAX_AGE_MS);
  });
});
