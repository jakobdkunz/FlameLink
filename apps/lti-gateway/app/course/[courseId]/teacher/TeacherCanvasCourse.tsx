'use client';

import { useCallback, useState } from 'react';
import { Button, Card, Modal, saveScrollPosition, useRestoreScrollPosition } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { useRouter } from 'next/navigation';
import {
  HiOutlineArrowRight,
  HiOutlineChevronDown,
  HiOutlineCog6Tooth,
  HiOutlineDocumentChartBar,
  HiOutlineSparkles,
  HiOutlineUserGroup,
  HiOutlineWrenchScrewdriver,
} from 'react-icons/hi2';
import type { CanvasCourseSnapshot } from '../../../_lib/course-data';
import { TeacherActivityDialogs } from './_components/TeacherActivityDialogs';
import { useLtiClientSession } from '../../../_components/lti-convex-provider';
import { CanvasSectionSettingsForm } from './_components/CanvasSectionSettingsForm';

type AttendanceStatus = {
  hasActiveAttendance: boolean;
  totalStudents: number;
  checkedIn: number;
  progress: number;
  attendanceCode: string | null;
  expiresAt: number | null;
};

function refreshTeacherPreviewSession(courseId: string) {
  if (process.env.NODE_ENV !== 'production') {
    window.location.href = `/dev/session/teacher?courseId=${encodeURIComponent(courseId)}`;
    return true;
  }
  return false;
}

