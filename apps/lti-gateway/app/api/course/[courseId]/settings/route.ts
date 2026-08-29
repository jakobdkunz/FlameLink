import { NextResponse } from 'next/server';
import { api, createConvexHttpClient } from '../../../../_lib/convex';
import { readCourseSession } from '../../../_lib/course-session';
import { requireSameOrigin } from '../../../_lib/csrf';

type RouteContext = {
  params: {
    courseId: string;
  };
};

export async function PATCH(request: Request, { params }: RouteContext) {
  const csrfError = requireSameOrigin(request);
  if (csrfError) return csrfError;

  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can edit course settings' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const convex = createConvexHttpClient();
    const result = await convex.mutation(api.functions.canvas.updateCanvasSectionSettings, {
      sectionId: resolved.sectionId,
      canvasSessionToken: resolved.gatewaySessionToken,
      title: body.title,
      gradient: body.gradient,
      permittedAbsences: body.permittedAbsences,
      clearPermittedAbsences: body.clearPermittedAbsences,
      permittedAbsencesMode: body.permittedAbsencesMode,
      policyTimesPerWeek: body.policyTimesPerWeek,
      policyDuration: body.policyDuration,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to save course settings' },
      { status: 400 }
    );
  }
}
