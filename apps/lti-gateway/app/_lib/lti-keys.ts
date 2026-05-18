import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function env(name: string, fallback?: string) {
  const value = process.env[name];
  if (typeof value === 'string' && value.length > 0) return value;
  return fallback;
}

export function getPrivateKeyPem() {
  const inlinePem = env('LTI_CLIENT_PRIVATE_KEY_PEM');
  if (inlinePem) return inlinePem.replace(/\\n/g, '\n');

  const privateKeyPath = env('LTI_CLIENT_PRIVATE_KEY_PATH');
  if (!privateKeyPath) return null;

  return readFileSync(privateKeyPath, 'utf8');
}

export function getPublicJwk() {
  const privateKeyPem = getPrivateKeyPem();
  if (!privateKeyPem) return null;

  const publicKey = createPublicKey(privateKeyPem);
  return {
    ...publicKey.export({ format: 'jwk' }),
    kid: env('LTI_CLIENT_KEY_ID', 'flamelink-lti-local'),
    alg: 'RS256',
    use: 'sig',
  };
}
