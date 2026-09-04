import { useSyncExternalStore } from 'react';
import { transitionAttendanceRoute } from '../route-transition';

const listeners = new Set<() => void>();

function currentPath() {
  const hashPath = window.location.hash.replace(/^#/, '');
  if (hashPath.startsWith('/')) return hashPath;

  // Shared standalone code still uses a full navigation for logout.
  return window.location.pathname === '/logout' ? '/logout' : '/dashboard';
}

function emitNavigation() {
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', emitNavigation);
  window.addEventListener('popstate', emitNavigation);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function navigate(path: string, replace = false) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const nextUrl = `${window.location.pathname}${window.location.search}#${normalized}`;
  transitionAttendanceRoute(currentPath(), normalized, () => {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', nextUrl);
    emitNavigation();
  });
}

export function usePathname() {
  return useSyncExternalStore(subscribe, currentPath, () => '/dashboard');
}

const router = {
  push: (path: string) => navigate(path),
  replace: (path: string) => navigate(path, true),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => window.location.reload(),
  prefetch: async () => undefined,
};

export function useRouter() {
  return router;
}

export function useSearchParams() {
  usePathname();
  const hash = window.location.hash;
  const queryStart = hash.indexOf('?');
  return new URLSearchParams(queryStart >= 0 ? hash.slice(queryStart + 1) : '');
}

export function redirect(path: string): never {
  navigate(path, true);
  throw new Error(`Redirected to ${path}`);
}
