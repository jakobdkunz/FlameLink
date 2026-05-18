import { NextResponse } from 'next/server';
import { api, createConvexHttpClient } from '../../../../_lib/convex';
import { readCourseSession } from '../../../_lib/course-session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

function numberParam(url: URL, name: string, fallback: number) {
  const value = Number(url.searchParams.get(name));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export async function GET(request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can view course history' }, { status: 403 });
  }

  const url = new URL(request.url);
  const offset = numberParam(url, 'offset', 0);
  const limit = Math.min(60, Math.max(1, numberParam(url, 'limit', 12)));

  try {
    const convex = createConvexHttpClient();
    const attendance = await convex.query((api as any).functions.canvas.getCanvasSectionHistory, {
      sectionId: resolved.sectionId,
      gatewaySessionToken: resolved.gatewaySessionToken,
      offset,
      limit,
    });
    return NextResponse.json({ attendance });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load course history' },
      { status: 400 }
    );
  }
}
