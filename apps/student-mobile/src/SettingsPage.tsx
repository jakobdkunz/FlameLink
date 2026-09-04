import { useRef, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@flamelink/convex-client';
import { useAuth } from './adapters/workos-next';

type ThemePreference = 'light' | 'dark' | 'device';

export default function SettingsPage() {
  const profile = useQuery(api.functions.auth.getCurrentUser, {});
  const { signOut } = useAuth();
  const [theme, setTheme] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('theme');
    return saved === 'light' || saved === 'dark' ? saved : 'device';
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const logoutInFlight = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function logout() {
    if (logoutInFlight.current) return;
    logoutInFlight.current = true;
    setLoggingOut(true);
    setError(null);
    try {
      await signOut({ returnTo: '/' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to log out. Please try again.');
    } finally {
      logoutInFlight.current = false;
      setLoggingOut(false);
    }
  }

  return (
    <section className="mobile-settings">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <section aria-labelledby="profile-heading">
        <h2 id="profile-heading" className="mobile-settings-heading">Profile</h2>
        <dl className="mobile-settings-group">
          {[
            ['First name', profile?.firstName],
            ['Last name', profile?.lastName],
            ['Email', profile?.email],
          ].map(([label, value]) => (
            <div className="mobile-settings-row" key={label}>
              <dt>{label}</dt>
              <dd className="mobile-settings-value">
                {profile === undefined ? <span className="inline-block h-4 w-24 animate-pulse rounded bg-slate-200 dark:bg-neutral-700" aria-label="Loading" /> : value || 'Not provided'}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mobile-settings-note">These details are managed by your organization.</p>
        {profile && <p className="mobile-settings-note break-all select-text">User ID: {profile._id}</p>}
      </section>
      <section aria-labelledby="appearance-heading">
        <h2 id="appearance-heading" className="mobile-settings-heading">Appearance</h2>
        <div className="mobile-settings-group">
          <div className="mobile-settings-row">
            <label htmlFor="mobile-theme">Theme</label>
            <select id="mobile-theme" value={theme} onChange={(event) => {
              const next = event.target.value as ThemePreference;
              setTheme(next);
              window.__theme?.set(next);
            }}>
              <option value="device">Device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>
      </section>
      <button className="mobile-logout" onClick={() => {
        setError(null);
        dialog.current?.showModal();
        // Announce the dialog without making a touch user's Cancel button look selected.
        dialog.current?.focus();
      }}>Log Out</button>
      <dialog ref={dialog} tabIndex={-1} className="mobile-logout-dialog" aria-labelledby="logout-heading" aria-describedby="logout-description" onCancel={(event) => {
        if (logoutInFlight.current) event.preventDefault();
      }}>
        <h2 id="logout-heading" className="text-xl font-semibold">Log out?</h2>
        <p id="logout-description" className="mt-2 text-sm text-slate-600 dark:text-slate-300">You will need to sign in again to use FlameLink.</p>
        {error && <p role="alert" className="mt-3 break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button className="rounded-xl px-4 py-3" disabled={loggingOut} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="rounded-xl bg-red-600 px-4 py-3 font-medium text-white disabled:opacity-50" disabled={loggingOut} onClick={() => void logout()}>{loggingOut ? 'Logging out...' : 'Log Out'}</button>
        </div>
      </dialog>
    </section>
  );
}
