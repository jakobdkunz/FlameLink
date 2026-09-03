import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function source(relativePath: string) {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

export default defineConfig({
  plugins: [react()],
  publicDir: source('../student-web/public'),
  resolve: {
    alias: {
      '@flamelink/ui': source('../../packages/ui/src/index.ts'),
      '@flamelink/lib': source('../../packages/lib/src/index.ts'),
      '@flamelink/convex-client': source('../../packages/convex-client/src/index.ts'),
      'next/navigation': source('./src/adapters/next-navigation.ts'),
      'next/link': source('./src/adapters/next-link.tsx'),
      'next/image': source('./src/adapters/next-image.tsx'),
      '@workos-inc/authkit-nextjs/components': source('./src/adapters/workos-next.ts'),
    },
    dedupe: ['react', 'react-dom', 'convex'],
  },
  define: {
    'process.env.NEXT_PUBLIC_DEMO_MODE': JSON.stringify('false'),
    'process.env.NEXT_PUBLIC_DEV_MODE': JSON.stringify('false'),
    'process.env.NEXT_PUBLIC_AUTH_DEBUG': JSON.stringify('false'),
    'process.env.NEXT_PUBLIC_DEBUG_HISTORY': JSON.stringify('false'),
    'process.env.NEXT_PUBLIC_CONVEX_URL': JSON.stringify(process.env.VITE_CONVEX_URL ?? ''),
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