export function TeacherCanvasCourse({
  courseId,
  courseTitle,
  snapshot,
}: {
  courseId: string;
  courseTitle: string;
  snapshot: CanvasCourseSnapshot | null;
}) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [activityDialog, setActivityDialog] = useState<'wordcloud' | 'poll' | 'bible' | null>(null);

  const { session, error: sessionError } = useLtiClientSession();
  const scrollKey = `canvas-course-${courseId}`;
  useRestoreScrollPosition(scrollKey);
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

  const openAttendance = useCallback(async () => {
    if (status?.hasActiveAttendance) {
      saveScrollPosition(scrollKey);
      router.push(`/course/${encodeURIComponent(courseId)}/teacher/attendance`);
      return;
    }
    if (!session) {
      if (refreshTeacherPreviewSession(courseId)) return;
      setError('Canvas client session is not ready');
      return;
    }
    setStarting(true);
    setError(null);
    try {
      await startCanvasAttendance({
        sectionId: session.sectionId as Id<'sections'>,
        canvasSessionToken: session.clientToken,
      });
      saveScrollPosition(scrollKey);
      router.push(`/course/${encodeURIComponent(courseId)}/teacher/attendance`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start attendance');
    } finally {
      setStarting(false);
    }
  }, [courseId, router, scrollKey, session, startCanvasAttendance, status?.hasActiveAttendance]);

  const openRoster = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/modify`;
  }, [courseId]);

  const openReport = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/history`;
  }, [courseId]);

  const gradientClass = snapshot?.section.gradient ?? 'gradient-1';
  const studentCount = status?.totalStudents ?? snapshot?.studentCount ?? 0;
  const progress = Math.max(0, Math.min(100, status?.progress ?? 0));

  return (
    <div className="relative">
      <div className={`pointer-events-none fixed inset-0 ${gradientClass} opacity-25 dark:opacity-45`} />
      <div className="pointer-events-none fixed inset-0 bg-white/65 dark:bg-slate-950/60" />
      <div
        className="pointer-events-none fixed inset-0 hidden dark:block"
        style={{ background: 'radial-gradient(circle at 25% 8%, rgba(255,255,255,0.055), transparent 34%), radial-gradient(circle at 78% 22%, rgba(56,189,248,0.045), transparent 30%)' }}
      />

      <div className="relative z-10 space-y-5 sm:space-y-6">
      <section className="relative isolate overflow-hidden rounded-2xl border border-white/40 bg-slate-950/20 text-white shadow-[0_20px_55px_rgba(15,23,42,0.20)] backdrop-blur-2xl backdrop-saturate-150" data-dashboard-card="true">
        <div className={`absolute inset-0 -z-20 ${gradientClass} opacity-75`} />
        <div className="absolute inset-0 -z-10 bg-slate-950/15" />
        <div className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/90 to-transparent" />
        <div className="absolute -right-16 -top-24 -z-10 h-64 w-64 rounded-full border-[36px] border-white/10" />
        <div className="absolute -bottom-24 left-1/3 -z-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="flex min-h-40 flex-col justify-between gap-6 px-6 py-7 sm:min-h-44 sm:flex-row sm:items-end sm:px-8 sm:py-8">
          <div className="min-w-0">
            <h1 className="max-w-3xl text-2xl font-bold leading-tight sm:text-3xl">{courseTitle}</h1>
          </div>
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-white/25 bg-white/15 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:self-auto"
          >
            <HiOutlineCog6Tooth className="h-5 w-5" aria-hidden="true" />
            Customize course
          </button>
        </div>
      </section>

      {error || sessionError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error || sessionError}</div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.85fr)] sm:gap-6">
        <Card className="!border-white/70 !bg-white/55 flex min-h-72 flex-col p-5 shadow-[0_18px_50px_rgba(15,23,42,0.13),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl backdrop-saturate-150 dark:!border-white/15 dark:!bg-slate-950/40 dark:shadow-[0_24px_60px_rgba(2,6,23,0.38)] sm:p-6">
          <div className="flex items-center gap-3">
            <HiOutlineUserGroup className="h-7 w-7 text-blue-600 dark:text-blue-300" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Attendance</h2>
          </div>

          <div className="mt-8 flex flex-1 flex-col justify-center px-1 sm:px-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-4xl font-bold tracking-tight text-blue-600 dark:text-blue-300">{status?.checkedIn ?? 0}</span>
                  <span className="text-xl font-medium text-slate-500 dark:text-slate-400">/ {studentCount}</span>
                </div>
                <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">students checked in</div>
              </div>
              <span className="pb-1 text-sm font-medium tabular-nums text-slate-500 dark:text-slate-400">{progress}%</span>
            </div>
            <div className="mt-6 h-5 w-full overflow-hidden rounded-full bg-slate-400/70 shadow-[inset_0_1px_3px_rgba(15,23,42,0.15)] dark:bg-slate-600/70">
              <div className="h-5 rounded-full bg-blue-500 transition-all duration-300 dark:bg-blue-400" style={{ width: `${progress}%` }} />
            </div>
          </div>

          <Button className="mt-6 min-h-12 w-full gap-2 text-base" onClick={openAttendance} disabled={starting}>
            {starting ? 'Starting...' : status?.hasActiveAttendance ? 'Continue Attendance' : 'Take Attendance'}
            {!starting ? <HiOutlineArrowRight className="h-5 w-5" aria-hidden="true" /> : null}
          </Button>
        </Card>

        <Card className="!border-white/70 !bg-white/55 flex flex-col p-5 shadow-[0_18px_50px_rgba(15,23,42,0.13),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl backdrop-saturate-150 dark:!border-white/15 dark:!bg-slate-950/40 dark:shadow-[0_24px_60px_rgba(2,6,23,0.38)] sm:p-6">
          <div className="flex items-center gap-3">
            <HiOutlineWrenchScrewdriver className="h-6 w-6 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Course tools</h2>
          </div>

          <div className="mt-4 flex flex-1 flex-col border-y border-slate-300/60 dark:border-white/10">
            <div className="flex flex-1 border-b border-slate-300/60 dark:border-white/10">
              <Button variant="ghost" className="h-auto min-h-20 w-full flex-1 !rounded-none !border-0 !bg-transparent px-0 py-4 text-left !shadow-none hover:!bg-transparent hover:text-blue-700 dark:hover:!bg-transparent dark:hover:text-blue-200" onClick={openRoster}>
                <HiOutlineUserGroup className="mr-4 h-6 w-6 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block">Roster</span>
                  <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{studentCount} {studentCount === 1 ? 'student' : 'students'} enrolled</span>
                </span>
                <HiOutlineArrowRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex flex-1 border-b border-slate-300/60 dark:border-white/10">
              <Button variant="ghost" className="h-auto min-h-20 w-full flex-1 !rounded-none !border-0 !bg-transparent px-0 py-4 text-left !shadow-none hover:!bg-transparent hover:text-blue-700 dark:hover:!bg-transparent dark:hover:text-blue-200" onClick={openReport}>
                <HiOutlineDocumentChartBar className="mr-4 h-6 w-6 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block">View Report</span>
                  <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">Review and update attendance</span>
                </span>
                <HiOutlineArrowRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              </Button>
            </div>

            <div
              className="relative flex min-h-20 flex-1"
              onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenMenu(false); }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && openMenu) {
                  event.stopPropagation();
                  setOpenMenu(false);
                  event.currentTarget.querySelector<HTMLElement>('[data-activities-trigger]')?.focus();
                }
              }}
            >
              <Button
                id="canvas-activities-trigger"
                variant="ghost"
                className="h-auto w-full !rounded-none !border-0 !bg-transparent px-0 py-4 text-left !shadow-none hover:!bg-transparent hover:text-blue-700 dark:hover:!bg-transparent dark:hover:text-blue-200"
                onMouseDown={(event) => { event.stopPropagation(); }}
                onClick={() => setOpenMenu((value) => !value)}
                aria-expanded={openMenu}
                data-activities-trigger="true"
              >
                <HiOutlineSparkles className="mr-4 h-6 w-6 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block">Activities</span>
                  <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">Launch a live class activity</span>
                </span>
                <HiOutlineChevronDown className={`h-4 w-4 shrink-0 transition-transform ${openMenu ? 'rotate-180' : ''}`} aria-hidden="true" />
              </Button>
              {openMenu ? (
                <div data-interact-menu="open" className="absolute z-50 top-full left-0 mt-1 w-full min-w-48 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg dark:border-neutral-800 dark:bg-neutral-900">
                  <button className="w-full px-4 py-2.5 text-left text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('wordcloud'); }}>Start Word Cloud</button>
                  <button className="w-full px-4 py-2.5 text-left text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('poll'); }}>Start Poll</button>
                  <button className="w-full px-4 py-2.5 text-left text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('bible'); }}>Bible Passage</button>
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      </div>

      <Modal open={customizeOpen} onClose={() => setCustomizeOpen(false)} ariaLabel="Edit section">
        <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 max-w-xl w-[92vw] mx-4">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">Edit Section</h2>
            <button onClick={() => setCustomizeOpen(false)} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">✕</button>
          </div>
          <CanvasSectionSettingsForm
            courseId={courseId}
            section={snapshot?.section ?? null}
            fallbackTitle={courseTitle}
            onCancel={() => setCustomizeOpen(false)}
            onSaved={() => {
              setCustomizeOpen(false);
              window.location.reload();
            }}
          />
        </div>
      </Modal>

      <TeacherActivityDialogs courseId={courseId} open={activityDialog} onClose={() => setActivityDialog(null)} />
      </div>
    </div>
  );
}
