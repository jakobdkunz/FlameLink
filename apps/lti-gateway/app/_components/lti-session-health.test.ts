import { describe, expect, it } from 'vitest';
import {
  LTI_SESSION_EXPIRY_SAFETY_MS,
  isCanvasSessionError,
  isLtiClientSessionExpired,
} from './lti-session-health';

describe('LTI session health', () => {
  it('recognizes the Convex expired-client-session error', () => {
    expect(isCanvasSessionError(new Error(
      '[CONVEX Q(functions/canvas:getCanvasAttendanceStatus)] Server Error: Canvas client session expired'
    ))).toBe(true);
  });

  it('recognizes missing and invalid Canvas sessions', () => {
    expect(isCanvasSessionError('Canvas launch session missing')).toBe(true);
    expect(isCanvasSessionError('Invalid Canvas session')).toBe(true);
  });

  it('does not misclassify unrelated runtime errors', () => {
    expect(isCanvasSessionError(new Error('Unable to load attendance records'))).toBe(false);
  });

  it('expires sessions inside the safety window', () => {
    const expiresAt = 1_000_000;
    expect(isLtiClientSessionExpired(expiresAt, expiresAt - LTI_SESSION_EXPIRY_SAFETY_MS - 1)).toBe(false);
    expect(isLtiClientSessionExpired(expiresAt, expiresAt - LTI_SESSION_EXPIRY_SAFETY_MS)).toBe(true);
    expect(isLtiClientSessionExpired(expiresAt, expiresAt + 1)).toBe(true);
  });
});
