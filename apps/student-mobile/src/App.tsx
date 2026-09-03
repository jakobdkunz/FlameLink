import { useEffect } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { useAuth } from '@workos-inc/authkit-react';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { HiOutlineArrowRightOnRectangle } from 'react-icons/hi2';
import DashboardPage from '../../student-web/app/dashboard/page';
import MyAttendancePage from '../../student-web/app/my-attendance/page';
import { StudentHeaderRight } from '../../student-web/app/_components/StudentHeaderRight';
import { WordmarkLink } from '../../student-web/app/_components/WordmarkLink';
import { usePathname, useRouter } from './adapters/next-navigation';
import { openAuthUrl } from './native-auth';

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
        <div className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0 overflow-hidden"><WordmarkLink /></div>
          <div className="justify-self-end"><StudentHeaderRight /></div>
        </div>
      </header>
      <main className="mobile-safe-main relative z-0 min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-6 sm:px-6 sm:pb-8 sm:pt-8">
          {pathname === '/my-attendance' ? <MyAttendancePage /> : <DashboardPage />}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return <AuthenticatedMobileApp />;
}
