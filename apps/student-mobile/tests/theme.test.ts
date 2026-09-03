import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeTheme } from '../src/theme';

let classes: Set<string>;
let preferences: Map<string, string>;
let reduceMotion: boolean;
let deviceDark: boolean;
let transition: ReturnType<typeof vi.fn>;

beforeEach(() => {
  classes = new Set();
  preferences = new Map();
  reduceMotion = false;
  deviceDark = false;
  transition = vi.fn((update: () => void) => {
    update();
    return { ready: Promise.resolve() };
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => preferences.get(key) ?? null,
    setItem: (key: string, value: string) => { preferences.set(key, value); },
  });
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({
      matches: query.includes('reduced-motion') ? reduceMotion : deviceDark,
      addEventListener: vi.fn(),
    }),
  });
  vi.stubGlobal('document', {
    startViewTransition: transition,
    documentElement: {
      style: {},
      classList: {
        contains: (value: string) => classes.has(value),
        toggle: (value: string, enabled: boolean) => enabled ? classes.add(value) : classes.delete(value),
      },
    },
  });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('mobile theme transitions', () => {
  it('applies the saved theme on startup without animating', () => {
    preferences.set('theme', 'dark');
    initializeTheme();
    expect(classes.has('dark')).toBe(true);
    expect(transition).not.toHaveBeenCalled();
  });

  it('animates both light-to-dark and dark-to-light changes', () => {
    initializeTheme();
    window.__theme!.set('dark');
    expect(classes.has('dark')).toBe(true);
    expect(preferences.get('theme')).toBe('dark');
    window.__theme!.set('light');
    expect(classes.has('dark')).toBe(false);
    expect(transition).toHaveBeenCalledTimes(2);
  });

  it('persists Device without animating when the effective theme is unchanged', () => {
    preferences.set('theme', 'light');
    initializeTheme();
    window.__theme!.set('device');
    expect(preferences.get('theme')).toBe('device');
    expect(transition).not.toHaveBeenCalled();
  });

  it('honors reduced motion', () => {
    reduceMotion = true;
    initializeTheme();
    window.__theme!.set('dark');
    expect(classes.has('dark')).toBe(true);
    expect(transition).not.toHaveBeenCalled();
  });

  it('still changes themes when the WebView does not support transitions', () => {
    Object.assign(document, { startViewTransition: undefined });
    initializeTheme();
    window.__theme!.set('dark');
    expect(classes.has('dark')).toBe(true);
  });

  it('handles a skipped animation without an unhandled rejection', async () => {
    transition.mockImplementation((update: () => void) => {
      update();
      return { ready: Promise.reject(new Error('Transition skipped')) };
    });
    initializeTheme();
    window.__theme!.set('dark');
    await Promise.resolve();
    expect(classes.has('dark')).toBe(true);
  });
});
