'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineDocumentChartBar,
  HiOutlineEllipsisVertical,
  HiOutlineMapPin,
  HiOutlineTrash,
} from 'react-icons/hi2';
import { Button } from '../primitives/Button';
import { Card } from '../primitives/Card';
import { Modal } from '../primitives/Modal';

type AttendanceOptionsMenuProps = {
  disabled?: boolean;
  generating?: boolean;
  onGenerateNewCode: () => void | Promise<void>;
  onManualAttendance: () => void;
  onResetAttendance: () => unknown | Promise<unknown>;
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
  onResetAttendance,
}: AttendanceOptionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function closeOnOutsideClick(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
    }

    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  async function confirmReset() {
    setResetting(true);
    setResetError(null);
    try {
      await onResetAttendance();
      setResetConfirmOpen(false);
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'Unable to reset attendance');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="relative" ref={menuRef} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/70 bg-white/70 px-4 py-2 font-medium text-slate-900 shadow-lg shadow-slate-950/15 backdrop-blur-xl transition-colors hover:bg-white/85 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-neutral-900/70 dark:text-slate-100 dark:hover:bg-neutral-900/85 dark:focus:ring-slate-100 dark:focus:ring-offset-slate-900"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <HiOutlineEllipsisVertical aria-hidden="true" className="h-5 w-5" />
        Options
      </button>

      <div
        ref={(element) => { if (element) element.inert = !open; }}
        aria-hidden={!open}
        className={`absolute bottom-full right-0 z-50 mb-3 w-72 origin-bottom-right overflow-hidden rounded-2xl border border-white/80 bg-white/90 p-1.5 text-left shadow-[0_20px_60px_rgba(15,23,42,0.24)] backdrop-blur-2xl transition duration-150 dark:border-white/15 dark:bg-neutral-900/90 ${
          open ? 'scale-100 opacity-100' : 'pointer-events-none scale-95 opacity-0'
        }`}
      >
        <button
          type="button"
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
          disabled
          className="flex w-full cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 dark:text-slate-500"
        >
          <MenuIcon>
            <HiOutlineMapPin aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          <span className="flex-1 text-left">Verify Location</span>
          <span aria-hidden="true" className="h-5 w-9 rounded-full bg-slate-200 p-0.5 dark:bg-neutral-700">
            <span className="block h-4 w-4 rounded-full bg-white/80 dark:bg-neutral-500" />
          </span>
        </button>

        <div className="mx-3 my-1 border-t border-slate-200/80 dark:border-white/10" />

        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
          onClick={() => {
            setOpen(false);
            setResetError(null);
            setResetConfirmOpen(true);
          }}
        >
          <MenuIcon>
            <HiOutlineTrash aria-hidden="true" className="h-5 w-5" />
          </MenuIcon>
          Reset Attendance
        </button>
      </div>

      <Modal
        open={resetConfirmOpen}
        ariaLabel="Reset today's attendance"
        onClose={() => {
          if (!resetting) {
            setResetConfirmOpen(false);
            setResetError(null);
          }
        }}
      >
        <Card className="w-[min(92vw,30rem)] p-6 text-left text-slate-900 dark:text-slate-100">
          <h2 className="text-xl font-semibold">Reset today&apos;s attendance?</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
            This will clear today&apos;s attendance records for this course, even those you manually changed.
          </p>
          {resetError ? (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {resetError}
            </div>
          ) : null}
          <div className="mt-6 flex justify-end gap-3">
            <Button
              variant="ghost"
              disabled={resetting}
              onClick={() => {
                setResetConfirmOpen(false);
                setResetError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              className="!bg-red-600 hover:!bg-red-700 focus:!ring-red-600"
              disabled={resetting}
              onClick={() => void confirmReset()}
            >
              {resetting ? 'Resetting…' : 'Reset Attendance'}
            </Button>
          </div>
        </Card>
      </Modal>
    </div>
  );
}
