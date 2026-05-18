import { z } from 'zod';

export const LtiRoleSchema = z.enum(['teacher', 'student']);
export type LtiRole = z.infer<typeof LtiRoleSchema>;

export const LtiContextSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().optional(),
    title: z.string().optional(),
  })
  .passthrough();

export const LtiNamesAndRolesServiceSchema = z
  .object({
    context_memberships_url: z.string().url(),
    service_versions: z.array(z.string().min(1)).min(1),
  })
  .passthrough();

export const LtiLaunchClaimsSchema = z
  .object({
    iss: z.string().min(1),
    aud: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
    sub: z.string().min(1),
    nonce: z.string().optional(),
    name: z.string().optional(),
    given_name: z.string().optional(),
    family_name: z.string().optional(),
    email: z.string().email().optional(),
    'https://purl.imsglobal.org/spec/lti/claim/roles': z.array(z.string()).optional(),
    'https://purl.imsglobal.org/spec/lti/claim/context': LtiContextSchema.optional(),
    'https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice': LtiNamesAndRolesServiceSchema.optional(),
    'https://purl.imsglobal.org/spec/lti/claim/deployment_id': z.string().optional(),
    'https://purl.imsglobal.org/spec/lti/claim/message_type': z.string().optional(),
    'https://purl.imsglobal.org/spec/lti/claim/version': z.string().optional(),
  })
  .passthrough();

export type LtiLaunchClaims = z.infer<typeof LtiLaunchClaimsSchema>;

export function normalizeLtiRole(roles: string[] | string | undefined): LtiRole {
  const roleList = Array.isArray(roles) ? roles : typeof roles === 'string' ? [roles] : [];
  const normalized = roleList.map((role) => role.toLowerCase());

  if (
    normalized.some(
      (role) =>
        role.includes('instructor') ||
        role.includes('teacher') ||
        role.includes('teachingassistant') ||
        role.includes('admin') ||
        role.includes('mentor')
    )
  ) {
    return 'teacher';
  }

  return 'student';
}

export function resolveDisplayName(
  claims: Pick<LtiLaunchClaims, 'name' | 'given_name' | 'family_name' | 'email' | 'sub'>
) {
  if (claims.name) return claims.name;
  const pieces = [claims.given_name, claims.family_name].filter(Boolean);
  if (pieces.length > 0) return pieces.join(' ');
  if (claims.email) return claims.email;
  return claims.sub;
}

export function resolveCourseContext(
  claims: LtiLaunchClaims
): {
  courseId: string;
  courseLabel?: string;
  courseTitle?: string;
} {
  const context = claims['https://purl.imsglobal.org/spec/lti/claim/context'];
  const courseId = context?.id?.trim() || 'unknown-course';
  return {
    courseId,
    courseLabel: context?.label?.trim() || undefined,
    courseTitle: context?.title?.trim() || undefined,
  };
}

export function resolveNamesAndRolesService(claims: LtiLaunchClaims) {
  return claims['https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice'];
}
