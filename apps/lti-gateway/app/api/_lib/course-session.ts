import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { type Id } from '../../_lib/convex';
import { SESSION_COOKIE, requireGatewaySession } from '../../_lib/session';

export async function readCourseSession(courseId: string) {
  const session = await requireGatewaySession(courseId);
  if (!session?.sectionId) {
    return { error: NextResponse.json({ error: 'Canvas session missing' }, { status: 401 }) };
  }

  const cookieStore = await cookies();
  const gatewaySessionToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!gatewaySessionToken) {
    return { error: NextResponse.json({ error: 'Canvas session cookie missing' }, { status: 401 }) };
  }

  return {
    session,
    sectionId: session.sectionId as Id<'sections'>,
    gatewaySessionToken,
  };
}
