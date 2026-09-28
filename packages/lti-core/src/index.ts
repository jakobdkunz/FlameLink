import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { LtiRoleSchema } from './claims';
export {
  LtiRoleSchema,
  type LtiRole,
  LtiContextSchema,
  LtiNamesAndRolesServiceSchema,
  LtiLaunchClaimsSchema,
  type LtiLaunchClaims,
  normalizeLtiRole,
  resolveDisplayName,
  resolveCourseContext,
  resolveNamesAndRolesService,
} from './claims';

export const GatewaySessionSchema = z.object({
  sub: z.string().min(1),
  role: LtiRoleSchema,
  issuer: z.string().min(1),
  audience: z.string().min(1),
  courseId: z.string().min(1),
  sectionId: z.string().min(1).optional(),
  courseLabel: z.string().optional(),
  courseTitle: z.string().optional(),
  contextMembershipsUrl: z.string().url().optional(),
  email: z.string().email().optional(),
  name: z.string().optional(),
  launchedAt: z.number().int().nonnegative(),
});

export type GatewaySession = z.infer<typeof GatewaySessionSchema>;

export const CanvasClientScopeSchema = z.union([
  z.literal('attendance:read:self'),
  z.literal('attendance:read:section'),
  z.literal('attendance:check_in:self'),
  z.literal('attendance:write:section'),
  z.literal('activities:read:section'),
  z.literal('activities:submit:self'),
  z.literal('activities:manage:section'),
  z.literal('settings:write:section'),
]);

export type CanvasClientScope = z.infer<typeof CanvasClientScopeSchema>;

export const CanvasClientSessionSchema = z.object({
  kind: z.literal('canvas_client'),
  sub: z.string().min(1),
  role: LtiRoleSchema,
  issuer: z.string().min(1),
  audience: z.string().min(1),
  courseId: z.string().min(1),
  sectionId: z.string().min(1),
  scopes: z.array(CanvasClientScopeSchema).min(1),
  issuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().nonnegative(),
});

export type CanvasClientSession = z.infer<typeof CanvasClientSessionSchema>;

function base64UrlEncode(value: Buffer | string) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  return buffer
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  const decoded = `${padded}${'='.repeat(padLength)}`;
  return Buffer.from(decoded, 'base64').toString('utf8');
}

export function createGatewaySessionToken(session: GatewaySession, secret: string): string {
  const payload = GatewaySessionSchema.parse(session);
  const payloadJson = JSON.stringify(payload);
  const encodedPayload = base64UrlEncode(payloadJson);
  const signature = createHmac('sha256', secret).update(encodedPayload).digest();
  return `${encodedPayload}.${base64UrlEncode(signature)}`;
}

// A short-lived proof that the gateway checked a Canvas launch before asking
// the public Convex function to provision it.
export function createCanvasLaunchProof(idToken: string, signedAt: number, secret: string): string {
  return createHmac('sha256', secret)
    .update(`canvas-launch:v1:${signedAt}:${idToken}`)
    .digest('base64url');
}

export function parseGatewaySessionToken(token: string, secret: string): GatewaySession | null {
  const [encodedPayload, encodedSignature] = token.split('.');
  if (!encodedPayload || !encodedSignature) return null;

  const expectedSignature = createHmac('sha256', secret).update(encodedPayload).digest();
  const actualSignature = Buffer.from(encodedSignature.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (expectedSignature.length !== actualSignature.length) return null;
  if (!timingSafeEqual(expectedSignature, actualSignature)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as unknown;
    return GatewaySessionSchema.parse(parsed);
  } catch {
    return null;
  }
}

export function createCanvasClientToken(session: CanvasClientSession, secret: string): string {
  const payload = CanvasClientSessionSchema.parse(session);
  const payloadJson = JSON.stringify(payload);
  const encodedPayload = base64UrlEncode(payloadJson);
  const signature = createHmac('sha256', secret).update(encodedPayload).digest();
  return `${encodedPayload}.${base64UrlEncode(signature)}`;
}

export function courseShellHref(session: Pick<GatewaySession, 'courseId' | 'role'>) {
  return `/course/${encodeURIComponent(session.courseId)}/${session.role}`;
}

export function courseRootHref(courseId: string) {
  return `/course/${encodeURIComponent(courseId)}`;
}
