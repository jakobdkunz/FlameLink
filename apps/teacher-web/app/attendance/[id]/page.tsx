"use client";
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { AnimatedWorkspacePanel, AttendanceBackdropAccents, AttendanceCodeSkeleton, AttendanceOptionsMenu, Card, Button, FullscreenButton, Skeleton, TextInput, useHistoryBackedPanel } from '@flamelink/ui';
import { HiOutlineArrowLeft, HiOutlineGlobeAlt, HiOutlineDevicePhoneMobile, HiOutlinePause, HiOutlinePlay, HiOutlineUserGroup } from 'react-icons/hi2';
import React from 'react';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery, useMutation } from 'convex/react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@workos-inc/authkit-nextjs/components';
import { useDemoUser } from '../../_components/DemoUserContext';
import TeacherHistoryReport from '../../history/[id]/page';
import { EmbeddedHistoryProvider } from '../../history/[id]/embedded-history-context';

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
type SectionAccessStatus =
  | { status: "ok"; section: { title?: string; gradient?: string; joinCode?: string; archivedAt?: number } }
  | { status: "forbidden" | "not_found" };

export default function AttendancePage() {
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  return isDemoMode ? <AttendancePageDemo /> : <AttendancePageWorkOS />;
}

function AttendancePageDemo() {
  const { demoUserEmail } = useDemoUser();
  return <AttendancePageCore authReady={true} demoUserEmail={demoUserEmail} />;
}

function AttendancePageWorkOS() {
  const { user, loading } = useAuth();
  const authReady = !loading && !!user;
  return <AttendancePageCore authReady={authReady} />;
}

