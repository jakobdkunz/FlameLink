"use client";
import { useCallback, useEffect, useRef, useState, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@workos-inc/authkit-nextjs/components';
import { Card, Badge, Button, Skeleton, Modal, AttendanceHistorySkeleton } from '@flamelink/ui';
import { HiOutlineArrowPath, HiOutlineDocumentArrowDown, HiOutlineMagnifyingGlass } from 'react-icons/hi2';
import {
  batchAttendanceSummaryStudentIds,
  formatDateMDY,
  getEasternDayBounds,
  getEasternStartOfDay,
} from '@flamelink/lib';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery, useMutation, useConvex, useQueries, type RequestForQueries } from 'convex/react';
import { useParams, useRouter } from 'next/navigation';
import { SectionHeader } from '../../modify/[id]/_components/SectionHeader';
import { useDemoUser } from '../../_components/DemoUserContext';
import { useEmbeddedHistory } from './embedded-history-context';

type Student = { id: string; firstName: string; lastName: string; email: string; totalAbsences?: number };
type RosterIndexStudent = { id: string; firstName: string; lastName: string; email: string };
type RosterIndex = { students: RosterIndexStudent[]; totalStudents: number };
type AttendanceSummaryResult = {
  summaries: Array<{ studentId: string; totalAbsences: number; computedAt: number }>;
};
type HistoryDay = { id: string; date: string; attendanceCode?: string };
type StudentRecordRow = { studentId: string; records: Record[] };
type HistoryResult = {
  students: Student[];
  days: HistoryDay[];
  records: StudentRecordRow[];
  totalDays: number;
  totalStudents: number;
  offset: number;
  limit: number;
  studentOffset: number;
  studentLimit: number;
  studentSearch?: string;
};
type Record = { 
  classDayId: string; 
  studentId: string; 
  status: Status; 
  isManual: boolean;
  originalStatus: Status; // Add this field to track original status
  manualChange?: {
    status: Status;
    teacherName: string;
    createdAt: string;
  };
};

type Status = 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';
type SectionAccessStatus =
  | { status: "ok"; section: { title?: string; gradient?: string; archivedAt?: number } }
  | { status: "forbidden" | "not_found" };
const STUDENT_PAGE_SIZE = 25;
const HISTORY_QUERY_CACHE_TTL_MS = 5 * 60 * 1000;

export default function HistoryPage() {
  const embedded = useEmbeddedHistory();
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  return isDemoMode
    ? <HistoryPageDemo embedded={embedded} />
    : <HistoryPageWorkOS embedded={embedded} />;
}

function HistoryPageDemo({ embedded }: { embedded: boolean }) {
  const { demoUserEmail } = useDemoUser();
  return <HistoryPageCore authReady={true} demoUserEmail={demoUserEmail} embedded={embedded} />;
}

function HistoryPageWorkOS({ embedded }: { embedded: boolean }) {
  const { user, loading } = useAuth();
  const authReady = !loading && !!user;
  return <HistoryPageCore authReady={authReady} embedded={embedded} />;
}

