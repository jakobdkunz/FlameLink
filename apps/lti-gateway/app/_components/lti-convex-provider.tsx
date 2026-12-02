'use client';

import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { Button } from '@flamelink/ui';
import { ConvexProvider, createConvexClient, getConvexUrl } from '@flamelink/convex-client';
import { FlameLinkErrorScreen } from './flamelink-error-screen';
import {
  LTI_SESSION_EXPIRY_SAFETY_MS,
  isCanvasSessionError,
  isLtiClientSessionExpired,
} from './lti-session-health';
import { formatErrorDetails } from '../_lib/error-details';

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

type LtiRuntimeBoundaryProps = {
  children: ReactNode;
  resetKey: string;
  onSessionExpired: () => void;
  onRetry: () => Promise<void>;
};

type LtiRuntimeBoundaryState = {
  error: Error | null;
};

const LtiClientContext = createContext<LtiClientContextValue | null>(null);

class LtiRuntimeBoundary extends Component<LtiRuntimeBoundaryProps, LtiRuntimeBoundaryState> {
  state: LtiRuntimeBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): LtiRuntimeBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LTI client render failed', error, info);
    if (isCanvasSessionError(error)) {
      this.props.onSessionExpired();
    }
  }

  componentDidUpdate(previousProps: LtiRuntimeBoundaryProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (isCanvasSessionError(this.state.error)) {
      return (
        <FlameLinkErrorScreen
          title="Canvas session expired"
          message="For your security, Canvas launches last 12 hours. Reopen FlameLink Attendance from this course in Canvas to continue."
          details={formatErrorDetails(this.state.error)}
          actions={<Button onClick={() => void this.props.onRetry()}>Check session again</Button>}
        />
      );
    }
    return (
      <FlameLinkErrorScreen
        title="FlameLink needs to reload"
        message="The integration encountered a problem and stopped safely. Reload it to continue, and expand the technical details if the problem repeats."
        details={formatErrorDetails(this.state.error)}
        actions={<Button onClick={() => window.location.reload()}>Reload integration</Button>}
      />
    );
  }
}

export function LtiConvexProvider({
  courseId,
  children,
}: {
  courseId: string;
  children: ReactNode;
}) {
  const clientRef = useRef<ReturnType<typeof createConvexClient> | null>(null);
  if (!clientRef.current) {
    clientRef.current = createConvexClient(getConvexUrl());
  }

  const [session, setSession] = useState<LtiClientSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const expireSession = useCallback(() => {
    setSession(null);
    setSessionExpired(true);
    setError('Canvas launch session expired');
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/lti/client-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId }),
      });
      const payload = await response.json().catch(() => ({})) as Partial<LtiClientSession> & { error?: string; code?: string };
      if (!response.ok) {
        setSession(null);
        setSessionExpired(response.status === 401 || payload.code === 'launch_expired');
        setError(payload.error || 'Unable to create Canvas client session');
        return;
      }
      setSession(payload as LtiClientSession);
      setSessionExpired(false);
      setError(null);
    } catch (refreshError) {
      setSession(null);
      setSessionExpired(false);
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

    const expireIfNeeded = () => {
      if (isLtiClientSessionExpired(session.expiresAt)) {
        expireSession();
      }
    };
    const delay = Math.max(0, session.expiresAt - Date.now() - LTI_SESSION_EXPIRY_SAFETY_MS);
    const timeout = window.setTimeout(expireIfNeeded, delay);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') expireIfNeeded();
    };

    window.addEventListener('focus', expireIfNeeded);
    window.addEventListener('pageshow', expireIfNeeded);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    expireIfNeeded();

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('focus', expireIfNeeded);
      window.removeEventListener('pageshow', expireIfNeeded);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [expireSession, session]);

  const retry = useCallback(async () => {
    await refresh();
  }, [refresh]);

  const unavailable = !session && error;
  const resetKey = session?.clientToken ?? (sessionExpired ? 'expired' : 'no-session');

  return (
    <ConvexProvider client={clientRef.current}>
      <LtiClientContext.Provider value={{ session, loading, error, refresh }}>
        <LtiRuntimeBoundary
          resetKey={resetKey}
          onSessionExpired={expireSession}
          onRetry={retry}
        >
          {unavailable ? (
            <FlameLinkErrorScreen
              title={sessionExpired ? 'Canvas session expired' : 'Unable to open FlameLink'}
              message={sessionExpired
                ? 'For your security, Canvas launches last 12 hours. Reopen FlameLink Attendance from this course in Canvas to continue.'
                : 'FlameLink could not establish a secure Canvas session. Try again, or reopen FlameLink Attendance from this course in Canvas.'}
              details={error}
              actions={(
                <Button onClick={() => void retry()} disabled={loading}>
                  {loading ? 'Checking...' : 'Check session again'}
                </Button>
              )}
            />
          ) : children}
        </LtiRuntimeBoundary>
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
