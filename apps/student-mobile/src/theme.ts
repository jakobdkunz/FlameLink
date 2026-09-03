import { NativeTheme, supportsNativeThemeTransition } from './native-theme';

type ThemePreference = 'light' | 'dark' | 'device';

declare global {
  interface Window {
    __theme?: { set: (preference: ThemePreference) => void };
  }
}

function isDarkTheme(preference: ThemePreference) {
  return preference === 'dark' ||
    (preference === 'device' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function applyTheme(preference: ThemePreference) {
  const dark = isDarkTheme(preference);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

export function initializeTheme() {
  let nativeQueue = Promise.resolve();
  let revision = 0;
  const preference = (localStorage.getItem('theme') as ThemePreference | null) ?? 'device';
  applyTheme(preference);
  window.__theme = {
    set(nextPreference) {
      localStorage.setItem('theme', nextPreference);
      if (supportsNativeThemeTransition()) {
        const request = ++revision;
        nativeQueue = nativeQueue.then(async () => {
          if (request !== revision) return;
          const dark = isDarkTheme(nextPreference);
          if (document.documentElement.classList.contains('dark') !== dark &&
              !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            try {
              await NativeTheme.crossfade({ dark });
            } catch {
              // A missing native snapshot must not prevent changing themes.
            }
          }
          applyTheme(nextPreference);
        });
        return;
      }
      const alreadyApplied = document.documentElement.classList.contains('dark') === isDarkTheme(nextPreference);
      if (alreadyApplied || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyTheme(nextPreference);
        return;
      }
      try {
        const transition = document.startViewTransition(() => applyTheme(nextPreference));
        // Interrupted transitions still apply the theme, but reject `ready`.
        void transition.ready.catch(() => {});
      } catch {
        applyTheme(nextPreference);
      }
    },
  };

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const handleDeviceTheme = () => {
    if ((localStorage.getItem('theme') ?? 'device') === 'device') window.__theme?.set('device');
  };
  media.addEventListener('change', handleDeviceTheme);
}
