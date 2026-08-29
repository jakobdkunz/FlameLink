'use client';

import { useEffect, useState } from 'react';

export function FullscreenButton({ showLabel = false }: { showLabel?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSupported(
      typeof document.documentElement.requestFullscreen === 'function'
      && typeof document.exitFullscreen === 'function'
    );

    const syncFullscreenState = () => {
      const isFullscreen = Boolean(document.fullscreenElement);
      setFullscreen(isFullscreen);
      setFailed(false);
    };
    const reportFullscreenError = () => setFailed(true);

    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('fullscreenerror', reportFullscreenError);
    syncFullscreenState();
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('fullscreenerror', reportFullscreenError);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch((error) => {
          console.warn('Unable to exit fullscreen while leaving Take Attendance', error);
        });
      }
    };
  }, []);

  if (!supported) return null;

  const label = failed
    ? 'Fullscreen was blocked. Check browser or Canvas permissions and try again.'
    : fullscreen
      ? 'Exit fullscreen'
      : 'Enter fullscreen';

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-10 shrink-0 items-center justify-center rounded-xl border text-slate-800 shadow-lg shadow-slate-900/10 backdrop-blur-xl backdrop-saturate-150 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:text-neutral-100 ${showLabel ? 'w-auto gap-2 px-3' : 'w-10'} ${failed ? 'border-amber-300 bg-amber-50/80 hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950/70 dark:hover:bg-amber-950' : 'border-white/70 bg-white/60 hover:bg-white/75 dark:border-white/10 dark:bg-neutral-900/60 dark:hover:bg-neutral-900/75'}`}
      onClick={async () => {
        setFailed(false);
        try {
          if (document.fullscreenElement) {
            await document.exitFullscreen();
          } else {
            await document.documentElement.requestFullscreen();
          }
        } catch (error) {
          console.warn('Unable to change fullscreen state', error);
          setFailed(true);
        }
      }}
    >
      {fullscreen ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
          <path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
          <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" />
        </svg>
      )}
      {showLabel ? <span className="attendance-fullscreen-label text-sm font-medium">{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span> : null}
    </button>
  );
}
