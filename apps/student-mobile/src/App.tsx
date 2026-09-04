import { useEffect, useLayoutEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { HiOutlineHome, HiOutlineCalendarDays, HiOutlineCog6Tooth } from 'react-icons/hi2';
import DashboardPage from '../../student-web/app/dashboard/page';
import MyAttendancePage from './AttendancePage';
import SettingsPage from './SettingsPage';
import Link from './adapters/next-link';
import { usePathname, useRouter } from './adapters/next-navigation';
import { useAuth } from './adapters/workos-next';
import { openAuthUrl } from './native-auth';
import { RetainedTabs } from './RetainedTabs';
import { useNativeChrome } from './native-chrome';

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
  const route = usePathname();
  const pathname = route.split('?')[0];
  const router = useRouter();
  const { isLoading, signOut, user } = useAuth();
  const shell = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const tabRoutes = useRef<Record<string, string>>({});
  useEffect(() => { tabRoutes.current = {}; }, [user?.id]);
  useEffect(() => { tabRoutes.current[pathname] = route; }, [pathname, route, user?.id]);
  const attendanceRoute = pathname === '/my-attendance' ? route : tabRoutes.current['/my-attendance'];
  const attendanceCourse = new URLSearchParams(attendanceRoute?.split('?')[1]).get('course');
  function selectTab(path: string) {
    if (!['/dashboard', '/my-attendance', '/settings'].includes(path)) return;
    if (CSS.supports('selector(:popover-open)')) {
      document.querySelectorAll<HTMLElement>(':popover-open').forEach(element => element.hidePopover());
    }
    router.replace(pathname === path ? path : tabRoutes.current[path] ?? path);
  }
  const nativeInsets = useNativeChrome(Boolean(user) && !isLoading, route, selectTab);
  useLayoutEffect(() => {
    if (nativeInsets) {
      shell.current?.style.setProperty('--mobile-header-height', `${nativeInsets.top}px`);
      shell.current?.style.setProperty('--mobile-nav-height', `${nativeInsets.bottom}px`);
      return;
    }
    if (!shell.current || !header.current || !navigation.current) return;
    const measure = () => {
      shell.current?.style.setProperty('--mobile-header-height', `${header.current?.getBoundingClientRect().height ?? 0}px`);
      shell.current?.style.setProperty('--mobile-nav-height', `${navigation.current?.getBoundingClientRect().height ?? 0}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header.current);
    observer.observe(navigation.current);
    return () => observer.disconnect();
  }, [isLoading, user?.id, nativeInsets]);

  useEffect(() => {
    const backListener = CapacitorApp.addListener('backButton', () => {
      if (route.startsWith('/my-attendance?')) router.back();
      else if (pathname !== '/dashboard') router.replace('/dashboard');
    });
    return () => { void backListener.then((listener) => listener.remove()); };
  }, [pathname, route, router]);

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
    <div ref={shell} className="relative flex h-dvh flex-col overflow-hidden bg-transparent dark:bg-transparent">
      {!nativeInsets && <header ref={header} className="mobile-safe-header mobile-glass-header absolute inset-x-0 top-0 z-10">
        <div className="flex justify-center px-4 py-3">
          <Link href="/dashboard" aria-label="FlameLink home" className="inline-flex items-center gap-1 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            <img src="/logo.svg" alt="" className="h-6 w-6" />FlameLink
          </Link>
        </div>
      </header>}
      <RetainedTabs key={user.id} active={pathname === '/settings' || pathname === '/my-attendance' ? pathname : '/dashboard'} pages={[
        { path: '/dashboard', content: <DashboardPage /> },
        { path: '/my-attendance', content: <MyAttendancePage selectedCourse={attendanceCourse} /> },
        { path: '/settings', content: <SettingsPage /> },
      ]} />
      {!nativeInsets && <nav ref={navigation} aria-label="Main navigation" className="mobile-tab-bar">
        {[
          { href: '/dashboard', label: 'Home', Icon: HiOutlineHome },
          { href: '/my-attendance', label: 'My Attendance', Icon: HiOutlineCalendarDays },
          { href: '/settings', label: 'Settings', Icon: HiOutlineCog6Tooth },
        ].map(({ href, label, Icon }) => (
          <Link key={href} href={href} onClick={(event) => {
            event.preventDefault();
            selectTab(href);
          }} aria-current={pathname === href ? 'page' : undefined} className="mobile-tab">
            <Icon aria-hidden="true" className="h-6 w-6" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>}
    </div>
  );
}

export default function App() {
  return <AuthenticatedMobileApp />;
}
