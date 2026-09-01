'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineArrowPathRoundedSquare,
  HiOutlineDocumentChartBar,
  HiOutlineEllipsisVertical,
  HiOutlineMapPin,
} from 'react-icons/hi2';

type AttendanceOptionsMenuProps = {
  disabled?: boolean;
  generating?: boolean;
  onGenerateNewCode: () => void | Promise<void>;
  onManualAttendance: () => void;
};

function MenuIcon({ children }: { children: ReactNode }) {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100/80 text-slate-600 dark:bg-white/5 dark:text-slate-300">
      {children}
    </span>
  );
}

export function AttendanceOptionsMenu({
  disabled = false,
  generating = false,
  onGenerateNewCode,
  onManualAttendance,
}: AttendanceOptionsMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function closeOnOutsideClick(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/70 bg-white/70 px-4 py-2 font-medium text-slate-900 shadow-lg shadow-slate-950/15 backdrop-blur-xl transition-colors hover:bg-white/85 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-neutral-900/70 dark:text-slate-100 dark:hover:bg-neutral-900/85 dark:focus:ring-slate-100 dark:focus:ring-offset-slate-900"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <HiOutlineEllipsisVertical aria-hidden="true" className="h-5 w-5" />
        Options
      </button>

      <div
        role="menu"
        className={`absolute bottom-full right-0 z-50 mb-3 w-72 origin-bottom-right overflow-hidden rounded-2xl border border-white/80 bg-white/90 p-1.5 text-left shadow-[0_20px_60px_rgba(15,23,42,0.24)] backdrop-blur-2xl transition duration-150 dark:border-white/15 dark:bg-neutral-900/90 ${
          open ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'
        }`}
      >
        <button
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100/80 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-100 dark:hover:bg-white/10"
          disabled={generating}
          onClick={() => {
            setOpen(false);
            void onGenerateNewCode();
          }}
        >
          <MenuIcon>
            <HiOutlineArrowPath aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          {generating ? 'Generating…' : 'Generate New Code'}
        </button>

        <button
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100/80 dark:text-slate-100 dark:hover:bg-white/10"
          onClick={() => {
            setOpen(false);
            onManualAttendance();
          }}
        >
          <MenuIcon>
            <HiOutlineDocumentChartBar aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          Manual Attendance
        </button>

        <button
          type="button"
          role="menuitem"
          disabled
          className="flex w-full cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 dark:text-slate-500"
        >
          <MenuIcon>
            <HiOutlineMapPin aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          <span className="flex-1">Location-based Attendance</span>
          <span aria-hidden="true" className="h-5 w-9 rounded-full bg-slate-200 p-0.5 dark:bg-neutral-700">
            <span className="block h-4 w-4 rounded-full bg-white/80 dark:bg-neutral-500" />
          </span>
        </button>

        <div className="mx-3 my-1 border-t border-slate-200/80 dark:border-white/10" />

        <button
          type="button"
          role="menuitem"
          disabled
          className="flex w-full cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 dark:text-slate-500"
        >
          <MenuIcon>
            <HiOutlineArrowPathRoundedSquare aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          Reset Attendance
        </button>
      </div>
    </div>
  );
}
