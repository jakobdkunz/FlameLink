import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { env } from '../../_lib/lti-keys';
import { brandedLtiErrorResponse } from '../../_lib/branded-error-response';
import { ltiLoginCookieName } from '../../_lib/lti-login-state';

type LoginParams = {
  issuer: string | null;
  clientId: string | null;
  loginHint: string | null;
  ltiMessageHint: string | null;
  targetLinkUri: string | null;
};

function clean(value: FormDataEntryValue | string | null) {
  if (typeof value !== 'string') {
    return null;
  }
  return value && value.trim().length > 0 ? value.trim() : null;
}

function readParam(url: URL, formData: FormData | null, key: string) {
  return clean(formData?.get(key) ?? null) ?? clean(url.searchParams.get(key));
}

function readLoginParams(url: URL, formData: FormData | null): LoginParams {
  return {
    issuer: readParam(url, formData, 'iss') || env('LTI_EXPECTED_ISSUER') || null,
    clientId: readParam(url, formData, 'client_id') || env('LTI_CLIENT_ID') || null,
    loginHint: readParam(url, formData, 'login_hint'),
    ltiMessageHint: readParam(url, formData, 'lti_message_hint'),
    targetLinkUri:
      readParam(url, formData, 'target_link_uri') || env('LTI_TARGET_LINK_URI', `${url.origin}/lti/launch`) || null,
  };
}

async function handleLogin(request: Request, formData: FormData | null = null) {
  const url = new URL(request.url);
  const { issuer, clientId, loginHint, ltiMessageHint, targetLinkUri } = readLoginParams(url, formData);

  if (!issuer || !clientId || !loginHint || !ltiMessageHint || !targetLinkUri) {
    return brandedLtiErrorResponse({
      status: 400,
      title: 'Canvas could not start FlameLink',
      message: 'The Canvas launch request was incomplete. Return to the course and open FlameLink Attendance again.',
      details: 'Invalid LTI login initiation: missing issuer, client_id, login_hint, lti_message_hint, or target_link_uri.',
    });
  }
  if (env('LTI_JWKS_URL') && (
    issuer !== env('LTI_EXPECTED_ISSUER') || clientId !== env('LTI_CLIENT_ID') ||
    targetLinkUri !== `${url.origin}/lti/launch`
  )) {
    throw new Error('Canvas login does not match the configured installation');
  }

  const authorizationUrl = new URL(
    env('LTI_CANVAS_AUTHORIZATION_URL') ?? `${issuer.replace(/\/$/, '')}/api/lti/authorize_redirect`
  );
  authorizationUrl.searchParams.set('scope', 'openid');
  authorizationUrl.searchParams.set('response_type', 'id_token');
  authorizationUrl.searchParams.set('response_mode', 'form_post');
  authorizationUrl.searchParams.set('prompt', 'none');
  authorizationUrl.searchParams.set('client_id', clientId);
  authorizationUrl.searchParams.set('redirect_uri', targetLinkUri);
  authorizationUrl.searchParams.set('login_hint', loginHint);
  authorizationUrl.searchParams.set('lti_message_hint', ltiMessageHint);
  const state = randomUUID();
  const nonce = randomUUID();
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('nonce', nonce);

  const response = NextResponse.redirect(authorizationUrl, { status: 303 });
  const secure = env('NODE_ENV') === 'production' || env('NEXT_PUBLIC_LTI_FORCE_SECURE_COOKIE', 'true') === 'true';
  response.cookies.set(ltiLoginCookieName(state), nonce, {
    httpOnly: true, sameSite: secure ? 'none' : 'lax', secure, path: '/lti/launch', maxAge: 300,
  });
  return response;
}

async function safelyHandleLogin(request: Request, formData: FormData | null = null) {
  try {
    return await handleLogin(request, formData);
  } catch (error) {
    console.warn('Invalid LTI login initiation', error);
    return brandedLtiErrorResponse({
      status: 400,
      title: 'Canvas could not start FlameLink',
      message: 'FlameLink could not process the Canvas launch request. Return to the course and open FlameLink Attendance again.',
      details: error instanceof Error ? error.stack || error.message : String(error),
    });
  }
}

export async function GET(request: Request) {
  return safelyHandleLogin(request);
}

export async function POST(request: Request) {
  try {
    return safelyHandleLogin(request, await request.formData());
  } catch (error) {
    return brandedLtiErrorResponse({
      status: 400,
      title: 'Canvas could not start FlameLink',
      message: 'The Canvas launch request could not be read. Return to the course and open FlameLink Attendance again.',
      details: error instanceof Error ? error.stack || error.message : String(error),
    });
  }
}
