export const CANVAS_NRPS_SCOPE =
  'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly';

function normalizeOrigin(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The LTI public origin must use HTTP or HTTPS');
  }
  return url.origin;
}

export function resolveLtiPublicOrigin(requestUrl: string, configuredOrigin?: string) {
  return normalizeOrigin(configuredOrigin || requestUrl);
}

function isLoopbackHostname(hostname: string) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function createCanvasToolConfiguration(
  origin: string,
  publicJwk?: Record<string, unknown> | null
) {
  const publicOrigin = normalizeOrigin(origin);
  const hostname = new URL(publicOrigin).hostname;
  const launchUrl = `${publicOrigin}/lti/launch`;
  const keyConfiguration = isLoopbackHostname(hostname)
    ? { public_jwk_url: null, public_jwk: publicJwk }
    : { public_jwk_url: `${publicOrigin}/lti/jwks` };

  if (isLoopbackHostname(hostname) && !publicJwk) {
    throw new Error('A public JWK is required for a local Canvas registration');
  }

  return {
    title: 'FlameLink',
    description: 'Attendance and live classroom activities for Canvas courses.',
    oidc_initiation_url: `${publicOrigin}/lti/login`,
    target_link_uri: launchUrl,
    ...keyConfiguration,
    scopes: [CANVAS_NRPS_SCOPE],
    extensions: [
      {
        domain: hostname,
        tool_id: 'flamelink',
        platform: 'canvas.instructure.com',
        privacy_level: 'public',
        settings: {
          text: 'FlameLink',
          icon_url: `${publicOrigin}/logo.svg`,
          placements: [
            {
              placement: 'course_navigation',
              message_type: 'LtiResourceLinkRequest',
              target_link_uri: launchUrl,
              text: 'FlameLink',
              icon_url: `${publicOrigin}/logo.svg`,
              enabled: true,
              visibility: 'members',
              display_type: 'full_width_in_context',
            },
          ],
        },
      },
    ],
  } as const;
}
