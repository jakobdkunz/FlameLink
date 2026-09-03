import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@workos-inc/authkit-js';

const clientId = 'client_mobile_test';
const tokenKey = `workos:refresh-token:${clientId}`;
let clients: Awaited<ReturnType<typeof createClient>>[];
let stored: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;
let localStorage: ReturnType<typeof browserStorage>;

function browserStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: (key: string) => { values.delete(key); },
  };
}

const secureStorage = {
  getItem: async (key: string) => stored.get(key) ?? null,
  setItem: async (key: string, value: string) => { stored.set(key, value); },
  removeItem: async (key: string) => { stored.delete(key); },
};

function response(refreshToken: string) {
  const now = Math.floor(Date.now() / 1000);
  const claims = btoa(JSON.stringify({ sub: 'user_student', sid: 'session_test', iat: now, exp: now + 3600 }));
  return Response.json({
    access_token: `e30.${claims}.test`, refresh_token: refreshToken, authentication_method: 'Password',
    user: { id: 'user_student', email: 'student@example.com', email_verified: true },
  });
}

async function launch(id = clientId) {
  const client = await createClient(id, {
    devMode: false,
    redirectUri: 'app.flamelink.student://auth/callback',
    refreshTokenStorage: secureStorage,
  });
  clients.push(client);
  return client;
}

beforeEach(() => {
  vi.useFakeTimers();
  clients = [];
  stored = new Map();
  localStorage = browserStorage();
  const location = new URL('capacitor://localhost/');
  vi.stubGlobal('location', location);
  vi.stubGlobal('sessionStorage', browserStorage());
  vi.stubGlobal('window', {
    location, localStorage, sessionStorage: globalThis.sessionStorage,
    history: { replaceState: vi.fn() },
  });
  vi.stubGlobal('document', { cookie: '', hidden: false });
  vi.stubGlobal('navigator', { locks: { request: (_name: string, _options: unknown, callback: () => unknown) => callback() } });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  clients.forEach((client) => client.dispose());
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('native AuthKit persistence', () => {
  it('restores on cold launch, rotates the token, and restores again after memory is lost', async () => {
    stored.set(tokenKey, 'original');
    fetchMock.mockResolvedValueOnce(response('rotated')).mockResolvedValueOnce(response('rotated-again'));
    const first = await launch();
    expect(first.getUser()?.id).toBe('user_student');
    expect(stored.get(tokenKey)).toBe('rotated');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).refresh_token).toBe('original');
    expect(fetchMock.mock.calls[0][1].credentials).toBeUndefined();
    first.dispose();
    const restarted = await launch();
    expect(restarted.getUser()?.id).toBe('user_student');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).refresh_token).toBe('rotated');
    expect(stored.get(tokenKey)).toBe('rotated-again');
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('persists the initial PKCE code exchange, not only later refreshes', async () => {
    window.location.href = 'capacitor://localhost/callback?code=test-code';
    sessionStorage.setItem('workos:code-verifier', 'test-verifier');
    fetchMock.mockResolvedValueOnce(response('first-token'));
    const client = await launch();
    expect(client.getUser()?.id).toBe('user_student');
    expect(stored.get(tokenKey)).toBe('first-token');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      grant_type: 'authorization_code', code_verifier: 'test-verifier',
    });
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('does not reuse a token from a different client', async () => {
    stored.set(tokenKey, 'original');
    const client = await launch('client_other');
    expect(client.getUser()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('deletes a revoked session rather than retrying it on every launch', async () => {
    stored.set(tokenKey, 'revoked');
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    const client = await launch();
    expect(client.getUser()).toBeNull();
    expect(stored.has(tokenKey)).toBe(false);
  });

  it.each(['network', 'server'])('preserves the saved session on a temporary %s failure', async (failure) => {
    stored.set(tokenKey, 'still-valid');
    if (failure === 'network') fetchMock.mockRejectedValueOnce(new TypeError('Offline'));
    else fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await launch();
    expect(stored.get(tokenKey)).toBe('still-valid');
  });

  it('signs out locally even if the server logout request fails', async () => {
    stored.set(tokenKey, 'original');
    fetchMock.mockResolvedValueOnce(response('rotated')).mockRejectedValueOnce(new TypeError('Offline'));
    const client = await launch();
    await client.signOut({ navigate: false });
    expect(stored.has(tokenKey)).toBe(false);
    expect(client.getUser()).toBeNull();
    client.dispose();
    expect((await launch()).getUser()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not resurrect a session when sign-out races an in-flight refresh', async () => {
    stored.set(tokenKey, 'original');
    fetchMock.mockResolvedValueOnce(response('rotated'));
    const client = await launch();
    let finishRefresh!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRefresh = resolve; }));
    fetchMock.mockResolvedValueOnce(new Response());
    const refresh = client.getAccessToken({ forceRefresh: true });
    // Reading secure storage is asynchronous before the HTTP request starts.
    await Promise.resolve();
    await Promise.resolve();
    const logout = client.signOut({ navigate: false });
    finishRefresh(response('late-rotation'));
    await refresh;
    await logout;
    expect(stored.has(tokenKey)).toBe(false);
    expect(client.getUser()).toBeNull();
  });
});
