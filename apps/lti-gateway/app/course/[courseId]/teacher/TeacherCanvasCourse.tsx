'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Modal, TextInput } from '@flamelink/ui';
import { HiOutlineChevronDown, HiOutlineCog6Tooth, HiOutlineDocumentChartBar, HiOutlineSparkles, HiOutlineUserGroup } from 'react-icons/hi2';
import type { CanvasCourseSnapshot } from '../../../_lib/course-data';
import { TeacherActivityDialogs } from './_components/TeacherActivityDialogs';

type AttendanceStatus = {
  hasActiveAttendance: boolean;
  totalStudents: number;
  checkedIn: number;
  progress: number;
  attendanceCode: string | null;
  expiresAt: number | null;
};

function isAttendanceStatus(value: AttendanceStatus | { error?: string }): value is AttendanceStatus {
  return (
    'hasActiveAttendance' in value &&
    'totalStudents' in value &&
    'checkedIn' in value &&
    'progress' in value
  );
}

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
  const [status, setStatus] = useState<AttendanceStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [activityDialog, setActivityDialog] = useState<'wordcloud' | 'poll' | 'bible' | null>(null);

  const attendanceUrl = useMemo(
    () => `/api/course/${encodeURIComponent(courseId)}/attendance`,
    [courseId]
  );

  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch(attendanceUrl, { cache: 'no-store' });
      const next = (await response.json()) as AttendanceStatus | { error?: string };
      if (!response.ok && 'error' in next && /(only instructors|instructor is not assigned)/i.test(next.error ?? '')) {
        if (refreshTeacherPreviewSession(courseId)) return;
      }
      if (!response.ok || !isAttendanceStatus(next)) {
        throw new Error('error' in next && next.error ? next.error : 'Unable to load attendance status');
      }
      setStatus(next);
      setError(null);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Unable to load attendance status');
    } finally {
      setLoadingStatus(false);
    }
  }, [attendanceUrl, courseId]);

  const startAttendance = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      const response = await fetch(attendanceUrl, { method: 'POST' });
      const next = (await response.json()) as AttendanceStatus | { error?: string };
      if (!response.ok && 'error' in next && /(only instructors|instructor is not assigned)/i.test(next.error ?? '')) {
        if (refreshTeacherPreviewSession(courseId)) return;
      }
      if (!response.ok || !isAttendanceStatus(next)) {
        throw new Error('error' in next && next.error ? next.error : 'Unable to start attendance');
      }
      setStatus(next);
      window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/attendance`;
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start attendance');
    } finally {
      setStarting(false);
    }
  }, [attendanceUrl, courseId]);

  const openRoster = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/modify`;
  }, [courseId]);

  const openReport = useCallback(() => {
    window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/history`;
  }, [courseId]);

  useEffect(() => {
    void refreshStatus();
    const id = window.setInterval(() => {
      void refreshStatus();
    }, 5000);
    return () => window.clearInterval(id);
  }, [refreshStatus]);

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
              <Button className="flex-1 truncate" onClick={startAttendance} disabled={starting}>
                <span className="hidden sm:inline">Take Attendance</span>
                <span className="sm:hidden">Attendance</span>
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</div>
      ) : null}
      {loadingStatus || status ? null : null}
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

const gradients = [
  { id: 'gradient-3', name: 'Blue Cyan', class: 'gradient-3' },
  { id: 'gradient-4', name: 'Green Teal', class: 'gradient-4' },
  { id: 'gradient-1', name: 'Purple Blue', class: 'gradient-1' },
  { id: 'gradient-9', name: 'Sunset', class: 'gradient-9' },
  { id: 'gradient-6', name: 'Teal Pink', class: 'gradient-6' },
  { id: 'gradient-2', name: 'Pink Red', class: 'gradient-2' },
  { id: 'gradient-7', name: 'Peach', class: 'gradient-7' },
  { id: 'gradient-8', name: 'Sky Blue', class: 'gradient-8' },
];

function policyAbsenceLimit(timesPerWeek: 1 | 2 | 3, duration: 'semester' | '8week') {
  if (timesPerWeek === 3) return duration === 'semester' ? 4 : 2;
  if (timesPerWeek === 2) return duration === 'semester' ? 3 : 1;
  return 1;
}

function CanvasSectionSettingsForm({
  courseId,
  section,
  fallbackTitle,
  onCancel,
  onSaved,
}: {
  courseId: string;
  section: CanvasCourseSnapshot['section'] | null;
  fallbackTitle: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(section?.title ?? fallbackTitle);
  const [gradient, setGradient] = useState(section?.gradient ?? 'gradient-1');
  const [absencesEnabled, setAbsencesEnabled] = useState(typeof section?.permittedAbsences === 'number');
  const [permMode, setPermMode] = useState<'policy' | 'custom'>(section?.permittedAbsencesMode ?? 'policy');
  const [timesPerWeek, setTimesPerWeek] = useState<1 | 2 | 3>((section?.policyTimesPerWeek as 1 | 2 | 3 | null) ?? 3);
  const [duration, setDuration] = useState<'semester' | '8week'>(section?.policyDuration ?? 'semester');
  const [customAbsences, setCustomAbsences] = useState(
    typeof section?.permittedAbsences === 'number' ? String(section.permittedAbsences) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      let permittedAbsences: number | undefined;
      if (absencesEnabled) {
        if (permMode === 'policy') {
          permittedAbsences = policyAbsenceLimit(timesPerWeek, duration);
        } else {
          const count = Number(customAbsences);
          permittedAbsences = Number.isFinite(count) ? Math.max(0, Math.min(60, Math.floor(count))) : undefined;
        }
      }
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          gradient,
          permittedAbsences,
          clearPermittedAbsences: !absencesEnabled,
          permittedAbsencesMode: absencesEnabled ? permMode : undefined,
          policyTimesPerWeek: absencesEnabled && permMode === 'policy' ? timesPerWeek : undefined,
          policyDuration: absencesEnabled && permMode === 'policy' ? duration : undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to save section settings');
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save section settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</div>
      ) : null}

      <div>
        <TextInput
          className="text-lg leading-tight font-bold"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Enter section title"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Color</label>
        <div className="grid grid-cols-4 gap-2">
          {gradients.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGradient(item.id)}
              aria-pressed={gradient === item.id}
              aria-label={item.name}
              className={`relative aspect-[3/2] w-full rounded border-0 transition overflow-hidden ${item.class} ${gradient === item.id ? 'ring-4 ring-neutral-700 dark:ring-neutral-300 ring-offset-2 ring-offset-white dark:ring-offset-neutral-900' : 'hover:opacity-95'}`}
              title={item.name}
            >
              <div className="absolute inset-0 bg-black/10" />
              <div className="absolute inset-0 grid place-items-center text-white text-center px-2">
                <div className="font-bold text-sm leading-tight">{title || 'Section'}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="inline-flex items-center gap-2">
            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Elective Absence limit</span>
            <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs text-neutral-700 dark:text-neutral-300" title="Track Elective Absences used by each student, and monitor whether students use more than the permitted number.">?</span>
          </div>
          <button onClick={() => setAbsencesEnabled((value) => !value)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${absencesEnabled ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={absencesEnabled} aria-label="Toggle elective absence tracking">
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${absencesEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
          </button>
        </div>
        {absencesEnabled ? (
          <div className="space-y-2 pl-3 border-l border-neutral-200 dark:border-neutral-800">
            <div className="flex gap-2 flex-wrap">
              <button className={`px-3 py-1.5 rounded border transition-colors ${permMode === 'policy' ? 'bg-blue-600 text-white border-blue-600' : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'}`} onClick={() => setPermMode('policy')}>University Policy</button>
              <button className={`px-3 py-1.5 rounded border transition-colors ${permMode === 'custom' ? 'bg-blue-600 text-white border-blue-600' : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'}`} onClick={() => setPermMode('custom')}>Custom</button>
            </div>
            {permMode === 'policy' ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Meets</span>
                <select className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={timesPerWeek} onChange={(event) => setTimesPerWeek(Number(event.target.value) as 1 | 2 | 3)}>
                  <option value={1}>1x/week</option>
                  <option value={2}>2x/week</option>
                  <option value={3}>3x/week</option>
                </select>
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Course length</span>
                <select className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={duration} onChange={(event) => setDuration(event.target.value as 'semester' | '8week')}>
                  <option value="semester">Semester-long</option>
                  <option value="8week">8-week</option>
                </select>
                <span className="text-sm text-neutral-700 dark:text-neutral-300">Permitted: <span className="font-medium">{policyAbsenceLimit(timesPerWeek, duration)}</span></span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Number</span>
                <TextInput value={customAbsences} onChange={(event) => setCustomAbsences(event.target.value)} placeholder="e.g., 3" />
              </div>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex gap-2 pt-4 justify-end">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button onClick={save} disabled={saving || !title.trim()}>{saving ? 'Saving...' : 'Save Changes'}</Button>
      </div>
    </div>
  );
}
