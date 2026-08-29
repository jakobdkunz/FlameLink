'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ConvexProvider, createConvexClient, getConvexUrl } from '@flamelink/convex-client';

type LtiClientSession = {
  clientToken: string;
  expiresAt: number;
  role: 'teacher' | 'student';
  courseId: string;
  sectionId: string;
};

type LtiClientContextValue = {
  session: LtiClientSession | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

const LtiClientContext = createContext<LtiClientContextValue | null>(null);

export function LtiConvexProvider({
  courseId,
  children,
}: {
  courseId: string;
  children: React.ReactNode;
}) {
  const clientRef = useRef<ReturnType<typeof createConvexClient> | null>(null);
  if (!clientRef.current) {
    clientRef.current = createConvexClient(getConvexUrl());
  }

  const [session, setSession] = useState<LtiClientSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/lti/client-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to create Canvas client session');
      setSession(payload as LtiClientSession);
      setError(null);
    } catch (refreshError) {
      setSession(null);
      setError(refreshError instanceof Error ? refreshError.message : 'Unable to create Canvas client session');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!session) return;
    const refreshAt = Math.max(10_000, session.expiresAt - Date.now() - 10 * 60 * 1000);
    const timeout = window.setTimeout(() => void refresh(), refreshAt);
    return () => window.clearTimeout(timeout);
  }, [refresh, session]);

  return (
    <ConvexProvider client={clientRef.current}>
      <LtiClientContext.Provider value={{ session, loading, error, refresh }}>
        {children}
      </LtiClientContext.Provider>
    </ConvexProvider>
  );
}

export function useLtiClientSession() {
  const value = useContext(LtiClientContext);
  if (!value) {
    throw new Error('useLtiClientSession must be used inside LtiConvexProvider');
  }
  return value;
}
