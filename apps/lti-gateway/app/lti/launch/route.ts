import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { createConvexHttpClient, api, type Id } from '../../_lib/convex';
import { syncCanvasRosterFromLaunch } from '../../_lib/nrps';
import { brandedLtiErrorResponse } from '../../_lib/branded-error-response';
import {
  LtiLaunchClaimsSchema,
  courseShellHref,
  createGatewaySessionToken,
  normalizeLtiRole,
  resolveCourseContext,
  resolveDisplayName,
  resolveNamesAndRolesService,
} from '@flamelink/lti-core';

const SESSION_COOKIE = 'flamelink_lti_session';

function env(name: string, fallback?: string) {
  const value = process.env[name];
  if (typeof value === 'string' && value.length > 0) return value;
  return fallback;
}

function cookieSecureFlag() {
  return env('NODE_ENV') === 'production' || env('NEXT_PUBLIC_LTI_FORCE_SECURE_COOKIE', 'true') === 'true';
}

function readFormField(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === 'string' ? value : null;
}

async function parseClaims(idToken: string) {
  const jwksUrl = env('LTI_JWKS_URL');
  const issuer = env('LTI_EXPECTED_ISSUER');
  const audience = env('LTI_CLIENT_ID');

  if (jwksUrl) {
    const jwks = createRemoteJWKSet(new URL(jwksUrl));
    const verified = await jwtVerify(idToken, jwks, {
      issuer: issuer || undefined,
      audience: audience || undefined,
    });
    return LtiLaunchClaimsSchema.parse(verified.payload);
  }

  if (env('LTI_ALLOW_UNSIGNED_LAUNCH_TOKENS') !== 'true') {
    throw new Error('LTI_JWKS_URL is required unless unsigned launch tokens are explicitly enabled');
  }

  const decoded = decodeJwt(idToken);
  return LtiLaunchClaimsSchema.parse(decoded);
}

export async function GET() {
  return NextResponse.json(
    { ok: true, message: 'Canvas launch endpoint is ready. POST the LTI id_token here.' },
    { status: 200 }
  );
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const idToken = readFormField(formData, 'id_token');
    if (!idToken) {
      return brandedLtiErrorResponse({
        status: 400,
        title: 'Canvas launch was incomplete',
        message: 'Canvas did not provide the signed launch information FlameLink requires. Return to the course and open SnapRoll Attendance again.',
        details: 'Invalid LTI launch: missing id_token form field.',
      });
    }

    const sessionSecret = env('LTI_GATEWAY_SESSION_SECRET');
    if (!sessionSecret) {
      return brandedLtiErrorResponse({
        status: 500,
        title: 'FlameLink launch configuration is incomplete',
        message: 'The integration server is missing required launch configuration. Expand the technical details and provide them to your FlameLink administrator.',
        details: 'Missing LTI_GATEWAY_SESSION_SECRET.',
      });
    }

    const claims = await parseClaims(idToken);
    const role = normalizeLtiRole(claims['https://purl.imsglobal.org/spec/lti/claim/roles']);
    const context = resolveCourseContext(claims);
    const displayName = resolveDisplayName(claims);
    const nrps = resolveNamesAndRolesService(claims);
    const convex = createConvexHttpClient();
    const provisioning = await convex.mutation(api.functions.canvas.upsertCanvasLaunchSection, {
      idToken,
    });

    const sessionToken = createGatewaySessionToken(
      {
        sub: claims.sub,
        role,
        issuer: claims.iss,
        audience: Array.isArray(claims.aud) ? claims.aud[0] : claims.aud,
        courseId: context.courseId,
        sectionId: provisioning.sectionId,
        courseLabel: context.courseLabel,
        courseTitle: context.courseTitle,
        contextMembershipsUrl: nrps?.context_memberships_url,
        email: claims.email,
        name: displayName,
        launchedAt: Date.now(),
      },
      sessionSecret
    );

    if (role === 'teacher') {
      try {
        await syncCanvasRosterFromLaunch({
          sectionId: provisioning.sectionId as Id<'sections'>,
          contextMembershipsUrl: nrps?.context_memberships_url,
          canvasSessionToken: sessionToken,
        });
      } catch (error) {
        console.warn('Canvas NRPS sync failed', error);
      }
    }

    const redirect = NextResponse.redirect(new URL(courseShellHref({ courseId: context.courseId, role }), request.url));
    const secureCookie = cookieSecureFlag();
    redirect.cookies.set(SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      sameSite: secureCookie ? 'none' : 'lax',
      secure: secureCookie,
      path: '/',
    });
    return redirect;
  } catch (error) {
    console.warn('Invalid LTI launch', error);
    return brandedLtiErrorResponse({
      status: 400,
      title: 'Canvas launch failed',
      message: 'FlameLink could not verify this Canvas launch. Return to the course and open SnapRoll Attendance again.',
      details: error instanceof Error ? error.stack || error.message : String(error),
    });
  }
}
