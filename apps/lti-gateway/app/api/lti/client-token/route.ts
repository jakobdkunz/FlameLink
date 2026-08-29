import { NextResponse } from 'next/server';
import { createCanvasClientToken, type CanvasClientScope } from '@flamelink/lti-core';
import { requireGatewaySession } from '../../../_lib/session';
import { requireSameOrigin } from '../../_lib/csrf';
import { resolveLtiSessionMaxAgeMs } from './session-duration';

function scopesForRole(role: 'teacher' | 'student'): CanvasClientScope[] {
  if (role === 'teacher') {
    return [
      'attendance:read:section',
      'attendance:write:section',
      'activities:manage:section',
      'settings:write:section',
    ];
  }

  return [
    'attendance:read:self',
    'attendance:check_in:self',
    'activities:read:section',
    'activities:submit:self',
  ];
}

export async function POST(request: Request) {
  const csrfError = requireSameOrigin(request);
  if (csrfError) return csrfError;

  const body = (await request.json().catch(() => null)) as { courseId?: unknown } | null;
  const courseId = typeof body?.courseId === 'string' ? body.courseId : '';
  if (!courseId) {
    return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  }

  const session = await requireGatewaySession(courseId);
  if (!session?.sectionId) {
    return NextResponse.json({ error: 'Canvas session missing', code: 'session_missing' }, { status: 401 });
  }

  const secret = process.env.LTI_GATEWAY_SESSION_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Missing LTI_GATEWAY_SESSION_SECRET' }, { status: 500 });
  }

  const now = Date.now();
  const sessionMaxAgeMs = resolveLtiSessionMaxAgeMs({
    nodeEnv: process.env.NODE_ENV,
    developmentOverride: process.env.LTI_DEV_SESSION_MAX_AGE_MS,
  });
  const launchedMax = session.launchedAt + sessionMaxAgeMs;
  const expiresAt = Math.min(now + sessionMaxAgeMs, launchedMax);
  if (expiresAt <= now) {
    return NextResponse.json({ error: 'Canvas launch session expired', code: 'launch_expired' }, { status: 401 });
  }

  const clientToken = createCanvasClientToken(
    {
      kind: 'canvas_client',
      sub: session.sub,
      role: session.role,
      issuer: session.issuer,
      audience: session.audience,
      courseId: session.courseId,
      sectionId: session.sectionId,
      scopes: scopesForRole(session.role),
      issuedAt: now,
      expiresAt,
    },
    secret
  );

  return NextResponse.json({
    clientToken,
    expiresAt,
    role: session.role,
    courseId: session.courseId,
    sectionId: session.sectionId,
  });
}
