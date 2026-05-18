import { NextResponse } from 'next/server';
import { courseShellHref, createGatewaySessionToken } from '@flamelink/lti-core';
import { api, createConvexHttpClient } from '../../../_lib/convex';
import { SESSION_COOKIE } from '../../../_lib/session';

type RouteContext = {
  params: {
    role: string;
  };
};

function cookieSecureFlag() {
  return process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_LTI_FORCE_SECURE_COOKIE === 'true';
}

function isPreviewRole(value: string): value is 'teacher' | 'student' {
  return value === 'teacher' || value === 'student';
}

export async function GET(request: Request, { params }: RouteContext) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const role = params.role;
  if (!isPreviewRole(role)) {
    return NextResponse.json({ error: 'Use /dev/session/teacher or /dev/session/student' }, { status: 400 });
  }

  const sessionSecret = process.env.LTI_GATEWAY_SESSION_SECRET;
  if (!sessionSecret) {
    return NextResponse.json({ error: 'Missing LTI_GATEWAY_SESSION_SECRET' }, { status: 500 });
  }

  const url = new URL(request.url);
  const courseId = url.searchParams.get('courseId') ?? undefined;
  const convex = createConvexHttpClient();
  const context = await convex.mutation(api.functions.canvas.getDevGatewayLaunchContext, {
    gatewaySecret: sessionSecret,
    courseId,
    role,
  });

  const sessionToken = createGatewaySessionToken(
    {
      sub: context.subject,
      role,
      issuer: context.issuer,
      audience: context.audience,
      courseId: context.courseId,
      sectionId: context.sectionId,
      courseLabel: context.courseLabel ?? undefined,
      courseTitle: context.courseTitle ?? undefined,
      contextMembershipsUrl: context.contextMembershipsUrl ?? undefined,
      email: context.email,
      name: context.name,
      launchedAt: Date.now(),
    },
    sessionSecret
  );

  const redirect = NextResponse.redirect(new URL(courseShellHref({ courseId: context.courseId, role }), request.url));
  const secureCookie = cookieSecureFlag();
  redirect.cookies.set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: secureCookie ? 'none' : 'lax',
    secure: secureCookie,
    path: '/',
  });
  return redirect;
}
