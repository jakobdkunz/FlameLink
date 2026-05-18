import { cookies } from 'next/headers';
import { parseGatewaySessionToken, type GatewaySession } from '@flamelink/lti-core';

export const SESSION_COOKIE = 'flamelink_lti_session';

export async function getGatewaySession() {
  const sessionSecret = process.env.LTI_GATEWAY_SESSION_SECRET;
  if (!sessionSecret) return null;

  const cookieStore = await cookies();
  const rawSession = cookieStore.get(SESSION_COOKIE)?.value;
  if (!rawSession) return null;

  return parseGatewaySessionToken(rawSession, sessionSecret);
}

export async function requireGatewaySession(courseId: string): Promise<GatewaySession | null> {
  const session = await getGatewaySession();
  if (!session) return null;
  if (session.courseId !== courseId) return null;
  return session;
}
