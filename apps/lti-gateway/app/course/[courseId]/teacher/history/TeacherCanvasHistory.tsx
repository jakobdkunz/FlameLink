'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Skeleton, AttendanceHistorySkeleton } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQueries, useQuery, type RequestForQueries } from 'convex/react';
import { HiOutlineArrowPath, HiOutlineDocumentArrowDown, HiOutlineMagnifyingGlass } from 'react-icons/hi2';
import {
  batchAttendanceSummaryStudentIds,
  getEasternDayBounds,
  getEasternStartOfDay,
} from '@flamelink/lib';
import { SectionHeader } from '../_components/SectionHeader';
import { useLtiClientSession } from '../../../../_components/lti-convex-provider';
import {
  AttendanceStatusBadge,
  TooltipOverlay,
  formatDateMDY,
  formatDateObjectMDY,
  type AttendanceStatus as Status,
} from '../../../../_components/attendance-history-ui';

type Student = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  totalAbsences?: number;
};
type RosterIndexStudent = { id: string; firstName: string; lastName: string; email: string };
type RosterIndex = { students: RosterIndexStudent[]; totalStudents: number };
type AttendanceSummaryResult = {
  summaries: Array<{ studentId: string; totalAbsences: number; computedAt: number }>;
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
  totalStudents: number;
  offset: number;
  limit: number;
  studentOffset: number;
  studentLimit: number;
  studentSearch: string;
};

const STUDENT_PAGE_SIZE = 25;
const HISTORY_QUERY_CACHE_TTL_MS = 5 * 60 * 1000;

