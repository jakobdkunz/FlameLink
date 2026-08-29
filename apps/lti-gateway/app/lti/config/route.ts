import { NextResponse } from 'next/server';
import {
  createCanvasToolConfiguration,
  resolveLtiPublicOrigin,
} from '../../_lib/canvas-tool-configuration';
import { getPublicJwk } from '../../_lib/lti-keys';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const origin = resolveLtiPublicOrigin(
    request.url,
    process.env.LTI_PUBLIC_ORIGIN || process.env.LTI_TOOL_ISSUER
  );

  return NextResponse.json(createCanvasToolConfiguration(origin, getPublicJwk()), {
    headers: {
      'Cache-Control': 'public, max-age=300',
    },
  });
}
