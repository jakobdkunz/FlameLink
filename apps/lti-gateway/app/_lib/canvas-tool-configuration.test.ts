import { describe, expect, it } from 'vitest';
import {
  CANVAS_NRPS_SCOPE,
  createCanvasToolConfiguration,
  resolveLtiPublicOrigin,
} from './canvas-tool-configuration';

describe('Canvas tool configuration', () => {
  it('builds the registration from a normalized public origin', () => {
    const config = createCanvasToolConfiguration('https://lti.flamelink.app/config/path');
    const extension = config.extensions[0];
    const placement = extension.settings.placements[0];

    expect(config.oidc_initiation_url).toBe('https://lti.flamelink.app/lti/login');
    expect(config.target_link_uri).toBe('https://lti.flamelink.app/lti/launch');
    expect(config.public_jwk_url).toBe('https://lti.flamelink.app/lti/jwks');
    expect(config.scopes).toEqual([CANVAS_NRPS_SCOPE]);
    expect(extension.domain).toBe('lti.flamelink.app');
    expect(extension.privacy_level).toBe('public');
    expect(placement).toMatchObject({
      placement: 'course_navigation',
      message_type: 'LtiResourceLinkRequest',
      target_link_uri: 'https://lti.flamelink.app/lti/launch',
      enabled: true,
      visibility: 'members',
      display_type: 'full_width_in_context',
    });
  });

  it('uses an explicit public origin instead of the incoming request origin', () => {
    expect(
      resolveLtiPublicOrigin(
        'http://internal-service:3005/lti/config',
        'https://lti.flamelink.app/proxy/path'
      )
    ).toBe('https://lti.flamelink.app');
  });

  it('embeds the public key for local Canvas because Canvas blocks loopback JWKS fetches', () => {
    const publicJwk = { kty: 'RSA', kid: 'local-key', e: 'AQAB', n: 'modulus' };
    const config = createCanvasToolConfiguration('https://localhost:3005', publicJwk);

    expect(config).toMatchObject({ public_jwk: publicJwk });
    expect(config.public_jwk_url).toBeNull();
  });

  it('requires an inline public key for local Canvas', () => {
    expect(() => createCanvasToolConfiguration('https://localhost:3005')).toThrow(
      'A public JWK is required'
    );
  });

  it('rejects non-web origins', () => {
    expect(() => createCanvasToolConfiguration('file:///tmp/flamelink')).toThrow(
      'must use HTTP or HTTPS'
    );
  });
});
