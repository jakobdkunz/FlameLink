'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { ATTENDANCE_CODE_LENGTH, createEmptyAttendanceCodeDigits, isValidAttendanceCode } from '@flamelink/lib';
import { useMutation } from 'convex/react';
import { HiOutlineUserGroup } from 'react-icons/hi2';
import { useLtiClientSession } from '../../../_components/lti-convex-provider';
import { StudentCanvasActivities } from './StudentCanvasActivities';

type CheckInResult = {
  ok?: boolean;
  error?: string;
  blockedUntil?: number;
};

function BlockedBanner({ blockedUntil, onUnblock }: { blockedUntil: number; onUnblock: () => void }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const remainingMs = Math.max(0, blockedUntil - now);
  useEffect(() => {
    if (remainingMs <= 0) onUnblock();
  }, [onUnblock, remainingMs]);

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');

  return (
    <div className="mt-3 w-full rounded-lg bg-amber-50 border border-amber-200 text-amber-900 p-2 text-sm text-center">
      Too many attempts. Try again in {minutes}:{seconds} or ask your instructor to mark your attendance manually.
    </div>
  );
}

export function StudentCanvasCourse({
  courseId,
  studentName,
  courseTitle,
  activeGradient,
}: {
  courseId: string;
  studentName: string;
  courseTitle: string;
  activeGradient?: string;
}) {
  const input0Ref = useRef<HTMLInputElement>(null);
  const input1Ref = useRef<HTMLInputElement>(null);
  const input2Ref = useRef<HTMLInputElement>(null);
  const input3Ref = useRef<HTMLInputElement>(null);
  const inputRefs = useMemo(() => [input0Ref, input1Ref, input2Ref, input3Ref], []);
  const [digits, setDigits] = useState(createEmptyAttendanceCodeDigits);
  const [checking, setChecking] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const lastSubmittedRef = useRef<string | null>(null);
  const { session, error: sessionError } = useLtiClientSession();
  const checkInCanvasAttendance = useMutation(api.functions.canvas.checkInCanvasAttendance);

  const submitCode = useCallback(
    async (attendanceCode: string) => {
      if (checking) return;
      if (!isValidAttendanceCode(attendanceCode)) return;

      setChecking(true);
      setConfirmMessage(null);
      setErrorMessage(null);

      try {
        if (!session) {
          window.location.href = `/dev/session/student?courseId=${encodeURIComponent(courseId)}`;
          return;
        }
        const result = await checkInCanvasAttendance({
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          attendanceCode,
        }) as CheckInResult;
        if (result.ok) {
          setConfirmMessage('Checked in successfully!');
          setDigits(createEmptyAttendanceCodeDigits());
          setBlockedUntil(null);
          window.setTimeout(() => inputRefs[0].current?.focus(), 0);
        } else if (result.error && /already checked in/i.test(result.error)) {
          setConfirmMessage('You already checked in for this class.');
          setDigits(createEmptyAttendanceCodeDigits());
          setBlockedUntil(null);
        } else {
          setErrorMessage(result.error || 'Failed to check in. Please try again.');
          if (typeof result.blockedUntil === 'number') {
            setBlockedUntil(result.blockedUntil);
          }
        }
      } catch {
        setErrorMessage('Failed to check in. Please try again.');
      } finally {
        setChecking(false);
      }
    },
    [checkInCanvasAttendance, checking, courseId, inputRefs, session]
  );

  useEffect(() => {
    const code = digits.join('');
    if (!digits.every((digit) => /^[0-9]$/.test(digit))) return;
    if (code === lastSubmittedRef.current) return;
    lastSubmittedRef.current = code;
    void submitCode(code);
  }, [digits, submitCode]);

  function handleDigitChange(index: number, value: string) {
    const digit = value.replace(/\D/g, '').slice(0, 1);
    lastSubmittedRef.current = null;
    setDigits((previous) => {
      const next = [...previous];
      next[index] = digit;
      return next;
    });
    if (digit && index < inputRefs.length - 1) {
      inputRefs[index + 1].current?.focus();
    }
  }

  function handleKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs[index - 1].current?.focus();
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pastedDigits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, ATTENDANCE_CODE_LENGTH).split('');
    if (pastedDigits.length === 0) return;
    lastSubmittedRef.current = null;
    setDigits((previous) => {
      const next = [...previous];
      pastedDigits.forEach((digit, index) => {
        next[index] = digit;
      });
      return next;
    });
    inputRefs[Math.min(pastedDigits.length, ATTENDANCE_CODE_LENGTH) - 1].current?.focus();
  }

  const blocked = Boolean(blockedUntil && blockedUntil > Date.now());
  const gradientClass = activeGradient || 'gradient-1';

  return (
    <div className="space-y-6">
      <div className="text-center">
        <div className="text-xl font-semibold">Welcome, {studentName}!</div>
      </div>

      <Card className="p-6 space-y-3">
        <div className="text-center">
          <div className="font-medium">Attendance</div>
          <div className="text-neutral-600 dark:text-neutral-400 text-sm">Enter the code you see on the board:</div>
        </div>
        <div className="flex items-center justify-center gap-3">
          <HiOutlineUserGroup className="w-10 h-10 text-slate-900 dark:text-slate-100" />
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={inputRefs[index]}
              className={`w-12 h-12 text-center text-xl rounded-xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-neutral-400 dark:placeholder:text-neutral-500 ${checking || blocked ? 'bg-neutral-100 text-neutral-500 border-neutral-200 dark:bg-neutral-900 dark:text-neutral-500 dark:border-neutral-700' : 'bg-white text-neutral-900 border-neutral-300 dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-700'}`}
              inputMode="numeric"
              pattern="\\d*"
              maxLength={1}
              value={digit}
              placeholder={String(index + 1)}
              disabled={checking || blocked}
              onChange={(event) => handleDigitChange(index, event.target.value)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onPaste={index === 0 ? handlePaste : undefined}
            />
          ))}
        </div>
        {blockedUntil && blockedUntil > Date.now() && (
          <BlockedBanner
            blockedUntil={blockedUntil}
            onUnblock={() => {
              setBlockedUntil(null);
              lastSubmittedRef.current = null;
            }}
          />
        )}
        {confirmMessage && (
          <div className="text-green-700 bg-green-50 border border-green-200 rounded-lg p-3 dark:text-green-200 dark:bg-green-900/30 dark:border-green-800">{confirmMessage}</div>
        )}
        {(errorMessage || sessionError) && !blocked && (
          <div className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 dark:text-red-200 dark:bg-red-900/30 dark:border-red-800">{errorMessage || sessionError}</div>
        )}
        <div className="flex items-center justify-center">
          <button className="text-blue-500 dark:text-blue-400 font-medium hover:underline" onClick={() => { window.location.href = `/course/${encodeURIComponent(courseId)}/student/my-attendance`; }}>
            My attendance →
          </button>
        </div>
      </Card>

      <StudentCanvasActivities />

      <div className="flex items-center justify-between">
        <div className="text-slate-600 dark:text-slate-300 text-sm">My courses</div>
        <button className="text-blue-500 text-sm font-medium hover:underline">+ Enter Join Code</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        <Card className="p-3 sm:p-4 flex flex-col overflow-hidden group">
          <div className={`aspect-[3/2] rounded-lg ${gradientClass} mb-3 sm:mb-4 text-white relative overflow-hidden grid place-items-center`}>
            <div className="absolute inset-0 bg-black/10"></div>
            <div className="relative z-10 text-center">
              <div className="font-bold text-lg leading-tight px-2">{courseTitle}</div>
            </div>
            <div className="absolute top-2 left-2 w-3 h-3 bg-white/20 rounded-full"></div>
            <div className="absolute bottom-2 right-2 w-2 h-2 bg-white/30 rounded-full"></div>
          </div>
          <div className="font-medium mb-2 text-slate-700 dark:text-slate-200 truncate">{courseTitle}</div>
        </Card>
      </div>
    </div>
  );
}
