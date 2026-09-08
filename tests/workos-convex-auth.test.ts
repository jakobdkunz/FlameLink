import { createElement } from '../apps/teacher-web/node_modules/react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  auth: { user: { id: 'user-1' } as { id: string } | null, sessionId: 'session-1', loading: false },
  token: {
    accessToken: 'token-1' as string | undefined,
    loading: false,
    getAccessToken: vi.fn(async () => 'cached-token'),
    refresh: vi.fn(async () => 'fresh-token'),
  },
}));

vi.mock('../apps/teacher-web/node_modules/@workos-inc/authkit-nextjs/dist/esm/components/index.js', () => ({
  AuthKitProvider: () => null,
  useAuth: () => state.auth,
  useAccessToken: () => state.token,
}));

import { useAuthFromWorkOS as useTeacherAuth } from '../apps/teacher-web/app/providers';
import { useAuthFromWorkOS as useStudentAuth } from '../apps/student-web/app/providers';

for (const [name, useAuth] of [['instructor', useTeacherAuth], ['student', useStudentAuth]] as const) {
  describe(name + ' Convex auth', () => {
    let renderer: ReactTestRenderer | undefined;
    let result: ReturnType<typeof useAuth>;
    function Probe() {
      result = useAuth();
      return null;
    }
    async function render() {
      await act(async () => {
        if (renderer) renderer.update(createElement(Probe));
        else renderer = create(createElement(Probe));
      });
    }
    beforeEach(() => {
      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
      state.auth = { user: { id: 'user-1' }, sessionId: 'session-1', loading: false };
      state.token.accessToken = 'token-1';
      state.token.loading = false;
      vi.clearAllMocks();
    });
    afterEach(async () => {
      await act(async () => renderer?.unmount());
      renderer = undefined;
    });

    it('does not restart authentication during background token refresh', async () => {
      await render();
      const fetch = result.fetchAccessToken;
      state.token.loading = true;
      await render();
      expect(result.isLoading).toBe(false);
      expect(result.fetchAccessToken).toBe(fetch);
      state.token.accessToken = 'token-2';
      state.token.loading = false;
      await render();
      expect(result.fetchAccessToken).toBe(fetch);
      expect(result.isAuthenticated).toBe(true);
    });

    it('honors Convex forced refresh instead of returning the cached token', async () => {
      await render();
      expect(await result.fetchAccessToken({ forceRefreshToken: true })).toBe('fresh-token');
      expect(state.token.refresh).toHaveBeenCalledOnce();
      expect(state.token.getAccessToken).not.toHaveBeenCalled();
      expect(await result.fetchAccessToken({ forceRefreshToken: false })).toBe('cached-token');
    });

    it('waits for the first token and resets the handshake for a new session', async () => {
      state.token.accessToken = undefined;
      state.token.loading = true;
      await render();
      expect(result.isLoading).toBe(true);
      expect(result.isAuthenticated).toBe(false);
      const fetch = result.fetchAccessToken;
      state.auth.sessionId = 'session-2';
      await render();
      expect(result.fetchAccessToken).not.toBe(fetch);
      state.auth.user = null;
      await render();
      expect(await result.fetchAccessToken({ forceRefreshToken: true })).toBeNull();
      expect(state.token.refresh).not.toHaveBeenCalled();
    });
  });
}