function AttendancePageCore({ authReady, demoUserEmail }: { authReady: boolean; demoUserEmail?: string }) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const manualAttendancePanel = useHistoryBackedPanel(`manual-attendance:${params.id}`);
  const [code, setCode] = useState<string>('....');
  const [status, setStatus] = useState<AttendanceStatus | null>(null);

  // Convex hooks
  const startAttendance = useMutation(api.functions.attendance.startAttendance);
  const startAttendanceForDate = useMutation(api.functions.attendance.startAttendanceForDate);
  const setAttendancePaused = useMutation(api.functions.attendance.setAttendancePaused);
  const resetAttendance = useMutation(api.functions.attendance.resetAttendance);
  const sectionId = (params.id as unknown) as Id<'sections'>;
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0,10));
  const devMode = (process.env.NEXT_PUBLIC_DEV_MODE ?? "false") === "true";
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const demoArgs = useMemo(
    () => (isDemoMode && demoUserEmail ? { demoUserEmail } : {}),
    [isDemoMode, demoUserEmail]
  );

  // Convert YYYY-MM-DD to an epoch that safely maps to the intended ET day
  const selectedEpochMs = (() => {
    if (!selectedDate) return undefined;
    const [y, m, d] = selectedDate.split('-').map((s) => Number(s));
    if (!y || !m || !d) return undefined;
    // Use 12:00 UTC to avoid DST/zone edge cases; server normalizes to ET midnight
    return Date.UTC(y, m - 1, d, 12, 0, 0, 0);
  })();

  const sectionAccess = useQuery(
    api.functions.sections.getAccessStatus,
    authReady && params.id ? { id: sectionId, ...demoArgs } : "skip"
  ) as SectionAccessStatus | undefined;
  const section = sectionAccess?.status === "ok" ? sectionAccess.section : null;

  const getAttendanceStatus = useQuery(
    api.functions.attendance.getAttendanceStatus,
    authReady && params.id && sectionAccess?.status === "ok"
      ? (devMode && selectedEpochMs
        ? { sectionId, date: selectedEpochMs, ...demoArgs }
        : { sectionId, ...demoArgs })
      : "skip"
  );

  const [isStarting, setIsStarting] = useState(false);
  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isExiting, setIsExiting] = useState(false);
  const isStartingRef = useRef(false);
  const prevCodeRef = useRef<string | null>(null);
  const startedOnLoadRef = useRef(false);
  const [codePulse, setCodePulse] = useState(false);
  const [sectionGradient, setSectionGradient] = useState<string | null>(() => {
    const gradient = searchParams.get('gradient');
    return gradient && /^gradient-[1-9]$/.test(gradient) ? gradient : null;
  });
  const [sectionTitle, setSectionTitle] = useState<string>('');
  const [joinCode, setJoinCode] = useState<string>('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      if (getAttendanceStatus) {
        setStatus(getAttendanceStatus);
        if (getAttendanceStatus.attendanceCode && getAttendanceStatus.attendanceCode !== prevCodeRef.current) {
          prevCodeRef.current = getAttendanceStatus.attendanceCode;
          setCode(getAttendanceStatus.attendanceCode);
        }
      }
    } catch (error) {
      console.error('Failed to load attendance status:', error);
    }
  }, [getAttendanceStatus]);

  const start = useCallback(async () => {
    if (sectionAccess?.status !== "ok" || sectionAccess.section.archivedAt !== undefined) return;
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    setIsStarting(true);
    setActionError(null);
    try {
      const classDayId = devMode && selectedEpochMs
        ? await startAttendanceForDate({ sectionId, date: selectedEpochMs, ...demoArgs })
        : await startAttendance({ sectionId, ...demoArgs });
      if (classDayId) {
        // The attendance status will be updated via the Convex query
        await loadStatus();
      }
    } catch (e) {
      console.error('Failed to start attendance:', e);
      setActionError(e instanceof Error ? e.message : 'Unable to start attendance');
    } finally {
      isStartingRef.current = false;
      setIsStarting(false);
    }
  }, [sectionId, sectionAccess?.status, section?.archivedAt, loadStatus, startAttendance, startAttendanceForDate, devMode, selectedEpochMs, demoArgs]);

  const togglePause = useCallback(async () => {
    if (sectionAccess?.status !== 'ok' || !status?.codeIsActive || isTogglingPause) return;
    setIsTogglingPause(true);
    setActionError(null);
    try {
      await setAttendancePaused({
        sectionId,
        paused: !status.codePaused,
        ...(devMode && selectedEpochMs ? { date: selectedEpochMs } : {}),
        ...demoArgs,
      });
    } catch (pauseError) {
      setActionError(pauseError instanceof Error ? pauseError.message : 'Unable to update attendance');
    } finally {
      setIsTogglingPause(false);
    }
  }, [demoArgs, devMode, isTogglingPause, sectionAccess?.status, sectionId, selectedEpochMs, setAttendancePaused, status?.codeIsActive, status?.codePaused]);

  const codeExpired = Boolean(status?.codeExpired);
  const loadedAttendanceCode = code !== '....' ? code : status?.attendanceCode ?? null;
  const displayedCode = loadedAttendanceCode ?? '0000';

  const leaveAttendance = useCallback(() => {
    if (isExiting) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      router.back();
      return;
    }
    setIsExiting(true);
  }, [isExiting, router]);

  useEffect(() => {
    if (getAttendanceStatus) {
      setStatus(getAttendanceStatus);
      if (getAttendanceStatus.attendanceCode && getAttendanceStatus.attendanceCode !== prevCodeRef.current) {
        prevCodeRef.current = getAttendanceStatus.attendanceCode;
        setCode(getAttendanceStatus.attendanceCode);
      }
    }
  }, [getAttendanceStatus]);

  useEffect(() => {
    // In dev mode with a selected date, avoid auto-starting to let user control the day
    if (devMode) return;
    // If there is no active attendance or no code yet, start immediately (once)
    if (status && (!status.hasActiveAttendance || !status.attendanceCode) && !startedOnLoadRef.current) {
      startedOnLoadRef.current = true;
      void start();
    }
  }, [status, start, devMode]);

  useEffect(() => {
    // Briefly pulse the code when it changes
    if (prevCodeRef.current) {
      setCodePulse(true);
      const t = window.setTimeout(() => setCodePulse(false), 220);
      return () => window.clearTimeout(t);
    }
  }, [code]);

  // Remove polling; Convex query is reactive

  // Load section gradient and title for background/header
  useEffect(() => {
    if (section) {
      if (section.gradient) setSectionGradient(section.gradient);
      if (section.title) setSectionTitle(section.title);
      const s = section as { joinCode?: string };
      if (typeof s.joinCode === 'string' && s.joinCode.length > 0) setJoinCode(s.joinCode);
    }
  }, [section]);

  // At local midnight, automatically start a new attendance day and reset progress
  useEffect(() => {
    function msUntilNextMidnight() {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      return next.getTime() - now.getTime();
    }
    let timeout: number | undefined;
    function schedule() {
      const ms = msUntilNextMidnight();
      timeout = window.setTimeout(async () => {
        await start();
        // schedule again for the following midnight
        schedule();
      }, ms + 100);
    }
    schedule();
    return () => {
      if (timeout) window.clearTimeout(timeout);
    };
  }, [params.id, start, sectionAccess?.status]);

  if (section?.archivedAt !== undefined) {
    return <Card className="mx-auto max-w-lg p-6 text-center space-y-4">
      <h1 className="text-xl font-semibold">Course archived</h1>
      <p>Restore this course from Options to take attendance.</p>
      <Button onClick={() => router.push('/dashboard')}>Back to courses</Button>
    </Card>;
  }

  if (authReady && sectionAccess?.status === "not_found") {
    return (
      <div className="min-h-[60vh] grid place-items-center">
        <Card className="p-6 max-w-lg w-full text-center space-y-4">
          <div className="text-xl font-semibold">The requested course could not be found</div>
          <div className="text-slate-600 dark:text-slate-300 text-sm">Check the URL and try again.</div>
          <div className="flex justify-center">
            <Button onClick={() => router.push('/dashboard')}>Back to Dashboard</Button>
          </div>
        </Card>
      </div>
    );
  }

  if (authReady && sectionAccess?.status === "forbidden") {
    return (
      <div className="min-h-[60vh] grid place-items-center">
        <Card className="p-6 max-w-lg w-full text-center space-y-4">
          <div className="text-xl font-semibold">You do not have permission to view this course</div>
          <div className="text-slate-600 dark:text-slate-300 text-sm">Use an authorized account or return to your dashboard.</div>
          <div className="flex justify-center">
            <Button onClick={() => router.push('/dashboard')}>Back to Dashboard</Button>
          </div>
        </Card>
      </div>
    );
  }



  return (
    <div ref={containerRef} className="attendance-stage relative">
      {/* Animated, washed-out section gradient background */}
      <div
        className={`pointer-events-none fixed inset-0 ${sectionGradient ?? ''}`}
        style={!sectionGradient
          ? { opacity: 0 }
          : sectionGradient === 'gradient-1'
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
            !sectionGradient
              ? 'none'
              : sectionGradient === 'gradient-1'
              ? 'radial-gradient(40% 60% at 30% 30%, rgba(59,130,246,0.28), transparent), radial-gradient(50% 40% at 70% 60%, rgba(79,70,229,0.22), transparent)'
              : 'radial-gradient(40% 60% at 30% 30%, rgba(99,102,241,0.32), transparent), radial-gradient(50% 40% at 70% 60%, rgba(16,185,129,0.32), transparent)'
        }}
      />
      <style jsx>{`
        @keyframes gradient_drift {
          0% { transform: translate3d(0,0,0); }
          50% { transform: translate3d(2%, -2%, 0) scale(1.02); }
          100% { transform: translate3d(0,0,0); }
        }
      `}</style>
      <AttendanceBackdropAccents />
      <div
        className={`attendance-layout attendance-page-content relative z-10 flex flex-col ${isExiting ? 'attendance-page-exit' : ''}`}
        onAnimationEnd={(event) => {
          if (event.target !== event.currentTarget) return;
          if (isExiting) router.back();
        }}
      >
        <div className="attendance-toolbar">
          <Button variant="ghost" className="inline-flex items-center gap-2 !border-white/70 !bg-white/60 text-slate-900 shadow-lg shadow-slate-900/10 backdrop-blur-xl backdrop-saturate-150 hover:!bg-white/75 dark:!border-white/10 dark:!bg-neutral-900/60 dark:text-neutral-100 dark:hover:!bg-neutral-900/75 rounded-xl justify-self-start" onClick={leaveAttendance}>
            <HiOutlineArrowLeft className="h-5 w-5" /> <span className="attendance-back-label">Back</span>
          </Button>
          <div className="justify-self-center text-center">
            <div className="attendance-title truncate text-lg font-semibold">{sectionTitle || 'Section'}</div>
          </div>
          <div className="flex items-center justify-self-end gap-2">
            {joinCode && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-white/70 bg-white/60 px-3 py-1.5 text-sm text-slate-700 shadow-lg shadow-slate-900/10 backdrop-blur-xl backdrop-saturate-150 dark:border-white/10 dark:bg-neutral-900/60 dark:text-neutral-200">
                <span className="attendance-join-label uppercase tracking-wide text-slate-500 dark:text-slate-400">Join code</span>
                <span className="tabular-nums font-semibold">{joinCode}</span>
              </div>
            )}
            <FullscreenButton />
          </div>
        </div>

        {devMode && (
          <div className="mb-4">
            <Card className="!border-white/70 !bg-white/60 p-4 shadow-[0_16px_48px_rgba(15,23,42,0.16)] backdrop-blur-2xl backdrop-saturate-150 dark:!border-white/10 dark:!bg-neutral-900/55">
              <div className="flex items-end gap-3 flex-wrap">
                <div className="text-sm text-slate-600">Developer day picker</div>
                <div className="flex items-center gap-2">
                  <label className="text-sm text-slate-700">Day</label>
                  <TextInput type="date" value={selectedDate} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSelectedDate(e.target.value)} />
                </div>
                <Button onClick={start} disabled={isStarting}>
                  {isStarting ? 'Generating…' : 'Start/Rotate code for day'}
                </Button>
              </div>
            </Card>
          </div>
        )}

        {actionError ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{actionError}</div>
        ) : null}
        
        {/* Attendance Code Widget - Centered */}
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
              {!status ? (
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

        {/* Progress Bar Widget - Bottom */}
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
            onResetAttendance={() => resetAttendance({
              sectionId,
              ...demoArgs,
            })}
          />
        </div>
      </div>
      <AnimatedWorkspacePanel
        open={manualAttendancePanel.open}
        title={`Manual Attendance — ${sectionTitle || 'Course'}`}
        onClose={manualAttendancePanel.closePanel}
      >
        <EmbeddedHistoryProvider>
          <TeacherHistoryReport />
        </EmbeddedHistoryProvider>
      </AnimatedWorkspacePanel>
    </div>
  );
}