export function TeacherCanvasHistory({
  courseId,
  courseTitle,
  gradient,
  embedded = false,
}: {
  courseId: string;
  courseTitle: string;
  gradient: string;
  embedded?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [followLatest, setFollowLatest] = useState(true);
  const [limit, setLimit] = useState(12);
  const [studentSearchInput, setStudentSearchInput] = useState('');
  const [debouncedStudentSearch, setDebouncedStudentSearch] = useState('');
  const [visibleStudentLimit, setVisibleStudentLimit] = useState(STUDENT_PAGE_SIZE);
  const [isLoadingMoreStudents, setIsLoadingMoreStudents] = useState(false);
  const [showAbsenceTotals, setShowAbsenceTotals] = useState(false);
  const [warmingAbsenceTotals, setWarmingAbsenceTotals] = useState(false);
  const [absenceSummaryDayStart, setAbsenceSummaryDayStart] = useState(() => getEasternStartOfDay());
  const [hasCompleteUnfilteredRoster, setHasCompleteUnfilteredRoster] = useState(false);
  const [cachedAttendance, setCachedAttendance] = useState<AttendanceHistory | null>(null);
  const [loadedStudentSearch, setLoadedStudentSearch] = useState('');
  const [hasLoadedInitialAttendance, setHasLoadedInitialAttendance] = useState(false);
  const attendanceCacheRef = useRef<Map<string, { value: AttendanceHistory; cachedAt: number }>>(new Map());
  const [attendanceCacheRevision, setAttendanceCacheRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [updatingCell, setUpdatingCell] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; anchorX: number; anchorY: number }>(
    { visible: false, text: '', anchorX: 0, anchorY: 0 }
  );
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [isCompactGrid, setIsCompactGrid] = useState(false);
  const [gridContainerWidth, setGridContainerWidth] = useState(0);
  const [studentColumnWidth, setStudentColumnWidth] = useState(220);
  const [gridFillerWidth, setGridFillerWidth] = useState(0);
  const dayColumnWidth = isCompactGrid ? 48 : 96;
  const dayColumnPadding = 12;

  const recomputeVisibleDays = useCallback(() => {
    const container = gridContainerRef.current;
    if (!container) return;
    const width = container.getBoundingClientRect().width || container.clientWidth || 0;
    if (width < 1) return;

    const compact = width < 640;
    const baseStudentWidth = compact ? 120 : 220;
    const perDayWidth = (compact ? 48 : 96) + dayColumnPadding;
    const nextLimit = Math.min(
      60,
      Math.max(1, Math.floor((Math.max(0, width - baseStudentWidth) + 4) / perDayWidth))
    );

    setIsCompactGrid(compact);
    setGridContainerWidth(Math.round(width));
    setLimit((current) => current === nextLimit ? current : nextLimit);
  }, []);

  useEffect(() => {
    if (!showAbsenceTotals) return;
    const now = Date.now();
    const { nextStartMs } = getEasternDayBounds(now);
    const timeout = window.setTimeout(() => {
      setAbsenceSummaryDayStart(getEasternStartOfDay());
    }, Math.max(1_000, nextStartMs - now + 1_000));
    return () => window.clearTimeout(timeout);
  }, [absenceSummaryDayStart, showAbsenceTotals]);

  const { session, loading: sessionLoading, error: sessionError } = useLtiClientSession();
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedStudentSearch(studentSearchInput.trim());
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [studentSearchInput]);
  const updateCanvasManualStatus = useMutation(api.functions.canvas.updateCanvasManualStatus);
  const warmCanvasSectionAttendanceSummaries = useMutation(api.functions.canvas.warmCanvasSectionAttendanceSummaries);
  const currentStudentSearch = studentSearchInput.trim();
  const rosterIndex = useQuery(
    api.functions.canvas.getCanvasSectionHistoryRosterIndex,
    session && hasLoadedInitialAttendance
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
        }
      : 'skip'
  ) as RosterIndex | undefined;
  const rosterSearchMatches = useMemo(() => {
    const search = currentStudentSearch.toLowerCase();
    if (!search || !rosterIndex) return [];
    return rosterIndex.students.filter((student) =>
      `${student.firstName} ${student.lastName} ${student.lastName} ${student.firstName} ${student.email}`
        .toLowerCase()
        .includes(search)
    );
  }, [currentStudentSearch, rosterIndex]);
  const debouncedRosterSearchMatches = useMemo(() => {
    const search = debouncedStudentSearch.toLowerCase();
    if (!search || !rosterIndex) return [];
    return rosterIndex.students.filter((student) =>
      `${student.firstName} ${student.lastName} ${student.lastName} ${student.firstName} ${student.email}`
        .toLowerCase()
        .includes(search)
    );
  }, [debouncedStudentSearch, rosterIndex]);
  const currentRosterStudentIds = currentStudentSearch && rosterIndex
    ? rosterSearchMatches.slice(0, visibleStudentLimit).map((student) => student.id as Id<'users'>)
    : undefined;
  const debouncedRosterStudentIds = debouncedStudentSearch && rosterIndex
    ? debouncedRosterSearchMatches.slice(0, visibleStudentLimit).map((student) => student.id as Id<'users'>)
    : undefined;
  const studentSearchForQuery = hasCompleteUnfilteredRoster ? undefined : debouncedStudentSearch || undefined;
  const attendanceQueryArgs = session
    ? {
        sectionId: session.sectionId as Id<'sections'>,
        canvasSessionToken: session.clientToken,
        offset,
        latest: followLatest,
        limit,
        studentOffset: 0,
        studentLimit: visibleStudentLimit,
        studentSearch: rosterIndex ? undefined : studentSearchForQuery,
        studentIds: debouncedRosterStudentIds,
      }
    : null;
  const attendanceCacheKey = attendanceQueryArgs ? JSON.stringify(attendanceQueryArgs) : null;
  const cachedAttendanceForQuery = useMemo(() => {
    void attendanceCacheRevision;
    if (!attendanceCacheKey) return undefined;
    const cached = attendanceCacheRef.current.get(attendanceCacheKey);
    if (!cached) return undefined;
    if (Date.now() - cached.cachedAt > HISTORY_QUERY_CACHE_TTL_MS) {
      attendanceCacheRef.current.delete(attendanceCacheKey);
      return undefined;
    }
    return cached.value;
  }, [attendanceCacheKey, attendanceCacheRevision]);
  const instantAttendanceCacheKey = attendanceQueryArgs && !hasCompleteUnfilteredRoster && currentStudentSearch !== (studentSearchForQuery || '')
    ? JSON.stringify({
        ...attendanceQueryArgs,
        studentSearch: rosterIndex ? undefined : currentStudentSearch || undefined,
        studentIds: currentRosterStudentIds,
      })
    : null;
  const instantCachedAttendance = useMemo(() => {
    void attendanceCacheRevision;
    if (!instantAttendanceCacheKey) return undefined;
    const cached = attendanceCacheRef.current.get(instantAttendanceCacheKey);
    if (!cached) return undefined;
    if (Date.now() - cached.cachedAt > HISTORY_QUERY_CACHE_TTL_MS) {
      attendanceCacheRef.current.delete(instantAttendanceCacheKey);
      return undefined;
    }
    return cached.value;
  }, [instantAttendanceCacheKey, attendanceCacheRevision]);
  const liveAttendance = useQuery(
    api.functions.canvas.getCanvasSectionHistory,
    attendanceQueryArgs && !cachedAttendanceForQuery && !instantCachedAttendance ? attendanceQueryArgs : 'skip'
  ) as AttendanceHistory | undefined;
  const attendance = instantCachedAttendance ?? liveAttendance ?? cachedAttendanceForQuery;
  useEffect(() => {
    if (followLatest && attendance && offset !== attendance.offset) {
      setOffset(attendance.offset);
    }
  }, [attendance, followLatest, offset]);
  useEffect(() => {
    if (isLoadingMoreStudents && attendance) setIsLoadingMoreStudents(false);
  }, [attendance, isLoadingMoreStudents]);
  useEffect(() => {
    if (!attendance) return;
    if (liveAttendance && attendanceCacheKey) {
      attendanceCacheRef.current.set(attendanceCacheKey, { value: liveAttendance, cachedAt: Date.now() });
      if (attendanceCacheRef.current.size > 30) {
        const oldestKey = attendanceCacheRef.current.keys().next().value;
        if (oldestKey) attendanceCacheRef.current.delete(oldestKey);
      }
    }
    setCachedAttendance(attendance);
    setHasLoadedInitialAttendance(true);
    setLoadedStudentSearch(attendance.studentSearch || '');
    if (!attendance.studentSearch) {
      setHasCompleteUnfilteredRoster(attendance.students.length >= attendance.totalStudents);
    }
  }, [attendance, liveAttendance, attendanceCacheKey]);
  const clearAttendanceCache = useCallback(() => {
    attendanceCacheRef.current.clear();
    setAttendanceCacheRevision((revision) => revision + 1);
  }, []);
  const visibleAttendance = attendance ?? cachedAttendance;
  const loading = sessionLoading || !visibleAttendance;

  const students = useMemo(() => visibleAttendance?.students ?? [], [visibleAttendance?.students]);
  const days = (visibleAttendance?.days ?? []).slice(0, limit);
  const totalDays = visibleAttendance?.totalDays ?? 0;
  const totalStudents = visibleAttendance?.totalStudents ?? students.length;
  const expectedStudentIdsKey = debouncedRosterStudentIds?.join('|') ?? '';
  const loadedStudentIdsKey = students.map((student) => student.id).join('|');
  const isStudentSearchDebouncing =
    !hasCompleteUnfilteredRoster && !instantCachedAttendance && currentStudentSearch !== debouncedStudentSearch;
  const isStudentSearchRefreshing =
    !hasCompleteUnfilteredRoster &&
    !instantCachedAttendance &&
    !isStudentSearchDebouncing &&
    (rosterIndex && currentStudentSearch
      ? expectedStudentIdsKey !== loadedStudentIdsKey
      : (studentSearchForQuery || '') !== loadedStudentSearch);
  const isStudentSearchPending = isStudentSearchDebouncing || isStudentSearchRefreshing;
  const displayedStudents = useMemo(() => {
    const search = studentSearchInput.trim().toLowerCase();
    if (!search) return students;
    if (rosterIndex) {
      return rosterSearchMatches.slice(0, visibleStudentLimit);
    }
    return students.filter((student) =>
      `${student.firstName} ${student.lastName} ${student.lastName} ${student.firstName} ${student.email}`
        .toLowerCase()
        .includes(search)
    );
  }, [rosterIndex, rosterSearchMatches, studentSearchInput, students, visibleStudentLimit]);
  useEffect(() => {
    recomputeVisibleDays();
    const container = gridContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recomputeVisibleDays);
    observer.observe(container);
    return () => observer.disconnect();
  }, [displayedStudents.length, loading, recomputeVisibleDays, totalDays]);
  const recordByStudentId = useMemo(() => {
    const byId = new Map<string, AttendanceHistory['records'][number]>();
    for (const row of visibleAttendance?.records ?? []) {
      byId.set(String(row.studentId), row);
    }
    return byId;
  }, [visibleAttendance?.records]);
  const canShowMoreStudents =
    (currentStudentSearch && rosterIndex
      ? displayedStudents.length < rosterSearchMatches.length
      : students.length < totalStudents) && !isStudentSearchPending;
  const displayedTotalStudents = currentStudentSearch && rosterIndex ? rosterSearchMatches.length : totalStudents;
  const emptyStudentSearchIsPending =
    totalDays > 0 && displayedStudents.length === 0 && isStudentSearchPending;
  const displayedStudentIds = useMemo(
    () => displayedStudents.map((student) => student.id as Id<'users'>),
    [displayedStudents]
  );
  const attendanceSummaryQueries = useMemo<RequestForQueries>(() => {
    if (!showAbsenceTotals || !session || displayedStudentIds.length === 0) return {};
    const queries: RequestForQueries = {};
    for (const studentIds of batchAttendanceSummaryStudentIds(displayedStudentIds)) {
      queries[studentIds.join('|')] = {
        query: api.functions.canvas.getCanvasSectionAttendanceSummaries,
        args: {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          studentIds,
          currentDayStart: absenceSummaryDayStart,
        },
      };
    }
    return queries;
  }, [absenceSummaryDayStart, displayedStudentIds, session, showAbsenceTotals]);
  const attendanceSummaryResults = useQueries(attendanceSummaryQueries) as Record<
    string,
    AttendanceSummaryResult | undefined | Error
  >;
  const attendanceSummariesLoading = Object.values(attendanceSummaryResults).some(
    (result) => result === undefined
  );
  const absenceTotalsByStudent = useMemo(() => {
    const byId = new Map<string, number>();
    for (const result of Object.values(attendanceSummaryResults)) {
      if (!result || result instanceof Error) continue;
      for (const summary of result.summaries) {
        byId.set(String(summary.studentId), summary.totalAbsences);
      }
    }
    return byId;
  }, [attendanceSummaryResults]);
  const missingAbsenceTotalStudentIds = useMemo(
    () => displayedStudentIds.filter((studentId) => !absenceTotalsByStudent.has(String(studentId))),
    [absenceTotalsByStudent, displayedStudentIds]
  );
  const warmingAbsenceStudentIdsRef = useRef(new Set<string>());
  const warmVisibleAbsenceTotals = useCallback(async (studentIds: Id<'users'>[]) => {
    if (!session || studentIds.length === 0) return;
    const studentIdsToWarm = studentIds.filter(
      (studentId) => !warmingAbsenceStudentIdsRef.current.has(String(studentId))
    );
    if (studentIdsToWarm.length === 0) return;
    for (const studentId of studentIdsToWarm) {
      warmingAbsenceStudentIdsRef.current.add(String(studentId));
    }
    setWarmingAbsenceTotals(true);
    try {
      for (const batch of batchAttendanceSummaryStudentIds(studentIdsToWarm)) {
        await warmCanvasSectionAttendanceSummaries({
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          studentIds: batch,
        });
      }
    } catch (warmError) {
      setError(warmError instanceof Error ? warmError.message : 'Unable to load absence totals');
    } finally {
      for (const studentId of studentIdsToWarm) {
        warmingAbsenceStudentIdsRef.current.delete(String(studentId));
      }
      setWarmingAbsenceTotals(warmingAbsenceStudentIdsRef.current.size > 0);
    }
  }, [session, warmCanvasSectionAttendanceSummaries]);
  useEffect(() => {
    if (
      !showAbsenceTotals ||
      attendanceSummariesLoading ||
      missingAbsenceTotalStudentIds.length === 0 ||
      isStudentSearchPending
    ) return;
    void warmVisibleAbsenceTotals(missingAbsenceTotalStudentIds);
  }, [attendanceSummariesLoading, isStudentSearchPending, missingAbsenceTotalStudentIds, showAbsenceTotals, warmVisibleAbsenceTotals]);
  const canPrevious = offset > 0;
  const canNext = visibleAttendance ? offset + Math.min(limit, visibleAttendance.days.length) < visibleAttendance.totalDays : false;
  const visibleStart = totalDays > 0 ? Math.min(totalDays, offset + 1) : 0;
  const visibleEnd = totalDays > 0 ? Math.min(totalDays, offset + days.length) : 0;

  useEffect(() => {
    if (!visibleAttendance) return;
    const maxOffset = Math.max(0, visibleAttendance.totalDays - Math.max(1, limit));
    if (offset > maxOffset) setOffset(maxOffset);
  }, [limit, offset, visibleAttendance]);

  useEffect(() => {
    if (!gridContainerWidth) return;
    const baseStudentWidth = isCompactGrid ? 120 : 220;
    const perDayWidth = dayColumnWidth + dayColumnPadding;
    const slack = Math.max(0, gridContainerWidth - baseStudentWidth - perDayWidth * days.length);
    const maxStudentGrowth = isCompactGrid ? 56 : 120;
    const studentGrowth = Math.min(slack, maxStudentGrowth);
    setStudentColumnWidth(Math.round(baseStudentWidth + studentGrowth));
    setGridFillerWidth(Math.round(Math.max(0, slack - studentGrowth)));
  }, [dayColumnWidth, days.length, gridContainerWidth, isCompactGrid]);

  function updateStudentSearch(value: string) {
    setStudentSearchInput(value);
    setIsLoadingMoreStudents(false);
    if (!hasCompleteUnfilteredRoster) {
      setVisibleStudentLimit(STUDENT_PAGE_SIZE);
    }
  }

  function showMoreStudents() {
    if (isLoadingMoreStudents) return;
    setIsLoadingMoreStudents(true);
    setVisibleStudentLimit((value) => value + STUDENT_PAGE_SIZE);
  }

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
    if (!session) return;
    const key = `${classDayId}-${studentId}`;
    setUpdatingCell(key);
    setError(null);
    try {
      await updateCanvasManualStatus({
        sectionId: session.sectionId as Id<'sections'>,
        canvasSessionToken: session.clientToken,
        classDayId: classDayId as Id<'classDays'>,
        studentId: studentId as Id<'users'>,
        status,
      });
      clearAttendanceCache();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Unable to update attendance status');
    } finally {
      setUpdatingCell(null);
    }
  }, [session, updateCanvasManualStatus, clearAttendanceCache]);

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
    const isPastDay = new Date(date).getTime() < getEasternStartOfDay();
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
          <AttendanceStatusBadge status={record.status} isManual={showManualIndicators} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!embedded ? <SectionHeader loaded title={courseTitle} gradient={gradient} /> : null}
      <TooltipOverlay visible={tooltip.visible} text={tooltip.text} anchorX={tooltip.anchorX} anchorY={tooltip.anchorY} />
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="pt-4 pb-4 px-2 sm:px-4">
          {error || sessionError ? (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error || sessionError}</div>
          ) : null}
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm text-slate-600 dark:text-slate-400 pl-2 sm:pl-4">
              {loading && !visibleAttendance ? 'Loading...' : `${visibleStart}-${visibleEnd} of ${totalDays} class days`}
            </div>
            <div className="flex items-center gap-2 sm:gap-3 pr-2 sm:pr-4">
              <Button variant="ghost" disabled={exporting || loading} onClick={exportCsv} className="inline-flex items-center gap-2">
                <HiOutlineDocumentArrowDown className="h-5 w-5" />
                <span className="hidden sm:inline">{exporting ? 'Exporting...' : 'Export CSV'}</span>
              </Button>
              <div className="flex items-center gap-2 sm:gap-4">
                <Button variant="ghost" onClick={() => { setFollowLatest(false); setOffset((value) => Math.max(0, value - limit)); }} disabled={!canPrevious || loading}>
                  ← <span className="hidden sm:inline">Previous</span>
                </Button>
                <Button variant="ghost" onClick={() => { setFollowLatest(false); setOffset((value) => value + limit); }} disabled={!canNext || loading}>
                  <span className="hidden sm:inline">Next</span> →
                </Button>
              </div>
            </div>
          </div>
          <div className="mb-3 flex flex-col gap-2 px-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <label className="relative flex flex-1 flex-col gap-1 text-sm text-slate-600 dark:text-slate-300 sm:max-w-md">
              <span className="sr-only">Search students</span>
              <HiOutlineMagnifyingGlass
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400 dark:text-neutral-500"
              />
              <input
                type="search"
                value={studentSearchInput}
                onChange={(event) => updateStudentSearch(event.target.value)}
                placeholder="Search students by name or email"
                className="h-10 rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3 text-sm text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200 dark:border-neutral-700 dark:bg-neutral-900 dark:text-slate-100 dark:focus:border-neutral-500 dark:focus:ring-neutral-800"
              />
            </label>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {isStudentSearchPending ? null : (
                <>
                  <span>{Math.min(displayedStudents.length, displayedTotalStudents)} of {displayedTotalStudents} students shown</span>
                  {displayedStudents.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (showAbsenceTotals) {
                          setShowAbsenceTotals(false);
                        } else {
                          setAbsenceSummaryDayStart(getEasternStartOfDay());
                          setShowAbsenceTotals(true);
                        }
                      }}
                      className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-950 dark:text-slate-300 dark:decoration-neutral-600 dark:hover:text-white"
                    >
                      {showAbsenceTotals ? (warmingAbsenceTotals ? 'Loading...' : 'Hide absence totals') : 'Show absence totals'}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {loading && !visibleAttendance ? (
            <AttendanceHistorySkeleton />
          ) : totalDays === 0 || displayedStudents.length === 0 ? (
            <div className="py-12 grid place-items-center">
              <div className="text-center max-w-md">
                {!emptyStudentSearchIsPending ? (
                  <div className="text-lg font-semibold mb-1">
                    {totalDays === 0 ? 'No attendance history yet' : 'No students match that search'}
                  </div>
                ) : null}
                <div className="text-slate-600 dark:text-slate-300">
                  {totalDays === 0
                    ? 'Start taking attendance to see it appear here.'
                    : emptyStudentSearchIsPending
                      ? 'Searching...'
                      : 'Try a different name or email.'}
                </div>
              </div>
            </div>
          ) : (
            <div ref={gridContainerRef} className="relative w-full overflow-hidden">
              <table className="w-full table-fixed border-separate border-spacing-0">
                <colgroup>
                  <col style={{ width: studentColumnWidth, minWidth: studentColumnWidth, maxWidth: studentColumnWidth }} />
                  <col style={{ width: gridFillerWidth, minWidth: gridFillerWidth, maxWidth: gridFillerWidth }} />
                  {days.map((day) => (
                    <col key={day.id} style={{ width: dayColumnWidth, minWidth: dayColumnWidth, maxWidth: dayColumnWidth }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th
                      className={`sticky left-0 z-10 bg-white py-2 pr-1 text-left dark:bg-neutral-900 ${isCompactGrid ? 'pl-2' : 'pl-4'}`}
                      style={{ width: studentColumnWidth, minWidth: studentColumnWidth, maxWidth: studentColumnWidth }}
                    >
                      Student
                    </th>
                    <th
                      aria-hidden
                      className="bg-white p-0 dark:bg-neutral-900"
                      style={{ width: gridFillerWidth, minWidth: gridFillerWidth, maxWidth: gridFillerWidth }}
                    />
                    {days.map((day) => (
                      <th
                        key={day.id}
                        className="whitespace-nowrap py-2 pl-1 pr-2 text-center text-sm font-medium text-slate-600 dark:text-slate-300"
                        style={{ width: dayColumnWidth, minWidth: dayColumnWidth, maxWidth: dayColumnWidth }}
                      >
                        {isCompactGrid ? day.date.slice(5).replace('-', '/') : formatDateMDY(day.date)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayedStudents.map((student) => {
                    const name = `${student.firstName} ${student.lastName}`.trim() || student.email;
                    const studentRecordRow = recordByStudentId.get(String(student.id));
                    const attendanceRows = studentRecordRow?.records ?? [];
                    const isAttendanceRowLoading = isStudentSearchPending && !studentRecordRow;
                    const hasAbsenceTotal = absenceTotalsByStudent.has(String(student.id));
                    const absenceTotal = absenceTotalsByStudent.get(String(student.id));
                    return (
                      <tr key={student.id} className="odd:bg-slate-50 dark:odd:bg-neutral-900">
                        <td
                          className={`sticky left-0 z-10 bg-white py-1 pr-1 text-sm dark:bg-neutral-900 ${isCompactGrid ? 'pl-2' : 'pl-4'}`}
                          style={{ width: studentColumnWidth, minWidth: studentColumnWidth, maxWidth: studentColumnWidth }}
                        >
                          <div className="font-medium truncate whitespace-nowrap overflow-hidden sr-student-name">{name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate whitespace-nowrap overflow-hidden hidden sm:block">{student.email}</div>
                          {showAbsenceTotals ? (
                            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                              Absences:{' '}
                              {hasAbsenceTotal ? (
                                <span className="font-medium text-slate-700 dark:text-slate-300">{absenceTotal}</span>
                              ) : (
                                <Skeleton className="inline-block h-3 w-6 rounded align-middle" />
                              )}
                            </div>
                          ) : null}
                        </td>
                        <td
                          aria-hidden
                          className="bg-white p-0 odd:bg-slate-50 dark:bg-neutral-900 dark:odd:bg-neutral-800"
                          style={{ width: gridFillerWidth, minWidth: gridFillerWidth, maxWidth: gridFillerWidth }}
                        />
                        {days.map((day, dayIndex) => {
                          const record = attendanceRows[dayIndex];
                          return (
                            <td
                              key={`${student.id}-${day.id}`}
                              className="py-2 pl-1 pr-2 text-center"
                              style={{ width: dayColumnWidth, minWidth: dayColumnWidth, maxWidth: dayColumnWidth }}
                            >
                              {record ? (
                                renderStatusCell(record, name, day.date)
                              ) : isAttendanceRowLoading ? (
                                <Skeleton className="mx-auto h-6 w-8 rounded" />
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {canShowMoreStudents ? (
                <div className="flex justify-center border-t border-slate-100 px-4 py-4 dark:border-neutral-800">
                  <Button
                    variant="ghost"
                    onClick={showMoreStudents}
                    disabled={loading || isLoadingMoreStudents}
                    aria-busy={isLoadingMoreStudents}
                    className="inline-flex items-center gap-2"
                  >
                    {isLoadingMoreStudents ? <HiOutlineArrowPath className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                    {isLoadingMoreStudents ? 'Loading Students...' : 'Show More Students'}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
