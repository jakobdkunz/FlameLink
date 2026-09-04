import type { Config } from 'tailwindcss';
import preset from '@flamelink/config/tailwind-preset';

export default {
  future: { hoverOnlyWhenSupported: true },
  presets: [preset],
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    '../student-web/app/**/*.{ts,tsx}',
    '../../packages/ui/src/**/*.{ts,tsx}',
  ],
  safelist: [
    'gradient-1',
    'gradient-2',
    'gradient-3',
    'gradient-4',
    'gradient-5',
    'gradient-6',
    'gradient-7',
    'gradient-8',
    'gradient-9',
    'font-futuristic',
  ],
  theme: { extend: {} },
  plugins: [],
} satisfies Config;
