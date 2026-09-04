import { useEffect } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { HiOutlineHome, HiOutlineCalendarDays, HiOutlineCog6Tooth } from 'react-icons/hi2';
import DashboardPage from '../../student-web/app/dashboard/page';
import MyAttendancePage from '../../student-web/app/my-attendance/page';
import SettingsPage from './SettingsPage';
import Link from './adapters/next-link';
import { usePathname, useRouter } from './adapters/next-navigation';
import { useAuth } from './adapters/workos-next';
import { openAuthUrl } from './native-auth';
import { RetainedTabs } from './RetainedTabs';

function SignInScreen() {
  const { getSignInUrl, getSignUpUrl } = useAuth();
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-50 p-5 dark:bg-neutral-950">
      <Card className="w-full max-w-md space-y-5 p-6 text-center">
        <div className="mx-auto flex items-center justify-center gap-2">
          <img src="/logo.svg" alt="" className="h-8 w-8" />
          <span className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">FlameLink</span>
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">Student</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">Sign in to check attendance and join live class activities.</p>
        </div>
        <Button className="w-full" onClick={() => void openAuthUrl(getSignInUrl)}>Sign In</Button>
        <Button className="w-full" variant="secondary" onClick={() => void openAuthUrl(getSignUpUrl)}>Create Account</Button>
      </Card>
    </div>
  );
}

function AuthenticatedMobileApp() {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoading, signOut, user } = useAuth();

  useEffect(() => {
    const backListener = CapacitorApp.addListener('backButton', () => {
      if (pathname !== '/dashboard') router.replace('/dashboard');
    });
    return () => { void backListener.then((listener) => listener.remove()); };
  }, [pathname, router]);

  useEffect(() => {
    if (pathname === '/logout' && user) signOut({ returnTo: window.location.origin });
  }, [pathname, signOut, user]);

  if (isLoading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-slate-50 dark:bg-neutral-950">
        <Skeleton className="h-10 w-40" />
      </div>
    );
  }
  if (!user) return <SignInScreen />;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-transparent dark:bg-transparent">
      <header className="mobile-safe-header relative z-10 shrink-0 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/80">
        <div className="flex justify-center px-4 py-3">
          <Link href="/dashboard" aria-label="FlameLink home" className="inline-flex items-center gap-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            <img src="/logo.svg" alt="" className="h-6 w-6" />FlameLink
          </Link>
        </div>
      </header>
      <RetainedTabs key={user.id} active={pathname === '/settings' || pathname === '/my-attendance' ? pathname : '/dashboard'} pages={[
        { path: '/dashboard', content: <DashboardPage /> },
        { path: '/my-attendance', content: <MyAttendancePage /> },
        { path: '/settings', content: <SettingsPage /> },
      ]} />
      <nav aria-label="Main navigation" className="mobile-tab-bar">
        {[
          { href: '/dashboard', label: 'Home', Icon: HiOutlineHome },
          { href: '/my-attendance', label: 'My Attendance', Icon: HiOutlineCalendarDays },
          { href: '/settings', label: 'Settings', Icon: HiOutlineCog6Tooth },
        ].map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} className="mobile-tab">
            <Icon aria-hidden="true" className="h-6 w-6" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  return <AuthenticatedMobileApp />;
}
