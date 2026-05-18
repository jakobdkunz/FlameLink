'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Badge, Button, Card, Skeleton } from '@flamelink/ui';
import { HiOutlineDocumentArrowDown } from 'react-icons/hi2';
import { SectionHeader } from '../_components/SectionHeader';

type Status = 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';

type Student = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  totalAbsences?: number;
};

type AttendanceHistory = {
  students: Student[];
  days: { id: string; date: string }[];
  records: {
    studentId: string;
    records: {
      classDayId: string;
      studentId: string;
      status: Status;
      originalStatus: Status;
      isManual: boolean;
      manualChange?: { status: Status; teacherName: string; createdAt: number } | null;
    }[];
  }[];
  totalDays: number;
  offset: number;
  limit: number;
};

function formatDateMDY(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map((part) => parseInt(part, 10));
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${year}`;
}

function formatDateObjectMDY(date: Date) {
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
}

function statusBadge(status: Status, isManual?: boolean) {
  const marker = isManual ? '*' : '';
  switch (status) {
    case 'PRESENT':
      return <Badge tone="green">P{marker}</Badge>;
    case 'ABSENT':
      return <Badge tone="red">A{marker}</Badge>;
    case 'EXCUSED':
      return <Badge tone="yellow">E{marker}</Badge>;
    case 'NOT_JOINED':
      return <Badge tone="gray">NE{marker}</Badge>;
    default:
      return <span className="text-slate-400">-{marker}</span>;
  }
}

function TooltipOverlay({
  visible,
  text,
  anchorX,
  anchorY,
}: {
  visible: boolean;
  text: string;
  anchorX: number;
  anchorY: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: anchorX, top: anchorY });

  useLayoutEffect(() => {
    if (!visible) return;
    const element = ref.current;
    if (!element) return;
    const margin = 8;
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const left = Math.min(window.innerWidth - margin - width, Math.max(margin, anchorX - width / 2));
    let top = anchorY - margin - height;
    if (top < margin) top = anchorY + margin;
    setPosition({ left, top });
  }, [visible, anchorX, anchorY]);

  if (!visible) return null;
  return createPortal(
    <div
      ref={ref}
      style={{ position: 'fixed', left: position.left, top: position.top, zIndex: 9999, maxWidth: 'calc(100vw - 16px)' }}
      className="pointer-events-none px-3 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg"
    >
      {text}
    </div>,
    document.body
  );
}

export function TeacherCanvasHistory({
  courseId,
  courseTitle,
  gradient,
}: {
  courseId: string;
  courseTitle: string;
  gradient: string;
}) {
  const [offset, setOffset] = useState(0);
  const [limit] = useState(12);
  const [attendance, setAttendance] = useState<AttendanceHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [updatingCell, setUpdatingCell] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; anchorX: number; anchorY: number }>(
    { visible: false, text: '', anchorX: 0, anchorY: 0 }
  );

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/history?offset=${offset}&limit=${limit}`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load course history');
      setAttendance(payload.attendance);
      setError(null);
    } catch (historyError) {
      setError(historyError instanceof Error ? historyError.message : 'Unable to load course history');
    } finally {
      setLoading(false);
    }
  }, [courseId, limit, offset]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const students = attendance?.students ?? [];
  const days = attendance?.days ?? [];
  const totalDays = attendance?.totalDays ?? 0;
  const canPrevious = offset > 0;
  const canNext = attendance ? offset + Math.min(limit, attendance.days.length) < attendance.totalDays : false;
  const visibleStart = totalDays > 0 ? Math.min(totalDays, offset + 1) : 0;
  const visibleEnd = totalDays > 0 ? Math.min(totalDays, offset + days.length) : 0;

  function showTooltip(text: string, rect: DOMRect) {
    setTooltip({ visible: true, text, anchorX: rect.left + rect.width / 2, anchorY: rect.top });
  }

  function hideTooltip() {
    setTooltip((current) => ({ ...current, visible: false }));
  }

  const exportCsv = useCallback(async () => {
    setExporting(true);
    setError(null);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/history/export`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to export course history');
      const rows = payload.rows as Array<{ firstName: string; lastName: string; email: string; statuses: string[] }>;
      const header = ['First Name', 'Last Name', 'Email', ...(payload.days as string[])];
      const lines = [header, ...rows.map((row) => [row.firstName, row.lastName, row.email, ...row.statuses.map((status) => status || 'BLANK')])];
      const csv = lines.map((cols) => cols.map((col) => {
        const value = String(col ?? '');
        return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
      }).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `attendance_${courseId}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Unable to export course history');
    } finally {
      setExporting(false);
    }
  }, [courseId]);

  const updateStatus = useCallback(async (classDayId: string, studentId: string, status: Status) => {
    const key = `${classDayId}-${studentId}`;
    setUpdatingCell(key);
    setError(null);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/history/manual-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classDayId, studentId, status }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to update attendance status');
      await loadHistory();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update attendance status');
    } finally {
      setUpdatingCell(null);
    }
  }, [courseId, loadHistory]);

  function renderStatusCell(
    record: {
      classDayId: string;
      studentId: string;
      status: Status;
      originalStatus: Status;
      isManual: boolean;
      manualChange?: { status: Status; teacherName: string; createdAt: number } | null;
    },
    studentName: string,
    date: string
  ) {
    const showManualIndicators = record.isManual && record.status !== record.originalStatus;
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const year = Number(parts.find((part) => part.type === 'year')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    const day = Number(parts.find((part) => part.type === 'day')?.value);
    const startOfToday = Date.UTC(year, month - 1, day, 5, 0, 0, 0);
    const timeParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(startOfToday);
    const hours = Number(timeParts.find((part) => part.type === 'hour')?.value);
    const minutes = Number(timeParts.find((part) => part.type === 'minute')?.value);
    const seconds = Number(timeParts.find((part) => part.type === 'second')?.value);
    const easternTodayStartMs = startOfToday - (((hours * 60 + minutes) * 60 + seconds) * 1000);
    const isPastDay = new Date(date).getTime() < easternTodayStartMs;
    const statusOptions: { value: Status; label: string; disabled?: boolean }[] = [
      { value: 'PRESENT', label: 'P' },
      { value: 'ABSENT', label: 'A' },
      { value: 'EXCUSED', label: 'E' },
      { value: 'NOT_JOINED', label: 'NE' },
      { value: 'BLANK', label: '-', disabled: record.originalStatus !== 'BLANK' || isPastDay },
    ];
    const key = `${record.classDayId}-${record.studentId}`;
    const tooltipText = showManualIndicators && record.manualChange
      ? `Instructor manually changed the status to ${record.status} on ${formatDateObjectMDY(new Date(record.manualChange.createdAt))}`
      : (() => {
          switch (record.status) {
            case 'PRESENT':
              return `${studentName} was Present in class on ${formatDateMDY(date)}.`;
            case 'ABSENT':
              return `${studentName} was Absent on ${formatDateMDY(date)}.`;
            case 'EXCUSED':
              return `${studentName} was Excused on ${formatDateMDY(date)}.`;
            case 'NOT_JOINED':
              return `${studentName} was not enrolled in this section on ${formatDateMDY(date)}.`;
            default:
              return `No attendance recorded for ${studentName} on ${formatDateMDY(date)}.`;
          }
        })();
    let selectElement: HTMLSelectElement | null = null;
    return (
      <div
        className="relative group cursor-pointer select-none flex items-center justify-center"
        onMouseEnter={(event) => showTooltip(tooltipText, event.currentTarget.getBoundingClientRect())}
        onMouseLeave={hideTooltip}
        onTouchStart={(event) => showTooltip(tooltipText, event.currentTarget.getBoundingClientRect())}
        onTouchEnd={hideTooltip}
        onClick={() => selectElement?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectElement?.click();
          }
        }}
        tabIndex={0}
        aria-label={tooltipText}
      >
        <select
          ref={(element) => { selectElement = element; }}
          value={record.status}
          disabled={updatingCell === key}
          onChange={(event) => void updateStatus(record.classDayId, record.studentId, event.target.value as Status)}
          className="absolute inset-0 z-20 opacity-[0.01] bg-transparent border-none cursor-pointer pointer-events-auto w-full h-full p-0 focus:outline-none focus:ring-2 focus:ring-primary rounded disabled:cursor-wait"
          aria-label="Change attendance status"
        >
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
          ))}
        </select>
        <div className="pointer-events-none flex items-center justify-center group-hover:brightness-95">
          {statusBadge(record.status, showManualIndicators)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader loaded title={courseTitle} gradient={gradient} />
      <TooltipOverlay visible={tooltip.visible} text={tooltip.text} anchorX={tooltip.anchorX} anchorY={tooltip.anchorY} />
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="pt-4 pb-4 px-2 sm:px-4">
          {error ? (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</div>
          ) : null}
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm text-slate-600 dark:text-slate-400 pl-2 sm:pl-4">
              {loading && !attendance ? 'Loading...' : `${visibleStart}-${visibleEnd} of ${totalDays} class days`}
            </div>
            <div className="flex items-center gap-2 sm:gap-3 pr-2 sm:pr-4">
              <Button variant="ghost" disabled={exporting || loading} onClick={exportCsv} className="inline-flex items-center gap-2">
                <HiOutlineDocumentArrowDown className="h-5 w-5" />
                <span className="hidden sm:inline">{exporting ? 'Exporting...' : 'Export CSV'}</span>
              </Button>
              <div className="flex items-center gap-2 sm:gap-4">
                <Button variant="ghost" onClick={() => setOffset((value) => Math.max(0, value - limit))} disabled={!canPrevious || loading}>
                  ← <span className="hidden sm:inline">Previous</span>
                </Button>
                <Button variant="ghost" onClick={() => setOffset((value) => value + limit)} disabled={!canNext || loading}>
                  <span className="hidden sm:inline">Next</span> →
                </Button>
              </div>
            </div>
          </div>

          {loading && !attendance ? (
            <div className="space-y-2 px-2 sm:px-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3">
                  <Skeleton className="h-8 w-56 rounded" />
                  <Skeleton className="h-8 flex-1 rounded" />
                </div>
              ))}
            </div>
          ) : totalDays === 0 || students.length === 0 ? (
            <div className="py-12 grid place-items-center">
              <div className="text-center max-w-md">
                <div className="text-lg font-semibold mb-1">No attendance history yet</div>
                <div className="text-slate-600 dark:text-slate-300">Start taking attendance to see it appear here.</div>
              </div>
            </div>
          ) : (
            <div className="relative overflow-x-auto w-full">
              <table className="border-separate border-spacing-0 table-fixed min-w-full">
                <colgroup>
                  <col style={{ width: 220 }} />
                  {days.map((day) => <col key={day.id} style={{ width: 96 }} />)}
                </colgroup>
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-white dark:bg-neutral-900 pl-4 pr-1 py-2 text-left">Student</th>
                    {days.map((day) => (
                      <th key={day.id} className="pl-1 pr-2 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 text-center whitespace-nowrap">
                        {formatDateMDY(day.date)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {students.map((student, studentIndex) => {
                    const name = `${student.firstName} ${student.lastName}`.trim() || student.email;
                    const attendanceRows = attendance?.records?.[studentIndex]?.records ?? [];
                    return (
                      <tr key={student.id} className="odd:bg-slate-50 dark:odd:bg-neutral-900">
                        <td className="sticky left-0 z-10 bg-white dark:bg-neutral-900 pl-4 pr-1 py-1 text-sm">
                          <div className="font-medium truncate whitespace-nowrap overflow-hidden sr-student-name">{name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate whitespace-nowrap overflow-hidden hidden sm:block">{student.email}</div>
                          <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                            Absences: <span className="font-medium text-slate-700 dark:text-slate-300">{student.totalAbsences ?? '-'}</span>
                          </div>
                        </td>
                        {days.map((day, dayIndex) => {
                          const record = attendanceRows[dayIndex];
                          return (
                            <td key={`${student.id}-${day.id}`} className="pl-1 pr-2 py-2 text-center">
                              {record ? renderStatusCell(record, name, day.date) : <span className="text-slate-400">-</span>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