function HistoryPageCore({
  authReady,
  demoUserEmail,
  embedded,
}: {
  authReady: boolean;
  demoUserEmail?: string;
  embedded: boolean;
}) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  //
  const [requestedOffset, setOffset] = useState<number | null>(null);
  const [loadedOffset, setLoadedOffset] = useState(0);
  const offset = requestedOffset ?? loadedOffset;
  const [layoutReady, setLayoutReady] = useState(false);
  // Server-side window equals the number of columns that fit
  const [limit, setLimit] = useState<number>(12);
  const sectionId = params.id as unknown as Id<'sections'>;
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const demoArgs = useMemo(
    () => (isDemoMode && demoUserEmail ? { demoUserEmail } : {}),
    [isDemoMode, demoUserEmail]
  );
  const [studentSearchInput, setStudentSearchInput] = useState('');
  const [debouncedStudentSearch, setDebouncedStudentSearch] = useState('');
  const [visibleStudentLimit, setVisibleStudentLimit] = useState(STUDENT_PAGE_SIZE);
  const [isLoadingMoreStudents, setIsLoadingMoreStudents] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const loadMoreRequest = useRef(0);
  const loadMoreBusy = useRef(false);
  const [showAbsenceTotals, setShowAbsenceTotals] = useState(false);
  const [warmingAbsenceTotals, setWarmingAbsenceTotals] = useState(false);
  const [absenceTotalsError, setAbsenceTotalsError] = useState<string | null>(null);
  const [absenceSummaryDayStart, setAbsenceSummaryDayStart] = useState(() => getEasternStartOfDay());
  const [initialized, setInitialized] = useState(false);
  const [hasCompleteUnfilteredRoster, setHasCompleteUnfilteredRoster] = useState(false);
  const [loadedStudentSearch, setLoadedStudentSearch] = useState('');
  const historyCacheRef = useRef<Map<string, { value: HistoryResult; cachedAt: number }>>(new Map());
  const [historyCacheRevision, setHistoryCacheRevision] = useState(0);
  useEffect(() => {
    if (!showAbsenceTotals) return;
    const now = Date.now();
    const { nextStartMs } = getEasternDayBounds(now);
    const timeout = window.setTimeout(() => {
      setAbsenceSummaryDayStart(getEasternStartOfDay());
    }, Math.max(1_000, nextStartMs - now + 1_000));
    return () => window.clearTimeout(timeout);
  }, [absenceSummaryDayStart, showAbsenceTotals]);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedStudentSearch(studentSearchInput.trim());
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [studentSearchInput]);
  const currentStudentSearch = studentSearchInput.trim();
  const studentSearchForQuery = hasCompleteUnfilteredRoster ? undefined : debouncedStudentSearch || undefined;
  const sectionAccess = useQuery(
    api.functions.sections.getAccessStatus,
    authReady && params.id ? { id: sectionId, ...demoArgs } : "skip"
  ) as SectionAccessStatus | undefined;
  const section = sectionAccess?.status === "ok" ? sectionAccess.section : null;
  const rosterIndex = useQuery(
    api.functions.history.getSectionHistoryRosterIndex,
    initialized && authReady && params.id && sectionAccess?.status === "ok"
      ? { sectionId, ...demoArgs }
      : "skip"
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
  const historyQueryArgs = layoutReady && authReady && params.id && sectionAccess?.status === "ok"
    ? {
          sectionId,
          offset: requestedOffset ?? 0,
          latest: requestedOffset === null,
          limit,
          studentOffset: 0,
          studentLimit: visibleStudentLimit,
          studentSearch: rosterIndex ? undefined : studentSearchForQuery,
          studentIds: debouncedRosterStudentIds,
          ...demoArgs,
        }
    : null;
  const historyCacheKey = historyQueryArgs ? JSON.stringify(historyQueryArgs) : null;
  const cachedHistory = useMemo(() => {
    void historyCacheRevision;
    if (!historyCacheKey) return undefined;
    const cached = historyCacheRef.current.get(historyCacheKey);
    if (!cached) return undefined;
    if (Date.now() - cached.cachedAt > HISTORY_QUERY_CACHE_TTL_MS) {
      historyCacheRef.current.delete(historyCacheKey);
      return undefined;
    }
    return cached.value;
  }, [historyCacheKey, historyCacheRevision]);
  const instantHistoryCacheKey = historyQueryArgs && !hasCompleteUnfilteredRoster && currentStudentSearch !== (studentSearchForQuery || '')
    ? JSON.stringify({
        ...historyQueryArgs,
        studentSearch: rosterIndex ? undefined : currentStudentSearch || undefined,
        studentIds: currentRosterStudentIds,
      })
    : null;
  const instantCachedHistory = useMemo(() => {
    void historyCacheRevision;
    if (!instantHistoryCacheKey) return undefined;
    const cached = historyCacheRef.current.get(instantHistoryCacheKey);
    if (!cached) return undefined;
    if (Date.now() - cached.cachedAt > HISTORY_QUERY_CACHE_TTL_MS) {
      historyCacheRef.current.delete(instantHistoryCacheKey);
      return undefined;
    }
    return cached.value;
  }, [instantHistoryCacheKey, historyCacheRevision]);
  const liveHistory = useQuery(
    api.functions.history.getSectionHistory,
    historyQueryArgs && !cachedHistory && !instantCachedHistory ? historyQueryArgs : "skip"
  ) as HistoryResult | undefined;
  const history = instantCachedHistory ?? liveHistory ?? cachedHistory;
  // Layout must use the same retained snapshot as the rendered table while a
  // different date window is loading, not treat an undefined query as zero days.
  const [students, setStudents] = useState<Student[]>(history?.students || []);
  const [days, setDays] = useState<HistoryDay[]>(history?.days || []);
  const [studentRecords, setStudentRecords] = useState<StudentRecordRow[]>(history?.records || []);
  const [totalDays, setTotalDays] = useState<number>(history?.totalDays ?? 0);
  const [totalStudents, setTotalStudents] = useState<number>(history?.totalStudents ?? 0);
  useEffect(() => {
    loadMoreRequest.current += 1;
    loadMoreBusy.current = false;
    setIsLoadingMoreStudents(false);
    setLoadMoreError(null);
  }, [historyCacheKey, historyCacheRevision, currentStudentSearch]);
  useEffect(() => () => { loadMoreRequest.current += 1; }, []);
  useEffect(() => {
    if (!liveHistory || !historyCacheKey) return;
    historyCacheRef.current.set(historyCacheKey, { value: liveHistory, cachedAt: Date.now() });
    if (historyCacheRef.current.size > 30) {
      const oldestKey = historyCacheRef.current.keys().next().value;
      if (oldestKey) historyCacheRef.current.delete(oldestKey);
    }
  }, [liveHistory, historyCacheKey]);
  const clearHistoryCache = useCallback(() => {
    historyCacheRef.current.clear();
    setHistoryCacheRevision((revision) => revision + 1);
  }, []);
  const updateManualStatus = useMutation(api.functions.attendance.updateManualStatus);
  const warmSectionAttendanceSummaries = useMutation(api.functions.history.warmSectionAttendanceSummaries);
  //
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstThRef = useRef<HTMLTableCellElement | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [isCompact, setIsCompact] = useState(false); // based on container width, not viewport
  useEffect(() => {
    const update = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const STUDENT_COL_BASE = isCompact ? 120 : 220; // narrower when compact
  const DAY_COL_CONTENT = isCompact ? 48 : 96; // tighter in compact to fit more columns
  const DAY_COL_PADDING = 12; // Adjusted: pl-1 (4px) + pr-2 (8px)
  // const PER_COL = DAY_COL_CONTENT + DAY_COL_PADDING; // total column footprint (unused)
  const [leftWidth, setLeftWidth] = useState<number>(STUDENT_COL_BASE);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [fillerWidth, setFillerWidth] = useState<number>(0);
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; anchorX: number; anchorY: number }>(
    { visible: false, text: '', anchorX: 0, anchorY: 0 }
  );
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const convex = useConvex();
  const [debug, setDebug] = useState<{ container: number; leftCol: number; perCol: number; computed: number; offset: number } | null>(null);
  // Section header state
  const [sectionLoaded, setSectionLoaded] = useState(false);
  const [sectionTitle, setSectionTitle] = useState<string>('Section');
  const [sectionGradient, setSectionGradient] = useState<string>('gradient-1');
  useEffect(() => {
    if (sectionAccess?.status === "ok" && section) {
      setSectionLoaded(true);
      setSectionTitle(section.title || 'Section');
      setSectionGradient(section.gradient || 'gradient-1');
    } else if (sectionAccess && sectionAccess.status !== "ok") {
      setSectionLoaded(false);
    }
  }, [sectionAccess, section]);

  function showTooltip(text: string, rect: DOMRect) {
    setTooltip({ visible: true, text, anchorX: rect.left + rect.width / 2, anchorY: rect.top });
  }
  function hideTooltip() {
    setTooltip(t => ({ ...t, visible: false }));
  }

  function TooltipOverlay({ visible, text, anchorX, anchorY }: { visible: boolean; text: string; anchorX: number; anchorY: number }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchorX, top: anchorY });
    useLayoutEffect(() => {
      if (!visible) return;
      const el = ref.current;
      if (!el) return;
      const vw = window.innerWidth;
      const margin = 8;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.min(vw - margin - w, Math.max(margin, anchorX - w / 2));
      let top = anchorY - margin - h;
      if (top < margin) top = anchorY + margin;
      setPos({ left, top });
    }, [visible, anchorX, anchorY]);
    if (!visible) return null;
    return createPortal(
      <div
        ref={ref}
        style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 9999, maxWidth: 'calc(100vw - 16px)' }}
        className="pointer-events-none px-3 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg"
      >
        {text}
      </div>,
      document.body
    );
  }

  function formatHeaderDateMDFromString(dateStr: string) {
    const [, m, d] = dateStr.split('-').map((s) => parseInt(s, 10));
    return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
  }

  function formatDateMDYFromString(dateStr: string) {
    const [y, m, d] = dateStr.split('-').map((s) => parseInt(s, 10));
    return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
  }

  // Removed measurement-driven left column width to avoid drift across resizes

  // Recompute how many day columns fit and update query limit
  const recomputeVisible = useCallback(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    const rectW = containerEl.getBoundingClientRect().width || containerEl.clientWidth || 0;
    if (!rectW || rectW < 1) {
      if (typeof window !== 'undefined') requestAnimationFrame(() => recomputeVisible());
      return;
    }
    // Decide compact mode from container width and compute with local values
    const compact = rectW < 640;
    setIsCompact(compact);
    const leftCol = compact ? 120 : 220;
    const availableForDays = Math.max(0, rectW - leftCol);
    const perCol = (compact ? 48 : 96) + DAY_COL_PADDING;
    const epsilon = 4;
    const fit = Math.max(1, Math.floor((availableForDays + epsilon) / perCol));
    const capped = Math.min(60, fit);
    setLimit((prev) => (prev !== capped ? capped : prev));
    setLayoutReady(true);
    setLeftWidth(leftCol);
    setContainerWidth(Math.round(rectW));
    setDebug({ container: Math.round(rectW), leftCol: Math.round(leftCol), perCol, computed: capped, offset });
  }, [DAY_COL_PADDING, offset]);

  // Recompute filler width to right-align day columns and allocate slack to left column first
  useEffect(() => {
    if (!containerWidth) return;
    const baseLeft = isCompact ? 120 : 220;
    const perCol = (isCompact ? 48 : 96) + DAY_COL_PADDING;
    const numCols = days.length;
    const slack = Math.max(0, containerWidth - baseLeft - perCol * numCols);
    const maxExtraForLeft = isCompact ? 56 : 120; // allow student column to grow first
    const useForLeft = Math.min(slack, maxExtraForLeft);
    const newLeft = baseLeft + useForLeft;
    const remaining = Math.max(0, slack - useForLeft);
    setLeftWidth(Math.round(newLeft));
    setFillerWidth(Math.round(remaining));
  }, [containerWidth, isCompact, DAY_COL_PADDING, days.length]);

  useEffect(() => {
    // Compute on mount and on dependencies that affect widths
    recomputeVisible();
    if (typeof window !== 'undefined') {
      const onResize = () => recomputeVisible();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
  }, [isMobile, initialized, recomputeVisible]);

  // Observe container size changes (not just window resizes)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      recomputeVisible();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [initialized, recomputeVisible]);

  // Clamp offset when limit shrinks so we don't overflow (skip while fetching)
  useEffect(() => {
    if (!history || requestedOffset === null) return;
    const maxOffset = Math.max(0, history.totalDays - Math.max(1, limit));
    if (offset > maxOffset) setOffset(maxOffset);
  }, [limit, offset, history, requestedOffset]);

  // Preserve roster and grid during refresh; only update when new data arrives
  useEffect(() => {
    if (history) {
      setStudents(history.students || []);
      setDays(history.days || []);
      setStudentRecords(history.records || []);
      setTotalDays(history.totalDays ?? 0);
      setLoadedOffset(history.offset ?? 0);
      setTotalStudents(history.totalStudents ?? history.students?.length ?? 0);
      setLoadedStudentSearch(history.studentSearch || '');
      if (!history.studentSearch) {
        setHasCompleteUnfilteredRoster((history.students?.length || 0) >= (history.totalStudents || 0));
      }
    }
  }, [history]);
  const expectedStudentIdsKey = debouncedRosterStudentIds?.join('|') ?? '';
  const loadedStudentIdsKey = students.map((student) => student.id).join('|');
  const isStudentSearchDebouncing =
    !hasCompleteUnfilteredRoster && !instantCachedHistory && currentStudentSearch !== debouncedStudentSearch;
  const isStudentSearchRefreshing =
    !hasCompleteUnfilteredRoster &&
    !instantCachedHistory &&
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
  const recordByStudentId = useMemo(() => {
    const byId = new Map<string, { records: Record[] }>();
    for (const row of studentRecords) {
      if (row?.studentId) byId.set(String(row.studentId), row);
    }
    return byId;
  }, [studentRecords]);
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
    if (
      !showAbsenceTotals ||
      !authReady ||
      !params.id ||
      sectionAccess?.status !== 'ok' ||
      displayedStudentIds.length === 0
    ) return {};
    const queries: RequestForQueries = {};
    for (const studentIds of batchAttendanceSummaryStudentIds(displayedStudentIds)) {
      const args: RequestForQueries[string]['args'] = {
        sectionId,
        studentIds,
        currentDayStart: absenceSummaryDayStart,
      };
      if (isDemoMode && demoUserEmail) args.demoUserEmail = demoUserEmail;
      queries[studentIds.join('|')] = {
        query: api.functions.history.getSectionAttendanceSummaries,
        args,
      };
    }
    return queries;
  }, [absenceSummaryDayStart, authReady, demoUserEmail, displayedStudentIds, isDemoMode, params.id, sectionAccess?.status, sectionId, showAbsenceTotals]);
  const attendanceSummaryResults = useQueries(attendanceSummaryQueries) as {
    [key: string]: AttendanceSummaryResult | undefined | Error;
  };
  const attendanceSummariesLoading = Object.values(attendanceSummaryResults).some(
    (result) => result === undefined
  );
  const absenceQueryError = Object.values(attendanceSummaryResults).find((result): result is Error => result instanceof Error);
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
    if (studentIds.length === 0) return;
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
        await warmSectionAttendanceSummaries({
          sectionId,
          studentIds: batch,
          ...demoArgs,
        });
      }
    } catch (warmError) {
      setAbsenceTotalsError(warmError instanceof Error ? warmError.message : 'Unable to load absence totals.');
      console.error('Unable to load absence totals:', warmError);
    } finally {
      for (const studentId of studentIdsToWarm) {
        warmingAbsenceStudentIdsRef.current.delete(String(studentId));
      }
      setWarmingAbsenceTotals(warmingAbsenceStudentIdsRef.current.size > 0);
    }
  }, [demoArgs, sectionId, warmSectionAttendanceSummaries]);

  useEffect(() => {
    if (
      !showAbsenceTotals ||
      attendanceSummariesLoading ||
      absenceTotalsError || absenceQueryError ||
      missingAbsenceTotalStudentIds.length === 0 ||
      isStudentSearchPending
    ) return;
    void warmVisibleAbsenceTotals(missingAbsenceTotalStudentIds);
  }, [absenceTotalsError, absenceQueryError, attendanceSummariesLoading, isStudentSearchPending, missingAbsenceTotalStudentIds, showAbsenceTotals, warmVisibleAbsenceTotals]);

  function updateStudentSearch(value: string) {
    setStudentSearchInput(value);
    setIsLoadingMoreStudents(false);
    if (!hasCompleteUnfilteredRoster) {
      setVisibleStudentLimit(STUDENT_PAGE_SIZE);
    }
  }

  async function showMoreStudents() {
    if (loadMoreBusy.current || !history || !historyQueryArgs || isStudentSearchPending) return;
    loadMoreBusy.current = true;
    const request = ++loadMoreRequest.current;
    setIsLoadingMoreStudents(true);
    setLoadMoreError(null);
    const nextLimit = visibleStudentLimit + STUDENT_PAGE_SIZE;
    const nextIds = debouncedStudentSearch && rosterIndex
      ? debouncedRosterSearchMatches.slice(0, nextLimit).map(student => student.id as Id<'users'>)
      : undefined;
    const loadedIds = new Set(students.map(student => student.id));
    try {
      const page = await convex.query(api.functions.history.getSectionHistory, {
        ...historyQueryArgs,
        // Keep the appended rows on the dates already displayed, even if a new
        // class day is created while this request is in flight.
        latest: false,
        offset: history.offset,
        studentOffset: students.length,
        studentLimit: STUDENT_PAGE_SIZE,
        studentIds: nextIds?.filter(id => !loadedIds.has(id)),
      }) as HistoryResult;
      if (request !== loadMoreRequest.current) return;
      const merged = {
        ...history,
        students: [...students, ...page.students.filter(student => !loadedIds.has(student.id))],
        records: [...studentRecords, ...page.records.filter(row => !loadedIds.has(row.studentId))],
        totalStudents: nextIds ? debouncedRosterSearchMatches.length : page.totalStudents,
        studentLimit: nextLimit,
      };
      const nextKey = JSON.stringify({ ...historyQueryArgs, studentLimit: nextLimit, studentIds: nextIds });
      historyCacheRef.current.set(nextKey, { value: merged, cachedAt: Date.now() });
      setHistoryCacheRevision(revision => revision + 1);
      setVisibleStudentLimit(nextLimit);
    } catch (error) {
      if (request === loadMoreRequest.current) setLoadMoreError(error instanceof Error ? error.message : 'Unable to load more students. Try again.');
    } finally {
      if (request === loadMoreRequest.current) {
        loadMoreBusy.current = false;
        setIsLoadingMoreStudents(false);
      }
    }
  }


  //

  // Set loading state based on Convex query
  const isFetching = !history;
  const isRefreshing = initialized && isFetching;
  const [hasRefreshDelayElapsed, setHasRefreshDelayElapsed] = useState(false);
  useEffect(() => {
    let id: number | undefined;
    if (isRefreshing) {
      id = window.setTimeout(() => setHasRefreshDelayElapsed(true), 500);
    } else {
      setHasRefreshDelayElapsed(false);
    }
    return () => { if (id) window.clearTimeout(id); };
  }, [isRefreshing]);

  const hasInitializedRef = useRef(false);
  useEffect(() => {
    if (hasInitializedRef.current) return;
    if (history && !initialized) {
      hasInitializedRef.current = true;
      setInitialized(true);
    }
  }, [initialized, history]);

  const startExport = useCallback(async () => {
    try {
      setExportError(null);
      setExportOpen(true);
      setExporting(true);
      if (!params.id) throw new Error('Missing section id');
      const data = await convex.query(api.functions.history.exportSectionHistory, { sectionId, ...demoArgs });
      const { days, rows } = data as { days: string[]; rows: Array<{ firstName: string; lastName: string; email: string; statuses: string[] }>; };
      const header = ['First Name', 'Last Name', 'Email', ...days];
      const lines = [header];
      for (const r of rows) {
        lines.push([r.firstName, r.lastName, r.email, ...r.statuses.map(s => s || 'BLANK')]);
      }
      const csv = lines.map(cols => cols.map((c) => {
        const v = String(c ?? '');
        // Escape quotes and wrap fields containing commas, quotes or newlines
        if (/[",\n]/.test(v)) {
          return '"' + v.replace(/"/g, '""') + '"';
        }
        return v;
      }).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const urlObj = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = urlObj;
      const date = new Date().toISOString().slice(0,10);
      a.download = `attendance_${params.id}_${date}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(urlObj);
      setExporting(false);
      setExportOpen(false);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Unknown error';
      setExportError(message);
      setExporting(false);
    }
  }, [params.id, convex, sectionId, demoArgs]);

  // (duplicate removed)

  async function updateStatus(classDayId: string, studentId: string, newStatus: Status) {
    try {
      await updateManualStatus({
        classDayId: classDayId as Id<'classDays'>,
        studentId: studentId as Id<'users'>,
        status: newStatus,
        ...demoArgs,
      });
      clearHistoryCache();
      // Convex reactivity will refresh the history query automatically
    } catch (error) {
      console.error('Failed to update status:', error);
    }
  }

  function renderStatusCell(record: Record, studentName: string, date: string) {
    const status = record.status;
    const isManual = record.isManual;
    const originalStatus = record.originalStatus;
    
    // Only show manual indicators if the status is actually different from original
    const showManualIndicators = isManual && status !== originalStatus;
    
    const isPastDay = new Date(date).getTime() < getEasternStartOfDay();

    const statusOptions: { value: Status; label: string; disabled?: boolean }[] = [
      { value: 'PRESENT', label: 'P' },
      { value: 'ABSENT', label: 'A' },
      { value: 'EXCUSED', label: 'E' },
      { value: 'NOT_JOINED', label: 'NE' },
      { value: 'BLANK', label: '–', disabled: originalStatus !== 'BLANK' || isPastDay }
    ];

    const statusDisplay = (() => {
      switch (status) {
        case 'PRESENT':
          return <Badge tone="green">P{showManualIndicators ? '*' : ''}</Badge>;
        case 'ABSENT':
          return <Badge tone="red">A{showManualIndicators ? '*' : ''}</Badge>;
        case 'EXCUSED':
          return <Badge tone="yellow">E{showManualIndicators ? '*' : ''}</Badge>;
        case 'NOT_JOINED':
          return <Badge tone="gray">NE{showManualIndicators ? '*' : ''}</Badge>;
        default:
          return <span className="text-slate-400">–{showManualIndicators ? '*' : ''}</span>;
      }
    })();

    // Generate tooltip text based on whether it's a manual change or original status
    let tooltipText = '';
    if (showManualIndicators && record.manualChange) {
      tooltipText = `Instructor manually changed the status to ${status} on ${formatDateMDY(new Date(record.manualChange.createdAt))}`;
    } else {
      // Standard attendance tooltip
      switch (status) {
        case 'PRESENT':
          tooltipText = `${studentName} was Present in class on ${formatDateMDYFromString(date)}.`;
          break;
        case 'ABSENT':
          tooltipText = `${studentName} was Absent on ${formatDateMDYFromString(date)}.`;
          break;
        case 'EXCUSED':
          tooltipText = `${studentName} was Excused on ${formatDateMDYFromString(date)}.`;
          break;
        case 'NOT_JOINED':
          tooltipText = `${studentName} was not enrolled in this section on ${formatDateMDYFromString(date)}.`;
          break;
        case 'BLANK':
          tooltipText = `No attendance recorded for ${studentName} on ${formatDateMDYFromString(date)}.`;
          break;
      }
    }

    let selectEl: HTMLSelectElement | null = null;
    return (
      <div
        className="relative group cursor-pointer select-none flex items-center justify-center"
        onMouseEnter={(e) => { if (tooltipText) showTooltip(tooltipText, (e.currentTarget as HTMLElement).getBoundingClientRect()); }}
        onMouseLeave={hideTooltip}
        onTouchStart={(e) => { if (tooltipText) showTooltip(tooltipText, (e.currentTarget as HTMLElement).getBoundingClientRect()); }}
        onTouchEnd={hideTooltip}
        onClick={() => { try { selectEl?.click(); } catch (error) { console.warn('Unable to open status options', error); } }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); try { selectEl?.click(); } catch (error) { console.warn('Unable to open status options', error); } } }}
        tabIndex={0}
        aria-label={tooltipText || undefined}
      >
        <select
          disabled={section?.archivedAt !== undefined}
          ref={(el) => { selectEl = el; }}
          value={status}
          onChange={(e) => updateStatus(record.classDayId, record.studentId, e.target.value as Status)}
          className="absolute inset-0 z-50 opacity-[0.01] bg-transparent border-none cursor-pointer pointer-events-auto w-full h-full p-0 focus:outline-none focus:ring-2 focus:ring-primary rounded"
          aria-label="Change attendance status"
          onMouseEnter={(e) => { if (tooltipText) showTooltip(tooltipText, (e.currentTarget as HTMLElement).getBoundingClientRect()); }}
          onMouseLeave={hideTooltip}
          onTouchStart={(e) => { if (tooltipText) showTooltip(tooltipText, (e.currentTarget as HTMLElement).getBoundingClientRect()); }}
          onTouchEnd={hideTooltip}
        >
          {statusOptions.map(option => (
            <option 
              key={option.value} 
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
        <div className="pointer-events-none flex items-center justify-center group-hover:brightness-95">
          {statusDisplay}
        </div>
      </div>
    );
  }

  // Render skeleton while initializing table (do not block on empty arrays)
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

  if (!initialized) {
    return (
      <div className="space-y-6">
      {!embedded ? <SectionHeader loaded={sectionLoaded} title={sectionTitle} gradient={sectionGradient} /> : null}
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
      <Card className="py-4 px-2 sm:px-4">
        <div ref={containerRef}><AttendanceHistorySkeleton controls /></div>
      </Card>
      </div>
      </div>
    );
  }

  // Render shell with loading overlay instead of blank screen
  return (
    <div className="space-y-6">
      {!embedded ? <SectionHeader loaded={sectionLoaded} title={sectionTitle} gradient={sectionGradient} /> : null}
      {section?.archivedAt !== undefined && <p className="mb-4 text-sm text-amber-900 dark:text-amber-300">Archived course. This report is read-only; restore the course to make changes.</p>}
      {showAbsenceTotals && (absenceTotalsError || absenceQueryError) && <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">Unable to load absence totals: {absenceTotalsError || absenceQueryError?.message}</p>}
      {loadMoreError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{loadMoreError}</p>}
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="pt-4 pb-4 px-2 sm:px-4">
      {process.env.NEXT_PUBLIC_DEBUG_HISTORY === 'true' && debug && (
        <div className={`mb-2 text-xs text-slate-500 dark:text-slate-400 ${isCompact ? 'pl-2' : 'pl-4'}`}>
          cw {debug.container}px · lw {debug.leftCol}px · pc {debug.perCol}px · vis {debug.computed} · off {debug.offset}
        </div>
      )}
      <div className="flex items-center justify-between mb-3">
        <div className={`text-sm text-slate-600 dark:text-slate-400 ${isCompact ? 'pl-2' : 'pl-4'}`}>
          {totalDays > 0
            ? (() => {
                const windowSize = Math.min(limit, days.length);
                const start = Math.min(totalDays, offset + 1);
                const end = Math.min(totalDays, offset + windowSize);
                return <>{start}–{end} of {totalDays} class days</>;
              })()
            : '0 of 0 class days'}
        </div>
        <div className="flex items-center gap-2 sm:gap-3 pr-2 sm:pr-4">
          <Button variant="ghost" onClick={() => startExport()} className="inline-flex items-center gap-2">
            <HiOutlineDocumentArrowDown className="h-5 w-5" />
            <span className="hidden sm:inline">Export CSV</span>
          </Button>
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Older page */}
            <Button variant="ghost" onClick={() => { const step = Math.max(1, limit); const next = Math.max(0, offset - step); setOffset(next); }} disabled={offset === 0}>
              ← <span className="hidden sm:inline">Previous</span>
            </Button>
            {/* Newer page */}
            <Button variant="ghost" onClick={() => { const step = Math.max(1, limit); const maxOffset = Math.max(0, totalDays - step); const next = Math.min(maxOffset, offset + step); setOffset(next); }} disabled={offset + Math.min(limit, days.length) >= totalDays}>
              <span className="hidden sm:inline">Next</span> →
            </Button>
          </div>
        </div>
      </div>
      <div className={`mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${isCompact ? 'pl-2 pr-2' : 'pl-4 pr-4'}`}>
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
                      setAbsenceTotalsError(null);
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
      {/* Blank-state */}
      {initialized && !isFetching && (totalDays === 0 || displayedStudents.length === 0) ? (
        <div className="py-12 grid place-items-center">
          <div className="text-center max-w-md">
            {!emptyStudentSearchIsPending ? (
              <div className="text-lg font-semibold mb-1">
                {totalDays === 0 ? 'No attendance history yet' : 'No students match that search'}
              </div>
            ) : null}
            <div className="text-slate-600">
              {totalDays === 0
                ? 'Start taking attendance to see it appear here.'
                : emptyStudentSearchIsPending
                  ? 'Searching...'
                  : 'Try a different name or email.'}
            </div>
          </div>
        </div>
      ) : (
      <div ref={containerRef} className="relative overflow-hidden w-full">
          <table className="border-separate border-spacing-0 table-fixed w-full">
            <colgroup>
              <col style={{ width: leftWidth, minWidth: leftWidth, maxWidth: leftWidth }} />
              <col style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }} />
              {days.map((day) => (
                <col key={`col-${day.id}`} style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th ref={firstThRef} className={`sticky left-0 z-0 bg-white dark:bg-neutral-900 ${isCompact ? 'pl-2' : 'pl-4'} pr-1 py-2 text-left`} style={{ width: leftWidth, minWidth: leftWidth, maxWidth: leftWidth }}>Student</th>
                <th className="p-0 bg-white dark:bg-neutral-900" style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }} aria-hidden />
                {days.map((day) => (
                  <th
                    key={day.id}
                    className="pl-1 pr-2 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 text-center whitespace-nowrap sr-day-col"
                    style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }}
                  >
                    {isCompact ? formatHeaderDateMDFromString(day.date) : formatDateMDYFromString(day.date)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {displayedStudents.map((student: Student) => {
                const studentRecordRow = recordByStudentId.get(String(student.id));
                const isAttendanceRowLoading = isStudentSearchPending && !studentRecordRow;
                const hasAbsenceTotal = absenceTotalsByStudent.has(String(student.id));
                const absenceTotal = absenceTotalsByStudent.get(String(student.id));

                return (
                  <tr key={student.id} className="odd:bg-slate-50 dark:odd:bg-neutral-900">
                    <td className={`sticky left-0 z-0 bg-white dark:bg-neutral-900 ${isCompact ? 'pl-2' : 'pl-4'} pr-1 py-1 text-sm`} style={{ width: leftWidth, minWidth: leftWidth, maxWidth: leftWidth }}>
                      <div className="font-medium truncate whitespace-nowrap overflow-hidden sr-student-name">{student.firstName} {student.lastName}</div>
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
                      className="p-0 bg-white dark:bg-neutral-900 odd:bg-slate-50 dark:odd:bg-neutral-800"
                      style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }}
                      aria-hidden
                    />
                    {days.map((day, j: number) => {
                      const record = studentRecordRow?.records[j];
                      return (
                        <td
                          key={`${student.id}-${day.id}`}
                          className="pl-1 pr-2 py-2 text-center"
                          style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }}
                        >
                          {record ? (
                            renderStatusCell(record, `${student.firstName} ${student.lastName}`, day.date)
                          ) : isAttendanceRowLoading ? (
                            <Skeleton className="mx-auto h-6 w-8 rounded" />
                          ) : (
                            <span className="text-slate-400">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        {canShowMoreStudents && (
          <div className="flex justify-center border-t border-slate-100 px-4 py-4 dark:border-neutral-800">
            <Button
              variant="ghost"
              onClick={showMoreStudents}
              disabled={isFetching || isLoadingMoreStudents}
              aria-busy={isLoadingMoreStudents}
              className="inline-flex items-center gap-2"
            >
              {isLoadingMoreStudents ? <HiOutlineArrowPath className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {isLoadingMoreStudents ? 'Loading Students...' : 'Show More Students'}
            </Button>
          </div>
        )}
        {isRefreshing && hasRefreshDelayElapsed && (
          <div className="absolute inset-0 pointer-events-none" />
        )}
      </div>
      )}
      <TooltipOverlay visible={tooltip.visible} text={tooltip.text} anchorX={tooltip.anchorX} anchorY={tooltip.anchorY} />
      {/* Export modal */}
      <Modal open={exportOpen} onClose={() => (exporting ? null : setExportOpen(false))}>
        <Card className="p-6 w-[90vw] max-w-md space-y-4 text-slate-900 dark:text-slate-100">
          <div className="text-lg font-semibold">Export Attendance</div>
          {exportError ? (
            <div className="text-sm text-red-600 dark:text-red-400">{exportError}</div>
          ) : (
            <div className="text-sm text-slate-600 dark:text-slate-300">Preparing CSV for all days. This may take a moment…</div>
          )}
          <div className="h-2 w-full bg-slate-200 dark:bg-slate-700 rounded overflow-hidden">
            <div className={`h-full bg-slate-600 dark:bg-slate-300 ${exporting ? 'animate-pulse' : ''}`} style={{ width: '60%' }} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setExportOpen(false)} disabled={exporting}>Close</Button>
          </div>
        </Card>
      </Modal>
    </Card>
    </div>
    </div>
  );
}
