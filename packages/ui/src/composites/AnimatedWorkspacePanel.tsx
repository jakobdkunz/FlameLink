'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { HiOutlineArrowLeft } from 'react-icons/hi2';

export type AnimatedWorkspacePanelProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
};

const EXIT_DURATION_MS = 280;

export function AnimatedWorkspacePanel({
  open,
  title,
  onClose,
  children,
}: AnimatedWorkspacePanelProps) {
  const [portalElement, setPortalElement] = React.useState<HTMLElement | null>(null);
  const [mounted, setMounted] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    setPortalElement(document.body);
  }, []);

  React.useLayoutEffect(() => {
    let frame = 0;
    let nextFrame = 0;
    let timeout = 0;

    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setMounted(true);
      setVisible(false);
      frame = window.requestAnimationFrame(() => {
        nextFrame = window.requestAnimationFrame(() => {
          setVisible(true);
          closeButtonRef.current?.focus({ preventScroll: true });
        });
      });
    } else {
      setVisible(false);
      timeout = window.setTimeout(() => {
        setMounted(false);
        previousFocusRef.current?.focus({ preventScroll: true });
      }, EXIT_DURATION_MS);
    }

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (nextFrame) window.cancelAnimationFrame(nextFrame);
      if (timeout) window.clearTimeout(timeout);
    };
  }, [open]);

  React.useEffect(() => {
    if (!mounted) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mounted]);

  React.useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  if (!mounted || !portalElement) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[900] transition-colors motion-reduce:transition-none ${
        visible ? 'bg-slate-950/25' : 'bg-slate-950/0'
      }`}
      style={{
        transitionDuration: visible ? '220ms' : `${EXIT_DURATION_MS}ms`,
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <section
        aria-label={title}
        aria-modal="true"
        role="dialog"
        className={`absolute inset-x-0 bottom-0 top-1 flex flex-col overflow-hidden rounded-t-3xl border border-white/60 bg-slate-50/95 shadow-[0_-24px_80px_rgba(15,23,42,0.24)] backdrop-blur-2xl transition-[transform,opacity] motion-reduce:transition-none sm:inset-x-3 sm:bottom-3 sm:top-3 sm:rounded-3xl dark:border-white/10 dark:bg-neutral-950/95 ${
          visible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-8 scale-[0.99] opacity-0'
        }`}
        style={{
          transitionDuration: visible ? '420ms' : `${EXIT_DURATION_MS}ms`,
          transitionTimingFunction: visible
            ? 'cubic-bezier(0.16, 1, 0.3, 1)'
            : 'cubic-bezier(0.4, 0, 1, 1)',
          willChange: 'transform, opacity',
        }}
      >
        <header className="relative z-10 grid min-h-16 shrink-0 grid-cols-[5rem_minmax(0,1fr)_5rem] items-center border-b border-slate-200/80 bg-white/70 px-3 backdrop-blur-xl sm:grid-cols-[6rem_minmax(0,1fr)_6rem] sm:px-5 dark:border-white/10 dark:bg-neutral-950/70">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200/70 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <HiOutlineArrowLeft className="h-5 w-5" aria-hidden="true" />
            Back
          </button>
          <h1 className="min-w-0 select-text truncate px-2 text-center text-base font-semibold text-slate-900 sm:text-lg dark:text-white" title={title}>
            {title}
          </h1>
          <div aria-hidden="true" />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-screen-2xl px-4 py-5 sm:px-6 sm:py-6">
            {children}
          </div>
        </div>
      </section>
    </div>,
    portalElement
  );
}
