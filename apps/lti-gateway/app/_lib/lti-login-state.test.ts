import { expect, it } from 'vitest';
import { ltiLoginCookieName, verifyLtiLoginState } from './lti-login-state';

const state = 'b7b28ca2-d2d4-42ef-a466-2e4d89f06652';
const nonce = 'login-nonce';

it('binds a Canvas launch to the browser that started login', () => {
  const cookieName = ltiLoginCookieName(state);
  expect(verifyLtiLoginState(state, nonce, `other=value; ${cookieName}=${nonce}`)).toBe(cookieName);
  expect(() => verifyLtiLoginState(state, 'other-nonce', `${cookieName}=${nonce}`)).toThrow(/does not match/);
  expect(() => verifyLtiLoginState(state, nonce, null)).toThrow(/does not match/);
  expect(() => verifyLtiLoginState('bad-state', nonce, `${cookieName}=${nonce}`)).toThrow(/Invalid Canvas login state/);
});
