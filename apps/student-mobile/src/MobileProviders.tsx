import { useMemo, useRef, type ReactNode } from 'react';
import { AuthKitProvider, useAuth } from '@workos-inc/authkit-react';
import { Capacitor } from '@capacitor/core';
import { ConvexProviderWithAuth } from 'convex/react';
import { createConvexClient } from '@flamelink/convex-client';
import { NATIVE_AUTH_REDIRECT_URI } from './native-auth';
import { nativeSessionStorage } from './native-session-storage';

function useConvexAuth() {
  const { getAccessToken, isLoading, user } = useAuth();
  return useMemo(() => ({
    isLoading,
    isAuthenticated: Boolean(user),
    fetchAccessToken: async () => {
      if (!user) return null;
      return getAccessToken();
    },
  }), [getAccessToken, isLoading, user]);
}

function ConvexWithWorkOS({ children, convexUrl }: { children: ReactNode; convexUrl: string }) {
  const clientRef = useRef<ReturnType<typeof createConvexClient> | null>(null);
  if (!clientRef.current) clientRef.current = createConvexClient(convexUrl);

  return (
    <ConvexProviderWithAuth client={clientRef.current} useAuth={useConvexAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}

export function MobileProviders({ children }: { children: ReactNode }) {
  const convexUrl = import.meta.env.VITE_CONVEX_URL?.trim();
  const clientId = import.meta.env.VITE_WORKOS_CLIENT_ID?.trim();
  const apiHostname = import.meta.env.VITE_WORKOS_API_HOSTNAME?.trim();
  const configuredRedirectUri = import.meta.env.VITE_WORKOS_REDIRECT_URI?.trim();
  const redirectUri = configuredRedirectUri || (
    Capacitor.isNativePlatform() ? NATIVE_AUTH_REDIRECT_URI : window.location.origin
  );
  const devMode = !Capacitor.isNativePlatform() && import.meta.env.DEV;

  if (!convexUrl || !clientId) {
    return (
      <div className="grid min-h-dvh place-items-center bg-slate-50 p-6 text-slate-900 dark:bg-neutral-950 dark:text-white">
        <div className="max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <h1 className="text-xl font-semibold">Mobile configuration required</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Set VITE_CONVEX_URL and VITE_WORKOS_CLIENT_ID in apps/student-mobile/.env.local, then rebuild the mobile bundle.
          </p>
        </div>
      </div>
    );
  }

  return (
    <AuthKitProvider
      clientId={clientId}
      apiHostname={apiHostname || undefined}
      redirectUri={redirectUri}
      devMode={devMode}
      refreshTokenStorage={Capacitor.isNativePlatform() ? nativeSessionStorage : undefined}
      onRedirectCallback={() => {
        if (!window.location.hash) window.location.hash = '/dashboard';
      }}
    >
      <ConvexWithWorkOS convexUrl={convexUrl}>{children}</ConvexWithWorkOS>
    </AuthKitProvider>
  );
}
