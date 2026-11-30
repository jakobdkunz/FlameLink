import type { Metadata } from 'next';
import { DM_Sans, Barlow_Condensed } from 'next/font/google';
import { SiteHeader } from './_components/site-header';
import { SiteFooter } from './_components/site-chrome';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'FlameLink — Attendance, right inside Canvas', template: '%s | FlameLink' },
  description:
    'Modern attendance for universities that use Canvas. Location-verified check-ins, connected rosters, and live classroom engagement, all inside your LMS.',
};

const sans = DM_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const display = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600'],
  display: 'swap',
  variable: '--font-display',
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
