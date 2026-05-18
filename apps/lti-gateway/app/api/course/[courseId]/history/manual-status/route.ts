import { NextResponse } from 'next/server';
import { api, createConvexHttpClient } from '../../../../../_lib/convex';
import { readCourseSession } from '../../../../_lib/course-session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

export async function PATCH(request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can edit attendance' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const convex = createConvexHttpClient();
    const result = await convex.mutation(api.functions.canvas.updateCanvasManualStatus, {
      sectionId: resolved.sectionId,
      gatewaySessionToken: resolved.gatewaySessionToken,
      classDayId: body.classDayId,
      studentId: body.studentId,
      status: body.status,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update attendance status' },
      { status: 400 }
    );
  }
}
