import { createHmac, generateKeyPairSync } from 'node:crypto';
import { convexTest } from 'convex-test';
import { SignJWT } from 'jose';
import { afterEach, expect, it, vi } from 'vitest';
import schema from '../convex/schema';
import { api } from '../convex/_generated/api';

const modules = import.meta.glob('../convex/**/!(*.*.*)*.*s');
const secret = 'test-gateway-secret';
const deploymentClaim = 'https://purl.imsglobal.org/spec/lti/claim/deployment_id';

function proof(idToken: string, signedAt: number) {
  return createHmac('sha256', secret).update(`canvas-launch:v1:${signedAt}:${idToken}`).digest('base64url');
}

function launchClaims(deploymentId: string) {
  return {
    iss: 'https://canvas.instructure.com', aud: 'client-test', sub: 'canvas-teacher',
    email: 'teacher@school.edu', name: 'Canvas Teacher',
    [deploymentClaim]: deploymentId,
    'https://purl.imsglobal.org/spec/lti/claim/context': { id: 'course-1', title: 'Course' },
    'https://purl.imsglobal.org/spec/lti/claim/roles': ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'],
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('rejects direct calls and expired gateway proofs in local unsigned mode', async () => {
  vi.stubEnv('LTI_GATEWAY_SESSION_SECRET', secret);
  vi.stubEnv('LTI_ALLOW_UNSIGNED_LAUNCH_TOKENS', 'true');
  const t = convexTest(schema, modules);
  const idToken = `e30.${Buffer.from(JSON.stringify(launchClaims('local-install'))).toString('base64url')}.unused`;
  const signedAt = Date.now();
  await expect(t.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
    idToken, signedAt, gatewayProof: 'bad',
  })).rejects.toThrow(/gateway proof/);
  await expect(t.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
    idToken, signedAt: signedAt - 61_000, gatewayProof: proof(idToken, signedAt - 61_000),
  })).rejects.toThrow(/expired/);
  await expect(t.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
    idToken, signedAt, gatewayProof: proof(idToken, signedAt),
  })).resolves.toMatchObject({ created: true });
});

it('accepts only an approved signed Canvas deployment', async () => {
  vi.stubEnv('LTI_GATEWAY_SESSION_SECRET', secret);
  vi.stubEnv('LTI_JWKS_URL', 'https://canvas.example.test/jwks');
  vi.stubEnv('LTI_EXPECTED_ISSUER', 'https://canvas.instructure.com');
  vi.stubEnv('LTI_CLIENT_ID', 'client-test');
  vi.stubEnv('LTI_ALLOWED_DEPLOYMENT_IDS', 'school-install');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key' }] })));
  const sign = (deploymentId: string) => new SignJWT(launchClaims(deploymentId))
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const t = convexTest(schema, modules);
  const other = await sign('other-school-install');
  const signedAt = Date.now();
  await expect(t.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
    idToken: other, signedAt, gatewayProof: proof(other, signedAt),
  })).rejects.toThrow(/deployment is not approved/);
  const school = await sign('school-install');
  await expect(t.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
    idToken: school, signedAt, gatewayProof: proof(school, signedAt),
  })).resolves.toMatchObject({ created: true });
});
