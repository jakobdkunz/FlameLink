import { Capacitor, registerPlugin } from '@capacitor/core';

export const NativeTheme = registerPlugin<{
  crossfade(options: { dark: boolean }): Promise<void>;
}>('ThemeTransition');

export function supportsNativeThemeTransition() {
  return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('ThemeTransition');
}
