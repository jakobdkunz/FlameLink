export function getWorkosRedirectUri(requestOrigin?: string): string | undefined {
  const configuredRedirectUri =
    process.env.WORKOS_REDIRECT_URI ?? process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI;

  if (configuredRedirectUri) return configuredRedirectUri;

  const configuredAppUrl = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const origin = configuredAppUrl ?? requestOrigin;

  if (!origin) return undefined;

  return new URL('/callback', origin).toString();
}
