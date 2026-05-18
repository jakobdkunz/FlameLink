import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { api, createConvexHttpClient, type Id } from '../../../../_lib/convex';
import { SESSION_COOKIE, requireGatewaySession } from '../../../../_lib/session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

export async function POST(request: Request, { params }: RouteContext) {
  const session = await requireGatewaySession(params.courseId);
  if (!session?.sectionId) {
    return NextResponse.json({ error: 'Canvas session missing' }, { status: 401 });
  }
  if (session.role !== 'student') {
    return NextResponse.json({ error: 'Only students can check in' }, { status: 403 });
  }

  const cookieStore = await cookies();
  const gatewaySessionToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!gatewaySessionToken) {
    return NextResponse.json({ error: 'Canvas session cookie missing' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { attendanceCode?: unknown } | null;
  const attendanceCode = typeof body?.attendanceCode === 'string' ? body.attendanceCode : '';

  try {
    const convex = createConvexHttpClient();
    const result = await convex.mutation(api.functions.canvas.checkInCanvasAttendance, {
      sectionId: session.sectionId as Id<'sections'>,
      attendanceCode,
      gatewaySessionToken,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Unable to check in' },
      { status: 400 }
    );
  }
}
