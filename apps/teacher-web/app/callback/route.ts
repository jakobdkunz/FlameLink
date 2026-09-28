import { handleAuth } from '@workos-inc/authkit-nextjs';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '@flamelink/convex-client/server';

// Redirect the user to `/dashboard` after successful sign in
export const GET = handleAuth({
  returnPathname: '/dashboard',
  onSuccess: async ({ accessToken }) => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) throw new Error('Convex URL is not configured');
    const client = new ConvexHttpClient(url);
    client.setAuth(accessToken);
    await client.action(api.functions.workos.syncCurrentUser, { role: 'TEACHER' });
  },
});

