export const LTI_SESSION_EXPIRY_SAFETY_MS = 60_000;

export function isCanvasSessionError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /Canvas (?:client |launch )?session (?:expired|missing)|Invalid Canvas session/i.test(message);
}

export function isLtiClientSessionExpired(expiresAt: number, now = Date.now()) {
  return now >= expiresAt - LTI_SESSION_EXPIRY_SAFETY_MS;
}
