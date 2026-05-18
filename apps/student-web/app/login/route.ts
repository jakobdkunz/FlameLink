import { getSignInUrl } from '@workos-inc/authkit-nextjs';
import { getWorkosRedirectUri } from '@flamelink/lib';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';

export const GET = async (request: NextRequest) => {
  const signInUrl = await getSignInUrl({
    redirectUri: getWorkosRedirectUri(request.nextUrl.origin),
  });
  return redirect(signInUrl);
};



