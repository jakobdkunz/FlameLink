'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatedWorkspacePanel, AttendanceBackdropAccents, AttendanceCodeSkeleton, AttendanceOptionsMenu, Button, Card, FullscreenButton, Skeleton, useHistoryBackedPanel } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import { getEasternDayBounds } from '@flamelink/lib';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { useRouter } from 'next/navigation';
import { HiOutlineArrowLeft, HiOutlineDevicePhoneMobile, HiOutlineGlobeAlt, HiOutlinePause, HiOutlinePlay, HiOutlineUserGroup } from 'react-icons/hi2';
import { useLtiClientSession } from '../../../../_components/lti-convex-provider';
import { TeacherCanvasHistory } from '../history/TeacherCanvasHistory';

type AttendanceStatus = {
  hasActiveAttendance: boolean;
  totalStudents: number;
  checkedIn: number;
  progress: number;
  attendanceCode: string | null;
  expiresAt: number | null;
  codeIsActive: boolean;
  codeExpired: boolean;
  codePaused: boolean;
};

export function TeacherCanvasAttendance({
  courseId,
  courseTitle,
  gradient,
}: {
  courseId: string;
  courseTitle: string;
  gradient: string;
  }) {
    const router = useRouter();
    const manualAttendancePanel = useHistoryBackedPanel(`canvas-manual-attendance:${courseId}`);
    const [code, setCode] = useState('....');
    const [isStarting, setIsStarting] = useState(false);
    const [isTogglingPause, setIsTogglingPause] = useState(false);
    const [isExiting, setIsExiting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [codePulse, setCodePulse] = useState(false);
    const prevCodeRef = useRef<string | null>(null);
    const startedOnLoadRef = useRef(false);
  const { session, loading: sessionLoading, error: sessionError } = useLtiClientSession();
  const startCanvasAttendance = useMutation(api.functions.canvas.startCanvasAttendance);
  const setCanvasAttendancePaused = useMutation(api.functions.canvas.setCanvasAttendancePaused);
  const resetCanvasAttendance = useMutation(api.functions.canvas.resetCanvasAttendance);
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

  const togglePause = useCallback(async () => {
    if (!session || !status?.codeIsActive || isTogglingPause) return;
    setIsTogglingPause(true);
    setError(null);
    try {
      await setCanvasAttendancePaused({
        sectionId: session.sectionId as Id<'sections'>,
        canvasSessionToken: session.clientToken,
        paused: !status.codePaused,
      });
    } catch (pauseError) {
      setError(pauseError instanceof Error ? pauseError.message : 'Unable to update attendance');
    } finally {
      setIsTogglingPause(false);
    }
  }, [isTogglingPause, session, setCanvasAttendancePaused, status?.codeIsActive, status?.codePaused]);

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

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    let timeout: number | undefined;
    function schedule() {
      const now = Date.now();
      const ms = getEasternDayBounds(now).nextStartMs - now;
      timeout = window.setTimeout(async () => {
        await start();
        if (!cancelled) schedule();
      }, ms + 100);
    }
    schedule();
    return () => {
      cancelled = true;
      if (timeout) window.clearTimeout(timeout);
    };
  }, [session, start]);

  const codeExpired = Boolean(status?.codeExpired);
  const loadedAttendanceCode = code !== '....' ? code : status?.attendanceCode ?? null;
  const displayedCode = loadedAttendanceCode ?? '0000';
  const codeLoading = sessionLoading || !status;

  const leaveAttendance = useCallback(() => {
    if (isExiting) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      router.push(`/course/${encodeURIComponent(courseId)}/teacher`);
      return;
    }
    setIsExiting(true);
  }, [courseId, isExiting, router]);

  return (
    <div className="attendance-stage relative">
      <div
        className={`pointer-events-none fixed inset-0 ${gradient}`}
        style={gradient === 'gradient-1'
          ? {
              background: 'linear-gradient(135deg, #6b21a8 0%, #3730a3 100%)',
              opacity: 0.48,
            }
          : { opacity: 0.45 }}
      />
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
      <AttendanceBackdropAccents />
      <div
        className={`attendance-layout attendance-page-content relative z-10 flex flex-col ${isExiting ? 'attendance-page-exit' : ''}`}
        onAnimationEnd={(event) => {
          if (event.target !== event.currentTarget) return;
          if (isExiting) router.push(`/course/${encodeURIComponent(courseId)}/teacher`);
        }}
      >
        <div className="attendance-toolbar">
          <Button variant="ghost" className="inline-flex items-center gap-2 !border-white/70 !bg-white/60 text-slate-900 shadow-lg shadow-slate-900/10 backdrop-blur-xl backdrop-saturate-150 hover:!bg-white/75 dark:!border-white/10 dark:!bg-neutral-900/60 dark:text-neutral-100 dark:hover:!bg-neutral-900/75 rounded-xl justify-self-start" onClick={leaveAttendance}>
            <HiOutlineArrowLeft className="h-5 w-5" /> <span className="attendance-back-label">Back</span>
          </Button>
          <div className="justify-self-center text-center">
            <div className="attendance-title truncate text-lg font-semibold">{courseTitle}</div>
          </div>
          <div className="justify-self-end">
            <FullscreenButton showLabel />
          </div>
        </div>

        {error || sessionError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error || sessionError}</div>
        ) : null}

        <div className="attendance-code-region">
          <Card className="attendance-code-panel !border-white/70 !bg-white/60 text-center shadow-[0_20px_60px_rgba(15,23,42,0.18)] backdrop-blur-2xl backdrop-saturate-150 dark:!border-white/10 dark:!bg-neutral-900/55">
            {!status?.codePaused ? (
              <div className="text-sm uppercase tracking-wide text-slate-500">
                Attendance Code
              </div>
            ) : null}
            {codeExpired ? (
              <div className="attendance-state-notice mt-3 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-100">
                <div className="text-lg font-semibold">This attendance code has expired.</div>
                <div className="mt-1 text-sm">Generate a new code before asking students to check in.</div>
              </div>
            ) : null}
            {status?.codePaused ? (
              <div className="attendance-state-notice rounded-2xl border border-sky-200 bg-sky-50/85 text-sky-950 dark:border-sky-800 dark:bg-sky-950/45 dark:text-sky-100">
                <div className="text-lg font-semibold">Attendance is paused.</div>
                <div className="mt-1 text-sm">Students cannot use this code until attendance resumes.</div>
              </div>
            ) : null}
            <div className={`attendance-code-row flex items-center justify-center ${(codeExpired || status?.codePaused) ? 'opacity-45 grayscale' : ''}`}>
              <HiOutlineUserGroup className="attendance-code-icon shrink-0 text-slate-800 dark:text-slate-200" />
              {codeLoading ? (
                <AttendanceCodeSkeleton />
              ) : (
                <div className={`attendance-code-digits flex transition-transform duration-200 ${codePulse ? 'scale-105' : 'scale-100'}`}>
                  {displayedCode.split('').map((character, index) => (
                    <div
                      key={index}
                      className={`attendance-code-digit grid place-items-center border border-white/80 bg-white/70 tabular-nums font-extrabold leading-none shadow-[0_10px_30px_rgba(15,23,42,0.16)] backdrop-blur-xl dark:border-white/10 dark:bg-neutral-800/70 ${loadedAttendanceCode ? 'text-slate-900 dark:text-neutral-100' : 'text-slate-400 dark:text-neutral-500'}`}
                    >
                      {character}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="attendance-code-directions text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-2">
                <HiOutlineGlobeAlt className="h-6 w-6" />
                <span>Enter at&nbsp;<span className="font-medium">FlameLink.app</span></span>
              </span>
              <span className="inline-flex items-center gap-2"><HiOutlineDevicePhoneMobile className="h-6 w-6" /> or use the FlameLink app</span>
            </div>
          </Card>
        </div>

        <div className="attendance-progress-region">
          <Card className="attendance-progress-panel !border-white/70 !bg-white/60 shadow-[0_16px_48px_rgba(15,23,42,0.16)] backdrop-blur-2xl backdrop-saturate-150 dark:!border-white/10 dark:!bg-neutral-900/55">
            <div className="attendance-progress-summary text-center">
              {status ? (
                <div className="text-2xl font-bold text-blue-500 dark:text-blue-400">
                  {status.checkedIn}/{status.totalStudents}
                </div>
              ) : (
                <div className="grid h-8 place-items-center"><Skeleton className="h-7 w-20" /></div>
              )}
              <div className="text-sm text-slate-500 dark:text-slate-400">students checked in</div>
            </div>
            <div className="attendance-progress-track mb-1 h-5 w-full overflow-hidden rounded-full bg-slate-400/70 shadow-[inset_0_1px_3px_rgba(15,23,42,0.15)] dark:bg-slate-600/70">
              <div
                className="h-5 rounded-full bg-blue-500 transition-all duration-300 dark:bg-blue-400"
                style={{ width: `${status?.progress ?? 0}%` }}
              />
            </div>
          </Card>
        </div>

        <div className="attendance-actions">
          <Button
            variant={status?.codePaused ? 'primary' : 'secondary'}
            className={`inline-flex items-center gap-2 backdrop-blur-xl ${status?.codePaused
              ? '!border-white/25 !bg-blue-600/90 shadow-lg shadow-blue-950/20 hover:!bg-blue-600'
              : '!border-white/70 !bg-white/70 shadow-lg shadow-slate-950/15 hover:!bg-white/85 dark:!border-white/15 dark:!bg-neutral-900/70 dark:hover:!bg-neutral-900/85'}`}
            onClick={togglePause}
            disabled={!status?.codeIsActive || isStarting || isTogglingPause}
          >
            {status?.codePaused ? <HiOutlinePlay className="h-5 w-5" /> : <HiOutlinePause className="h-5 w-5" />}
            {isTogglingPause ? 'Updating…' : status?.codePaused ? 'Resume Attendance' : 'Freeze Attendance'}
          </Button>
          <AttendanceOptionsMenu
            disabled={isTogglingPause}
            generating={isStarting}
            onGenerateNewCode={start}
            onManualAttendance={manualAttendancePanel.openPanel}
            onResetAttendance={() => {
              if (!session) throw new Error('Canvas session is not ready');
              return resetCanvasAttendance({
                sectionId: session.sectionId as Id<'sections'>,
                canvasSessionToken: session.clientToken,
              });
            }}
          />
        </div>
      </div>
      <AnimatedWorkspacePanel
        open={manualAttendancePanel.open}
        title={`Manual Attendance — ${courseTitle}`}
        onClose={manualAttendancePanel.closePanel}
      >
        <TeacherCanvasHistory
          courseId={courseId}
          courseTitle={courseTitle}
          gradient={gradient}
          embedded
        />
      </AnimatedWorkspacePanel>
    </div>
  );
}
