type ThemePreference = 'light' | 'dark' | 'device';

declare global {
  interface Window {
    __theme?: { set: (preference: ThemePreference) => void };
  }
}

function applyTheme(preference: ThemePreference) {
  const dark = preference === 'dark' ||
    (preference === 'device' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

export function initializeTheme() {
  const preference = (localStorage.getItem('theme') as ThemePreference | null) ?? 'device';
  applyTheme(preference);
  window.__theme = {
    set(nextPreference) {
      localStorage.setItem('theme', nextPreference);
      applyTheme(nextPreference);
    },
  };

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const handleDeviceTheme = () => {
    if ((localStorage.getItem('theme') ?? 'device') === 'device') applyTheme('device');
  };
  media.addEventListener('change', handleDeviceTheme);
}
