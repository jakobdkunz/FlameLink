import type { Metadata } from 'next';
import Script from 'next/script';
import './globals.css';
import { Orbitron } from 'next/font/google';
import { RuntimeErrorGuard } from './_components/runtime-error-guard';

export const metadata: Metadata = {
  title: 'FlameLink LTI Gateway',
  description: 'Canvas launch gateway for FlameLink',
};

export const dynamic = 'force-dynamic';

const orbitron = Orbitron({
  subsets: ['latin'],
  weight: ['400', '700', '900'],
  display: 'swap',
  variable: '--font-orbitron',
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={orbitron.variable} suppressHydrationWarning>
      <head>
        <Script id="initial-theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: `
          (function(){
            try {
              var uaMobile = (navigator.userAgentData && navigator.userAgentData.mobile) || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
              var deviceDefault = uaMobile ? 'device' : 'light';
              var pref = localStorage.getItem('theme') || deviceDefault;
              var isDark = pref === 'dark' || (pref === 'device' && window.matchMedia('(prefers-color-scheme: dark)').matches);
              var root = document.documentElement;
              if (isDark) { root.classList.add('dark'); root.style.colorScheme = 'dark'; } else { root.classList.remove('dark'); root.style.colorScheme = 'light'; }
            } catch (e) {}
          })();
        ` }} />
      </head>
      <body>
        <RuntimeErrorGuard>{children}</RuntimeErrorGuard>
        <Script src="/theme.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
