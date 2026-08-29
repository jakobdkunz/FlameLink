export const DEFAULT_LTI_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const MINIMUM_DEV_SESSION_MAX_AGE_MS = 65_000;

export function resolveLtiSessionMaxAgeMs({
  nodeEnv,
  developmentOverride,
}: {
  nodeEnv: string | undefined;
  developmentOverride: string | undefined;
}) {
  if (nodeEnv === 'production' || !developmentOverride) {
    return DEFAULT_LTI_SESSION_MAX_AGE_MS;
  }

  const parsed = Number(developmentOverride);
  if (
    !Number.isFinite(parsed) ||
    parsed < MINIMUM_DEV_SESSION_MAX_AGE_MS ||
    parsed > DEFAULT_LTI_SESSION_MAX_AGE_MS
  ) {
    return DEFAULT_LTI_SESSION_MAX_AGE_MS;
  }
  return Math.floor(parsed);
}
