'use client';

import { useCallback, useState } from 'react';
import { Button, Card, Modal } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { HiOutlineChevronDown, HiOutlineCog6Tooth, HiOutlineDocumentChartBar, HiOutlineSparkles, HiOutlineUserGroup } from 'react-icons/hi2';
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
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [activityDialog, setActivityDialog] = useState<'wordcloud' | 'poll' | 'bible' | null>(null);

  const { session, error: sessionError } = useLtiClientSession();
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

  const startAttendance = useCallback(async () => {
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
      window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/attendance`;
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start attendance');
    } finally {
      setStarting(false);
    }
  }, [courseId, session, startCanvasAttendance]);

  const openRoster = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/modify`;
  }, [courseId]);

  const openReport = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/history`;
  }, [courseId]);

  const gradientClass = snapshot?.section.gradient ?? 'gradient-1';

  return (
    <div className="relative">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 overflow-visible">
        <Card className="p-3 sm:p-4 flex flex-col overflow-visible group bg-white/90 dark:bg-neutral-900/90">
          <div className={`aspect-[3/2] rounded-lg ${gradientClass} mb-3 sm:mb-4 grid place-items-center text-white relative overflow-hidden`} data-dashboard-card="true">
            <div className="absolute inset-0 bg-black/10"></div>
            <div className="relative z-10 text-center">
              <div className="font-bold text-lg leading-tight px-2">
                {courseTitle}
              </div>
            </div>
            <div className="absolute top-2 left-2 w-3 h-3 bg-white/20 rounded-full"></div>
            <div className="absolute bottom-2 right-2 w-2 h-2 bg-white/30 rounded-full"></div>
            <button
              onClick={() => setCustomizeOpen(true)}
              className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-white/20 hover:bg-white/30 rounded-full p-1 text-white text-sm"
              title="Edit Section"
            >
              <HiOutlineCog6Tooth className="h-5 w-5" />
            </button>
          </div>
          <div className="font-medium mb-2 text-slate-900 dark:text-slate-100 truncate">{courseTitle}</div>
          <div className="mt-auto space-y-2">
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={openRoster}>
                <HiOutlineUserGroup className="h-5 w-5" /> Roster
              </Button>
              <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={openReport}>
                <HiOutlineDocumentChartBar className="h-5 w-5" /> View Report
              </Button>
            </div>
            <div className="flex gap-2 items-stretch flex-wrap relative">
              <Button
                variant="ghost"
                className="flex-1 inline-flex items-center justify-center gap-2"
                onMouseDown={(event) => { event.stopPropagation(); }}
                onClick={() => setOpenMenu((value) => !value)}
                aria-expanded={openMenu}
                aria-haspopup="menu"
                data-activities-trigger="true"
              >
                <HiOutlineSparkles className="h-5 w-5" /> Activities
                <HiOutlineChevronDown className={`h-4 w-4 transition-transform ${openMenu ? 'rotate-180' : ''}`} aria-hidden="true" />
              </Button>
              {openMenu && (
                <div data-interact-menu={openMenu ? 'open':'closed'} className="absolute z-50 top-full left-0 mt-1 w-48 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg">
                  <button className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('wordcloud'); }}>Start Word Cloud</button>
                  <button className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('poll'); }}>Start Poll</button>
                  <button className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setOpenMenu(false); setActivityDialog('bible'); }}>
                    Bible Passage
                  </button>
                </div>
              )}
              <Button className="flex-1 whitespace-nowrap sm:flex-[1.15]" onClick={startAttendance} disabled={starting}>
                <span className="hidden sm:inline">Take Attendance</span>
                <span className="sm:hidden">Attendance</span>
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {error || sessionError ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error || sessionError}</div>
      ) : null}
      {status ? null : null}
      <div className="h-40" aria-hidden="true" />

      <Modal open={customizeOpen} onClose={() => setCustomizeOpen(false)}>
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
  );
}
