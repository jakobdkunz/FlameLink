import { useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuth as useWorkOSAuth } from '@workos-inc/authkit-react';

export function useAuth() {
  const auth = useWorkOSAuth();
  const signOut = useCallback(async (options?: { returnTo?: string }) => {
    if (!Capacitor.isNativePlatform()) {
      await auth.signOut(options);
      return;
    }

    try {
      // Invalidate the WorkOS session without navigating the WebView through
      // the hosted logout page or opening the system browser.
      await auth.signOut({ navigate: false });
    } finally {
      window.location.replace(`${window.location.origin}/#/dashboard`);
    }
  }, [auth.signOut]);

  return {
    ...auth,
    signOut,
    loading: auth.isLoading,
  };
}

export function useAccessToken() {
  const auth = useWorkOSAuth();
  return {
    accessToken: null as string | null,
    loading: auth.isLoading,
    getAccessToken: auth.getAccessToken,
  };
}
