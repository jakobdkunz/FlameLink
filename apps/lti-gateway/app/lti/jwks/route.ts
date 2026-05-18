import { NextResponse } from 'next/server';
import { getPublicJwk } from '../../_lib/lti-keys';

export async function GET() {
  const jwk = getPublicJwk();
  if (!jwk) {
    return NextResponse.json({ error: 'LTI client key is not configured' }, { status: 500 });
  }

  return NextResponse.json({ keys: [jwk] });
}
