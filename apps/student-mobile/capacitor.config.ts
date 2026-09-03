import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.flamelink.student',
  appName: 'FlameLink',
  webDir: 'dist',
  ios: {
    // CSS owns safe-area spacing; native insets would add it a second time.
    contentInset: 'never',
  },
  android: {
    backgroundColor: '#f8fafc',
  },
};

export default config;
