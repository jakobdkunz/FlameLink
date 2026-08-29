import { NextResponse } from 'next/server';
import { readCourseSession } from '../../../../_lib/course-session';
import { requireSameOrigin } from '../../../../_lib/csrf';
import { syncCanvasRosterFromLaunch } from '../../../../../_lib/nrps';

type RouteContext = {
  params: {
    courseId: string;
  };
};

function friendlyRosterSyncError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/Canvas did not provide an email address/i.test(message)) {
    return (
      'One or more users could not be added because Canvas did not provide an email address for them. ' +
      'Ask your administrator to make sure the LTI privacy level is set to Public and that every Canvas user in this course has a primary email address set, then try again.'
    );
  }
  if (/Canvas NRPS request failed/i.test(message)) {
    return 'Unable to read the Canvas roster. Please check the Canvas LTI Names and Role Provisioning Service configuration and try again.';
  }
  if (/Canvas token request failed/i.test(message)) {
    return 'Unable to authorize roster access with Canvas. Please check the Canvas LTI developer key configuration and try again.';
  }
  return 'Unable to sync Canvas roster. Please try again.';
}

export async function POST(request: Request, { params }: RouteContext) {
  const csrfError = requireSameOrigin(request);
  if (csrfError) return csrfError;

  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can sync the Canvas roster' }, { status: 403 });
  }

  try {
    const result = await syncCanvasRosterFromLaunch({
      sectionId: resolved.sectionId,
      contextMembershipsUrl: resolved.session.contextMembershipsUrl,
      canvasSessionToken: resolved.gatewaySessionToken,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.warn('Canvas roster sync failed', error);
    return NextResponse.json(
      { error: friendlyRosterSyncError(error) },
      { status: 400 }
    );
  }
}
