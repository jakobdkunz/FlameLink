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

    // Wait for secure storage to be cleared before reloading the WebView.
    await auth.signOut({ navigate: false });
    window.location.replace(`${window.location.origin}/#/dashboard`);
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
