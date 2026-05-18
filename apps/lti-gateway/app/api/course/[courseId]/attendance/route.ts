import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { api, createConvexHttpClient, type Id } from '../../../../_lib/convex';
import { SESSION_COOKIE, requireGatewaySession } from '../../../../_lib/session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

async function readCourseSession(courseId: string) {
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

export async function GET(_request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;

  try {
    const convex = createConvexHttpClient();
    const status = await convex.query(api.functions.canvas.getCanvasAttendanceStatus, {
      sectionId: resolved.sectionId,
      gatewaySessionToken: resolved.gatewaySessionToken,
    });
    return NextResponse.json(status);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load attendance status' },
      { status: 400 }
    );
  }
}

export async function POST(_request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can start attendance' }, { status: 403 });
  }

  try {
    const convex = createConvexHttpClient();
    const status = await convex.mutation(api.functions.canvas.startCanvasAttendance, {
      sectionId: resolved.sectionId,
      gatewaySessionToken: resolved.gatewaySessionToken,
    });
    return NextResponse.json(status);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to start attendance' },
      { status: 400 }
    );
  }
}
