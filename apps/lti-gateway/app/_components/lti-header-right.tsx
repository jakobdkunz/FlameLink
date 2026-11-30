'use client';

import { useEffect, useRef, useState } from 'react';
import { HiOutlineUserCircle } from 'react-icons/hi2';
import { MdDarkMode, MdLightMode, MdPhoneIphone } from 'react-icons/md';

type LtiHeaderRightProps = {
  name?: string | null;
};

export function LtiHeaderRight({ name }: LtiHeaderRightProps) {
  const [open, setOpen] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  type ThemePref = 'light' | 'dark' | 'device';
  const setTheme = (pref: ThemePref) => {
    const w = window as unknown as { __theme?: { set: (p: ThemePref) => void } };
    w.__theme?.set(pref);
  };

  useEffect(() => {
    setIsClient(true);
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  if (!isClient) {
    return (
      <div aria-hidden="true" className="opacity-0 pointer-events-none select-none">
        <button tabIndex={-1} className="text-sm">Profile</button>
      </div>
    );
  }

  return (
    <div className="relative" ref={dropdownRef} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button
        ref={triggerRef}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="text-sm text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 transition inline-flex items-center gap-2"
      >
        <HiOutlineUserCircle className="h-5 w-5" />
        {name || 'Profile'}
      </button>
      <div
        ref={(element) => { if (element) element.inert = !open; }}
        aria-hidden={!open}
        className={`absolute right-0 mt-2 w-56 rounded-lg border bg-white dark:bg-neutral-900 dark:border-neutral-800 shadow-md origin-top-right transition-all duration-150 z-[60] ${
          open ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'
        }`}
      >
        <div className="px-3 py-2 text-xs uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Appearance</div>
        <div className="px-1 pb-2">
          <button className="flex w-full items-center gap-2 px-2 py-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-sm" onClick={() => { setOpen(false); setTheme('light'); }}>
            <MdLightMode className="h-4 w-4" /> Light
          </button>
          <button className="flex w-full items-center gap-2 px-2 py-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-sm" onClick={() => { setOpen(false); setTheme('dark'); }}>
            <MdDarkMode className="h-4 w-4" /> Dark
          </button>
          <button className="flex w-full items-center gap-2 px-2 py-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-sm" onClick={() => { setOpen(false); setTheme('device'); }}>
            <MdPhoneIphone className="h-4 w-4" /> Device
          </button>
        </div>
      </div>
    </div>
  );
}
