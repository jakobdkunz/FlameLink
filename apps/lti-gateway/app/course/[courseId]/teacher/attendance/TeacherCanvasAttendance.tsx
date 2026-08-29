'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { HiOutlineArrowLeft, HiOutlineArrowPath, HiOutlineDevicePhoneMobile, HiOutlineGlobeAlt, HiOutlineUserGroup } from 'react-icons/hi2';
import { useLtiClientSession } from '../../../../_components/lti-convex-provider';

type AttendanceStatus = {
  hasActiveAttendance: boolean;
  totalStudents: number;
  checkedIn: number;
  progress: number;
  attendanceCode: string | null;
  expiresAt: number | null;
  codeIsActive: boolean;
  codeExpired: boolean;
};

function isAttendanceStatus(value: AttendanceStatus | { error?: string }): value is AttendanceStatus {
  return (
    'hasActiveAttendance' in value &&
    'totalStudents' in value &&
    'checkedIn' in value &&
    'progress' in value
  );
}

export function TeacherCanvasAttendance({
  courseId,
  courseTitle,
  gradient,
}: {
  courseId: string;
  courseTitle: string;
  gradient: string;
  }) {
    const [code, setCode] = useState('....');
    const [isStarting, setIsStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [codePulse, setCodePulse] = useState(false);
    const prevCodeRef = useRef<string | null>(null);
    const startedOnLoadRef = useRef(false);
  const { session, loading: sessionLoading, error: sessionError } = useLtiClientSession();
  const startCanvasAttendance = useMutation(api.functions.canvas.startCanvasAttendance);
  const status = useQuery(
    api.functions.canvas.getCanvasAttendanceStatus,
    session
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
        }
      : 'skip'
  ) as AttendanceStatus | undefined;

  const start = useCallback(async () => {
    if (!session) return;
    setIsStarting(true);
    setError(null);
    try {
      const next = await startCanvasAttendance({
        sectionId: session.sectionId as Id<'sections'>,
        canvasSessionToken: session.clientToken,
      }) as AttendanceStatus;
      if (next.attendanceCode) {
        prevCodeRef.current = next.attendanceCode;
        setCode(next.attendanceCode);
      }
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start attendance');
    } finally {
      setIsStarting(false);
    }
  }, [session, startCanvasAttendance]);

  useEffect(() => {
    if (status && (!status.hasActiveAttendance || !status.attendanceCode) && !startedOnLoadRef.current) {
      startedOnLoadRef.current = true;
      void start();
    }
  }, [status, start]);

  useEffect(() => {
    if (status?.attendanceCode && status.attendanceCode !== prevCodeRef.current) {
      prevCodeRef.current = status.attendanceCode;
      setCode(status.attendanceCode);
    }
  }, [status?.attendanceCode]);

  useEffect(() => {
    if (prevCodeRef.current) {
      setCodePulse(true);
      const timeout = window.setTimeout(() => setCodePulse(false), 220);
      return () => window.clearTimeout(timeout);
    }
  }, [code]);

  const codeExpired = Boolean(status?.codeExpired);

  return (
    <div className="relative" style={{ height: 'calc(100vh - 120px - 80px)' }}>
      <div className={`pointer-events-none fixed inset-0 ${gradient}`} style={{ opacity: 0.45 }} />
      <div className="pointer-events-none fixed inset-0 bg-white/12 dark:bg-black/30" />
      <div
        className="pointer-events-none fixed -inset-[20%] opacity-30 animate-[gradient_drift_14s_linear_infinite]"
        style={{
          background:
            gradient === 'gradient-1'
              ? 'radial-gradient(40% 60% at 30% 30%, rgba(59,130,246,0.28), transparent), radial-gradient(50% 40% at 70% 60%, rgba(79,70,229,0.22), transparent)'
              : 'radial-gradient(40% 60% at 30% 30%, rgba(99,102,241,0.32), transparent), radial-gradient(50% 40% at 70% 60%, rgba(16,185,129,0.32), transparent)'
        }}
      />
      <div className="relative z-10 flex flex-col h-full">
        <div className="grid grid-cols-[1fr,auto,1fr] items-center mb-6">
          <Button variant="ghost" className="inline-flex items-center gap-2 bg-white/80 dark:bg-neutral-900/80 hover:bg-white dark:hover:bg-neutral-800 text-slate-900 dark:text-neutral-100 border border-slate-200 dark:border-neutral-800 rounded-xl justify-self-start" onClick={() => { window.location.href = `/course/${encodeURIComponent(courseId)}/teacher`; }}>
            <HiOutlineArrowLeft className="h-5 w-5" /> Back
          </Button>
          <div className="justify-self-center text-center">
            <div className="text-lg font-semibold truncate max-w-[80vw]">{courseTitle}</div>
          </div>
          <div className="justify-self-end" />
        </div>

        {error || sessionError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error || sessionError}</div>
        ) : null}

        <div className="flex-1 flex items-center justify-center">
          <Card className="p-6 sm:p-10 text-center bg-white/80 dark:bg-neutral-900/80 backdrop-blur">
            <div className="text-sm uppercase tracking-wide text-slate-500">
              Attendance Code
            </div>
            {sessionLoading || !status ? (
              <div className="mt-4 grid place-items-center gap-4">
                <Skeleton className="h-12 w-48" />
                <Skeleton className="h-10 w-40" />
              </div>
            ) : (
              <>
                {codeExpired ? (
                  <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-100">
                    <div className="text-lg font-semibold">This attendance code has expired.</div>
                    <div className="mt-1 text-sm">Generate a new code before asking students to check in.</div>
                  </div>
                ) : null}
                <div className={`mt-4 flex items-center justify-center ${codeExpired ? 'opacity-45 grayscale' : ''}`}>
                  <div className={`transition-transform duration-200 ${codePulse ? 'scale-105' : 'scale-100'}`}>
                    <div className="flex items-center">
                      <HiOutlineUserGroup className="w-24 h-24 text-slate-800 dark:text-slate-200 flex-shrink-0 mr-6 sm:mr-8" />
                      <div className="flex gap-3 sm:gap-4">
                        {code.split('').map((ch, i) => (
                          <div key={i} className="rounded-2xl bg-white dark:bg-neutral-800 shadow-soft px-4 sm:px-6 py-3 sm:py-5 tabular-nums font-extrabold text-[3.5rem] sm:text-[5rem] leading-none text-slate-900 dark:text-neutral-100">
                            {ch}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-6 text-slate-600 dark:text-slate-300 text-base flex items-center justify-center gap-6">
                  <span className="inline-flex items-center gap-2">
                    <HiOutlineGlobeAlt className="h-6 w-6" />
                    <span>Enter at&nbsp;<span className="font-medium">FlameLink.org</span></span>
                  </span>
                  <span className="inline-flex items-center gap-2"><HiOutlineDevicePhoneMobile className="h-6 w-6" /> or use the FlameLink app</span>
                </div>
              </>
            )}
          </Card>
        </div>

        <div className="mb-20 flex justify-center">
          <Card className="p-6 w-full max-w-3xl bg-white/80 dark:bg-neutral-900/80 backdrop-blur">
            {!sessionLoading && status ? (
              <>
                <div className="text-center mb-4">
                  <div className="text-2xl font-bold text-blue-500 dark:text-blue-400">
                    {status.checkedIn}/{status.totalStudents}
                  </div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">students checked in</div>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-5 mb-1">
                  <div
                    className="bg-blue-500 dark:bg-blue-400 h-5 rounded-full transition-all duration-300"
                    style={{ width: `${status.progress}%` }}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="text-center mb-4">
                  <div className="mt-2 grid place-items-center gap-2">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-4 w-40" />
                  </div>
                </div>
                <Skeleton className="w-full h-5 rounded-full" />
              </>
            )}
          </Card>
        </div>

        <div className="fixed bottom-5 left-0 right-0 flex justify-center px-4">
          <Button className="inline-flex items-center gap-2 shadow-soft" onClick={start} disabled={isStarting}>
            <HiOutlineArrowPath className="h-5 w-5" /> {isStarting ? 'Generating…' : codeExpired ? 'Generate Replacement Code' : 'Generate New Code'}
          </Button>
        </div>
      </div>
    </div>
  );
}
