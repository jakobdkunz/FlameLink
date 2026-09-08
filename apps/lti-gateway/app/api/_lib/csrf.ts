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
    let refererOrigin: string | null = null;
    try {
      refererOrigin = new URL(referer).origin;
    } catch {
      refererOrigin = null;
    }
    if (refererOrigin === requestOrigin) return null;
  }

  return NextResponse.json({ error: 'Missing request origin' }, { status: 403 });
}
