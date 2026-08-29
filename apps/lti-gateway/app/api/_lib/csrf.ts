import { NextResponse } from 'next/server';

export function requireSameOrigin(request: Request) {
  const requestUrl = new URL(request.url);
  const requestOrigin = `${requestUrl.protocol}//${requestUrl.host}`;
  const origin = request.headers.get('origin');
  if (origin) {
    if (origin !== requestOrigin) {
      return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
    }
    return null;
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      if (new URL(referer).origin === requestOrigin) return null;
    } catch {
      // Fall through to the generic rejection below.
    }
  }

  return NextResponse.json({ error: 'Missing request origin' }, { status: 403 });
}
