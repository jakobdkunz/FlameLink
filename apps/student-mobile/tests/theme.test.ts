import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { nativeSupported, nativeCrossfade } = vi.hoisted(() => ({
  nativeSupported: vi.fn(), nativeCrossfade: vi.fn(),
}));
vi.mock('../src/native-theme', () => ({
  supportsNativeThemeTransition: nativeSupported,
  NativeTheme: { crossfade: nativeCrossfade },
}));
import { initializeTheme } from '../src/theme';

let classes: Set<string>;
let preferences: Map<string, string>;
let reduceMotion: boolean;
let deviceDark: boolean;
let transition: ReturnType<typeof vi.fn>;
let deviceThemeChanged: () => void;

beforeEach(() => {
  nativeSupported.mockReset().mockReturnValue(false);
  nativeCrossfade.mockReset().mockResolvedValue(undefined);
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
      addEventListener: (_event: string, listener: () => void) => {
        if (query === '(prefers-color-scheme: dark)') deviceThemeChanged = listener;
      },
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
  it('crossfades system appearance changes when following Device', async () => {
    nativeSupported.mockReturnValue(true);
    initializeTheme();
    deviceDark = true;
    deviceThemeChanged();
    await vi.waitFor(() => expect(classes.has('dark')).toBe(true));
    expect(nativeCrossfade).toHaveBeenCalledWith({ dark: true });
    deviceDark = false;
    deviceThemeChanged();
    await vi.waitFor(() => expect(classes.has('dark')).toBe(false));
    expect(nativeCrossfade).toHaveBeenLastCalledWith({ dark: false });
    expect(preferences.get('theme')).toBe('device');
  });

  it('ignores system appearance changes with an explicit theme preference', () => {
    nativeSupported.mockReturnValue(true);
    preferences.set('theme', 'light');
    initializeTheme();
    deviceDark = true;
    deviceThemeChanged();
    expect(classes.has('dark')).toBe(false);
    expect(nativeCrossfade).not.toHaveBeenCalled();
    expect(preferences.get('theme')).toBe('light');
  });

  it('uses UIKit instead of a web transition on supported iOS builds', async () => {
    nativeSupported.mockReturnValue(true);
    initializeTheme();
    window.__theme!.set('dark');
    await vi.waitFor(() => expect(classes.has('dark')).toBe(true));
    expect(nativeCrossfade).toHaveBeenCalledWith({ dark: true });
    expect(transition).not.toHaveBeenCalled();
  });

  it('still applies the theme if the native bridge fails', async () => {
    nativeSupported.mockReturnValue(true);
    nativeCrossfade.mockRejectedValue(new Error('Snapshot unavailable'));
    initializeTheme();
    window.__theme!.set('dark');
    await vi.waitFor(() => expect(classes.has('dark')).toBe(true));
  });

  it('skips native animation for reduced motion', async () => {
    nativeSupported.mockReturnValue(true);
    reduceMotion = true;
    initializeTheme();
    window.__theme!.set('dark');
    await vi.waitFor(() => expect(classes.has('dark')).toBe(true));
    expect(nativeCrossfade).not.toHaveBeenCalled();
  });

  it('serializes native changes so the last selection wins during a fade', async () => {
    nativeSupported.mockReturnValue(true);
    let finish!: () => void;
    nativeCrossfade.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    initializeTheme();
    window.__theme!.set('dark');
    await Promise.resolve();
    window.__theme!.set('light');
    expect(nativeCrossfade).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => expect(nativeCrossfade).toHaveBeenCalledTimes(2));
    expect(nativeCrossfade).toHaveBeenLastCalledWith({ dark: false });
    expect(classes.has('dark')).toBe(false);
    expect(preferences.get('theme')).toBe('light');
  });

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
