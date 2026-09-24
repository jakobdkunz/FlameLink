import { NextResponse } from 'next/server';
import { api, createConvexHttpClient } from '../../../../../_lib/convex';
import { readCourseSession } from '../../../../_lib/course-session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

export async function GET(request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can export course history' }, { status: 403 });
  }

  try {
    const convex = createConvexHttpClient();
    const data = await convex.query(api.functions.canvas.exportCanvasSectionHistory, {
      sectionId: resolved.sectionId,
      canvasSessionToken: resolved.gatewaySessionToken,
      cursor: new URL(request.url).searchParams.get('cursor'),
    });
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to export course history' },
      { status: 400 }
    );
  }
}
