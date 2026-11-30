"use client";
import { useEffect, useMemo, useState, useRef, useLayoutEffect, useCallback } from 'react';
import React from 'react';
import { createPortal } from 'react-dom';
// import { usePathname } from 'next/navigation';
import { Card, Badge, Skeleton, Button } from '@flamelink/ui';
import { convexApi, api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery } from 'convex/react';
import { Modal } from '@flamelink/ui';
import { useDemoUser } from '../_components/DemoUserContext';

type HistoryResponse = {
  sections: { id: string; title: string }[];
  days: { date: string }[]; // YYYY-MM-DD
  records: Array<{ sectionId: string; byDate: Record<string, { status: string; originalStatus: string; isManual: boolean; manualChange: { status: string; teacherName: string; createdAt: string | number } | null }> }>;
  totals?: Array<{ sectionId: string; total: number }>; // total ABSENT across all active days
  totalDays: number;
  offset: number;
  limit: number;
};

function formatDateMDY(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map((s) => parseInt(s, 10));
  return `${(m).toString().padStart(2, '0')}/${d.toString().padStart(2, '0')}/${y}`;
}

// Unused legacy helper retained for reference was removed to avoid confusion

// Avoid timezone issues when rendering a YYYY-MM-DD date string by not using Date parsing
function formatHeaderDateMDFromString(dateStr: string) {
  const [, m, d] = dateStr.split('-').map((s) => parseInt(s, 10));
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

function TooltipOverlay({ visible, text, anchorX, anchorY }: { visible: boolean; text: string; anchorX: number; anchorY: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: anchorX, top: anchorY });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!visible || !el) return;
    const margin = 8;
    const left = Math.min(window.innerWidth - margin - el.offsetWidth, Math.max(margin, anchorX - el.offsetWidth / 2));
    const above = anchorY - margin - el.offsetHeight;
    setPos({ left, top: above < margin ? anchorY + margin : above });
  }, [visible, text, anchorX, anchorY]);
  if (!visible) return null;
  return createPortal(
    <div ref={ref} role="tooltip"
      style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 9999, maxWidth: 'calc(100vw - 16px)' }}
      className="pointer-events-none px-3 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg">
      {text}
    </div>, document.body
  );
}

export default function MyAttendancePage() {
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const { demoUserEmail } = useDemoUser();
  // const pathname = usePathname();
  const [studentId, setStudentId] = useState<string | null>(null);
  const [studentName, setStudentName] = useState<string | null>(null);
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isClient, setIsClient] = useState(false);
  const [offset, setOffset] = useState<number>(0);
  // Server-side window equals the number of columns that fit
  const [limit, setLimit] = useState<number>(12);
  // Distinguish between first load and in-place refresh while navigating pages
  // const requestIdRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstThRef = useRef<HTMLTableCellElement | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [isCompact, setIsCompact] = useState(false); // based on container width
  // const [initialized, setInitialized] = useState(false);
  const [tooltip, setTooltip] = useState<{ visible: boolean; text: string; anchorX: number; anchorY: number }>({ visible: false, text: '', anchorX: 0, anchorY: 0 });
  const [debug, setDebug] = useState<{ container: number; leftCol: number; perCol: number; computed: number; offset: number } | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const tooltipTarget = useRef<HTMLElement | null>(null);
  const pointerFocus = useRef(false);

  useEffect(() => {
    if (!tooltip.visible) return;
    const dismiss = () => setTooltip(t => ({ ...t, visible: false }));
    const onPointerDown = (event: PointerEvent) => {
      if (!tooltipTarget.current?.contains(event.target as Node)) dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('scroll', dismiss, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('scroll', dismiss, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', dismiss);
    };
  }, [tooltip.visible]);

  function tooltipEvents(text: string) {
    const open = (element: HTMLElement) => {
      if (!text) return;
      tooltipTarget.current = element;
      showTooltip(text, element.getBoundingClientRect());
    };
    return {
      onPointerEnter: (event: React.PointerEvent<HTMLDivElement>) => { if (event.pointerType === 'mouse') open(event.currentTarget); },
      onPointerLeave: (event: React.PointerEvent<HTMLDivElement>) => { if (event.pointerType === 'mouse') hideTooltip(); },
      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.pointerType === 'mouse') pointerFocus.current = true;
        else open(event.currentTarget);
      },
      onPointerCancel: hideTooltip,
      onFocus: (event: React.FocusEvent<HTMLDivElement>) => {
        if (!pointerFocus.current && event.currentTarget.matches(':focus-visible')) open(event.currentTarget);
        pointerFocus.current = false;
      },
      onBlur: () => { pointerFocus.current = false; hideTooltip(); },
    };
  }

  function showTooltip(text: string, rect: DOMRect) {
    setTooltip({ visible: true, text, anchorX: rect.left + rect.width / 2, anchorY: rect.top });
  }
  function hideTooltip() {
    setTooltip(t => ({ ...t, visible: false }));
  }

  // Convex hooks
  const currentUserAuthed = useQuery(convexApi.auth.getCurrentUser, {});
  const currentDemoStudent = useQuery(
    api.functions.auth.getCurrentStudent,
    isDemoMode ? { demoUserEmail } : "skip"
  );
  const currentUser = (isDemoMode ? currentDemoStudent : currentUserAuthed) as typeof currentUserAuthed;
  const demoArgs = isDemoMode ? { demoUserEmail } : {};
  const currentUserRole = (currentUser as { role?: string } | null | undefined)?.role;
  const effectiveStudentId = currentUserRole === 'STUDENT'
    ? (currentUser?._id as Id<"users"> | undefined)
    : undefined;
  const history = useQuery(
    api.functions.history.getStudentHistory,
    effectiveStudentId ? { studentId: effectiveStudentId, offset, limit, ...demoArgs } : "skip"
  );
  const enrollments = useQuery(
    api.functions.enrollments.getByStudent,
    effectiveStudentId ? { studentId: effectiveStudentId, ...demoArgs } : "skip"
  );

  // Column width calculations
  const COURSE_COL_BASE = isCompact ? 120 : 200; // unchanged for non-compact; compact uses no left column
  const DAY_COL_CONTENT = isCompact ? 48 : 96; // compact uses MM/DD (tighter to fit more columns)
  const DAY_COL_PADDING = 12; // pl-1 (4px) + pr-2 (8px)
  // const PER_COL = DAY_COL_CONTENT + DAY_COL_PADDING; // total column footprint
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [fillerWidth, setFillerWidth] = useState<number>(0);
  const [courseColWidth, setCourseColWidth] = useState<number>(COURSE_COL_BASE);

  useEffect(() => {
    const update = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Recompute how many day columns fit using constant per-column width and set as server limit
  const recomputeVisible = useCallback(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    // Measure actual container width; avoid viewport fallbacks that over-estimate
    const rectW = containerEl.getBoundingClientRect().width || containerEl.clientWidth || 0;
    if (!rectW || rectW < 1) {
      if (typeof window !== 'undefined') requestAnimationFrame(() => recomputeVisible());
      return;
    }
    // Update compact mode from container width
    const compact = rectW < 640;
    setIsCompact(compact);
    // Compute fit: in compact, remove left column entirely; otherwise use base course width
    const leftCol = compact ? 0 : 200;
    const availableForDays = Math.max(0, rectW - leftCol);
    const perCol = (compact ? 48 : 96) + DAY_COL_PADDING;
    const epsilon = 4;
    const fit = Math.max(1, Math.floor((availableForDays + epsilon) / perCol));
    const capped = Math.min(60, fit);
    setLimit((prev) => (prev !== capped ? capped : prev));
    setContainerWidth(Math.round(rectW));
    setDebug({ container: Math.round(rectW), leftCol: Math.round(leftCol), perCol, computed: capped, offset });
  }, [DAY_COL_PADDING, offset]);

  // Recompute filler width to right-align day columns and grow course column with slack
  useEffect(() => {
    if (!containerWidth) return;
    if (isCompact) {
      // No left/filler columns in compact layout
      setCourseColWidth(0);
      setFillerWidth(0);
      return;
    }
    const baseLeftCol = COURSE_COL_BASE;
    const perCol = (isCompact ? 48 : 96) + DAY_COL_PADDING;
    const numCols = (data?.days?.length || 0);
    const slack = Math.max(0, containerWidth - baseLeftCol - perCol * numCols);
    // Allocate slack to course column first (reduce truncation), cap growth to avoid extreme widths
    const maxExtraForCourse = isCompact ? 56 : 120; // allows up to ~176px compact, 320px regular
    const useForCourse = Math.min(slack, maxExtraForCourse);
    const newCourseWidth = baseLeftCol + useForCourse;
    const remaining = Math.max(0, slack - useForCourse);
    setCourseColWidth(Math.round(newCourseWidth));
    setFillerWidth(Math.round(remaining));
  }, [containerWidth, COURSE_COL_BASE, isCompact, DAY_COL_PADDING, data?.days?.length]);

  useEffect(() => {
    // Recompute on mount, when viewport mode changes, and when data mounts (container size may change)
    recomputeVisible();
    if (typeof window !== 'undefined') {
      const onResize = () => recomputeVisible();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
  }, [isMobile, data, recomputeVisible]);

  // Observe container size changes (not just window resizes)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      recomputeVisible();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [recomputeVisible, data]);

  // After data renders the table, remeasure on next frame to pick up container width
  useLayoutEffect(() => {
    if (!data) return;
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => recomputeVisible());
    } else {
      recomputeVisible();
    }
  }, [data, isMobile, recomputeVisible]);

  // Clamp offset so we never show more days than exist when limit changes
  useEffect(() => {
    if (!data) return;
    const maxOffset = Math.max(0, data.totalDays - Math.max(1, limit));
    if (offset > maxOffset) setOffset(maxOffset);
  }, [data, limit, offset]);

  useEffect(() => {
    setIsClient(true);
  }, []);

  // Update data when Convex query returns
  useEffect(() => {
    if (history) {
      setData(history as HistoryResponse);
      setLoading(false);
      setError(null);
    }
  }, [history]);

  // Update student name when student data loads
  useEffect(() => {
    if (currentUser) {
      setStudentName(`${currentUser.firstName} ${currentUser.lastName}`);
      setStudentId((currentUser._id as unknown as string) || null);
    }
  }, [currentUser]);

  // Set loading state based on Convex query
  useEffect(() => {
    if (!studentId) {
      setLoading(false);
    } else if (!history) {
      setLoading(true);
    } else {
      setLoading(false);
    }
  }, [studentId, history]);

  // Loading phases
  const isInitialLoading = loading && !data;
  const isRefreshing = loading && !!data;
  // Delay showing per-cell skeletons during refresh to avoid flash on fast networks
  const [hasRefreshDelayElapsed, setHasRefreshDelayElapsed] = useState(false);
  useEffect(() => {
    let timeoutId: number | undefined;
    if (isRefreshing) {
      timeoutId = window.setTimeout(() => setHasRefreshDelayElapsed(true), 500);
    } else {
      setHasRefreshDelayElapsed(false);
    }
    return () => { if (timeoutId) window.clearTimeout(timeoutId); };
  }, [isRefreshing, setHasRefreshDelayElapsed]);

  const grid = useMemo(() => {
    if (!data) return null;
    const { sections, days, records } = data;
    // Extra client-side guard: ensure unique calendar dates in header
    const seen = new Set<string>();
    const uniqueDays = days.filter((d) => {
      if (seen.has(d.date)) return false;
      seen.add(d.date);
      return true;
    });
    const recBySection = new Map(records.map((r) => [r.sectionId, r.byDate]));
    const totalsBySection = new Map<string, number>();
    if (Array.isArray(data.totals)) {
      for (const t of data.totals) totalsBySection.set(t.sectionId, t.total);
    }
    // Fallback: if totals missing, compute from visible days only so we always show a number
    for (const s of sections) {
      if (!totalsBySection.has(s.id)) {
        const byDate = recBySection.get(s.id) || {};
        let count = 0;
        for (const d of uniqueDays) {
          const rec = byDate[d.date];
          const status = rec?.status || 'BLANK';
          if (status === 'ABSENT') count++;
        }
        totalsBySection.set(s.id, count);
      }
    }
    return { sections, days: uniqueDays, recBySection, totalsBySection } as const;
  }, [data]);

  // Fetch gradients for the sections on the page
  const sectionIds = useMemo(() => {
    if (!grid) return null as Id<'sections'>[] | null;
    return grid.sections.map((s) => s.id as unknown as Id<'sections'>);
  }, [grid]);
  const activeEnrollmentSectionIds = useMemo(() => {
    if (!enrollments || !Array.isArray(enrollments)) return null as Id<'sections'>[] | null;
    const seen = new Set<string>();
    const ids: Id<'sections'>[] = [];
    for (const e of enrollments as Array<{ sectionId: Id<'sections'>; removedAt?: number }>) {
      if (typeof e.removedAt === "number") continue;
      const key = String(e.sectionId);
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(e.sectionId);
    }
    return ids;
  }, [enrollments]);
  const sectionQueryArgs = useMemo(() => {
    if (!sectionIds || sectionIds.length === 0) return "skip" as const;
    if (isDemoMode) {
      return { ids: sectionIds, demoUserEmail };
    }
    return { ids: sectionIds };
  }, [sectionIds, isDemoMode, demoUserEmail]);
  const contactSectionQueryArgs = useMemo(() => {
    if (!activeEnrollmentSectionIds || activeEnrollmentSectionIds.length === 0) return "skip" as const;
    if (isDemoMode) {
      return { ids: activeEnrollmentSectionIds, demoUserEmail };
    }
    return { ids: activeEnrollmentSectionIds };
  }, [activeEnrollmentSectionIds, isDemoMode, demoUserEmail]);
  const sectionsData = useQuery(
    api.functions.sections.getByIds,
    sectionQueryArgs
  );
  const sectionDetails = useQuery(
    api.functions.sections.getDetailsByIds,
    sectionQueryArgs
  );
  const contactSectionDetails = useQuery(
    api.functions.sections.getDetailsByIds,
    contactSectionQueryArgs
  );
  const gradientBySectionId = useMemo(() => {
    const map = new Map<string, string>();
    if (sectionsData && Array.isArray(sectionsData)) {
      for (const s of sectionsData as Array<{ _id: string; gradient?: string }>) {
        map.set(s._id, s.gradient || 'gradient-1');
      }
    }
    return map;
  }, [sectionsData]);
  const detailsBySectionId = useMemo(() => {
    const map = new Map<string, { gradient: string; teacher: { firstName: string; lastName: string; email: string }; permittedAbsences: number | null }>();
    if (sectionDetails && Array.isArray(sectionDetails)) {
      for (const s of sectionDetails as Array<{ id: string; gradient?: string; teacher?: { firstName?: string; lastName?: string; email?: string }; permittedAbsences?: number | null }>) {
        map.set(s.id, {
          gradient: s.gradient || 'gradient-1',
          teacher: {
            firstName: s.teacher?.firstName || '',
            lastName: s.teacher?.lastName || '',
            email: s.teacher?.email || ''
          },
          permittedAbsences: s.permittedAbsences ?? null,
        });
      }
    }
    return map;
  }, [sectionDetails]);
  const contactRows = useMemo(() => {
    if (!contactSectionDetails || !Array.isArray(contactSectionDetails)) return [] as Array<{
      id: string;
      title: string;
      gradient: string;
      teacherName: string;
      teacherEmail: string;
    }>;
    return (contactSectionDetails as Array<{
      id: string;
      title: string;
      gradient?: string;
      teacher?: { firstName?: string; lastName?: string; email?: string };
    }>).map((s) => ({
      id: s.id,
      title: s.title,
      gradient: s.gradient || 'gradient-1',
      teacherName: `${s.teacher?.firstName || ''} ${s.teacher?.lastName || ''}`.trim(),
      teacherEmail: s.teacher?.email || '',
    }));
  }, [contactSectionDetails]);
  const emailSubject = useMemo(() => encodeURIComponent('Attendance Question'), []);

  // Always render the same skeleton on both server and client to avoid hydration mismatch
  if (!isClient || !studentId) return (
    <div className="space-y-4 px-0 sm:px-0 py-6 sm:py-8">
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="py-4 px-2 sm:px-4">
          <div className="space-y-2">
            <Skeleton className="h-5 w-32" />
            <div className="flex gap-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-16 rounded" />
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
  
  if (isInitialLoading) return (
    <div className="space-y-4 px-0 sm:px-0 py-6 sm:py-8">
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="py-4 px-2 sm:px-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between mb-1">
              <Skeleton className="h-4 w-40" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-20 rounded" />
                <Skeleton className="h-8 w-20 rounded" />
              </div>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2">
              {Array.from({ length: 4 }).map((_, row) => (
                <div key={row} className="flex items-center gap-2">
                  <Skeleton className="h-5 w-48" />
                  <div className="flex-1 flex gap-2 justify-end">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <Skeleton key={i} className="h-6 w-8 rounded" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
  
  if (error) return <div className="p-6 text-red-600">{error}</div>;
  if (!grid || !data) return <div className="p-6">No data.</div>;

  

  return (
    <div className="space-y-4 px-0 sm:px-0 py-6 sm:py-8">
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="py-4 px-2 sm:px-4">
        {process.env.NEXT_PUBLIC_DEBUG_HISTORY === 'true' && debug && (
          <div className={`mb-2 text-xs text-slate-500 ${isCompact ? 'pl-2' : 'pl-4'}`}>
            cw {debug.container}px · lw {debug.leftCol}px · pc {debug.perCol}px · vis {debug.computed} · off {debug.offset}
          </div>
        )}
        <div className="flex items-center justify-between mb-3">
          <div className={`text-sm text-slate-600 ${isCompact ? 'pl-2' : 'pl-4'}`}>
            {data.totalDays > 0
              ? (() => {
                  const windowSize = Math.min(limit, grid.days.length);
                  const end = Math.min(data.totalDays, Math.max(1, data.totalDays - offset));
                  const start = Math.min(data.totalDays, Math.max(1, end - windowSize + 1));
                  return <>{start}–{end} of {data.totalDays} class days</>;
                })()
              : '0 of 0 class days'}
          </div>
          <div className="flex items-center gap-2">
            {/* Older page (moves window to older dates) */}
            <Button 
              variant="ghost" 
              onClick={() => { 
                const step = Math.max(1, limit);
                const maxOffset = Math.max(0, data.totalDays - step);
                const next = Math.min(maxOffset, offset + step);
                setOffset(next);
              }} 
              disabled={offset + Math.min(limit, grid.days.length) >= data.totalDays}
            >
              ← <span className="hidden sm:inline">Previous</span>
            </Button>
            {/* Newer page (moves window to more recent dates) */}
            <Button 
              variant="ghost" 
              onClick={() => { 
                const step = Math.max(1, limit);
                const next = Math.max(0, offset - step); 
                setOffset(next); 
              }} 
              disabled={offset === 0}
            >
              <span className="hidden sm:inline">Next</span> →
            </Button>
          </div>
        </div>
        {/* Blank-state when no history exists, only after data has loaded */}
        {data.totalDays === 0 ? (
          <div className="py-12 grid place-items-center">
            <div className="text-center max-w-md">
              <div className="text-lg font-semibold mb-1">No attendance history yet</div>
              <div className="text-slate-600">Once you attend your first class, your history will appear here.</div>
            </div>
          </div>
        ) : (
        <div ref={containerRef} className="relative overflow-hidden w-full">
          <table className="border-separate border-spacing-0 table-fixed w-full text-slate-900 dark:text-neutral-100">
            <colgroup>
              {!isCompact && (
                <>
                  <col style={{ width: courseColWidth, minWidth: courseColWidth, maxWidth: courseColWidth }} />
                  <col style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }} />
                </>
              )}
              {grid.days.map((d) => (
                <col key={`col-${d.date}`} style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {!isCompact && (
                  <>
                    <th ref={firstThRef} className={`sticky left-0 z-0 bg-white dark:bg-neutral-950 ${isCompact ? 'pl-2' : 'pl-4'} pr-1 py-2 text-left`} style={{ width: courseColWidth, minWidth: courseColWidth, maxWidth: courseColWidth }}>Course</th>
                    <th className="p-0 bg-white dark:bg-neutral-950" style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }} aria-hidden />
                  </>
                )}
                {[...grid.days].reverse().map((d) => (
                  <th 
                    key={d.date} 
                    className="pl-1 pr-2 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 text-center whitespace-nowrap sr-day-col"
                    style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }}
                  >
                    <div className="h-5 flex items-center justify-center">{isRefreshing ? (
                      hasRefreshDelayElapsed ? (
                        <Skeleton className="h-4 w-14 sm:w-20 mx-auto" />
                      ) : (
                        <span className="inline-block h-4 w-14 sm:w-20" />
                      )
                    ) : (
                      isCompact ? formatHeaderDateMDFromString(d.date) : formatDateMDY(d.date)
                    )}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.sections.map((s, idx) => {
                const byDate = grid.recBySection.get(s.id)!;
                const gradientClass = gradientBySectionId.get(s.id) || 'gradient-1';
                if (isCompact) {
                  return (
                    <React.Fragment key={s.id}>
                      <tr key={`${s.id}-title`} className={idx % 2 === 0 ? 'bg-white dark:bg-neutral-950' : 'bg-slate-50 dark:bg-neutral-900'}>
                        <td colSpan={grid.days.length} className="px-2 py-1">
                          <div className={`rounded-md ${gradientClass} text-white px-3 py-1.5 w-full grid place-items-center`}>
                            <div className="font-medium truncate whitespace-nowrap overflow-hidden leading-tight text-center">{s.title}</div>
                          </div>
                          {(() => {
                            const permitted = detailsBySectionId.get(s.id)?.permittedAbsences ?? null;
                            const totalAbsences = grid.totalsBySection.get(s.id);
                            const over = permitted != null && typeof totalAbsences === 'number' && totalAbsences > permitted;
                            return (
                              <div className={`mt-1 text-xs ${over ? 'text-rose-700' : 'text-slate-700'} text-center font-medium`}>
                                {typeof totalAbsences !== 'number' ? (
                                  <span className="opacity-80">Absences: —</span>
                                ) : permitted != null ? (
                                  <span>
                                    Absences: <span className={over ? 'font-semibold underline' : 'font-semibold'}>{totalAbsences}</span> of {permitted} used
                                  </span>
                                ) : (
                                  <span>Absences: {totalAbsences}</span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                      <tr key={`${s.id}-data`} className={idx % 2 === 0 ? 'bg-white dark:bg-neutral-950' : 'bg-slate-50 dark:bg-neutral-900'}>
                        {[...grid.days].reverse().map((d) => {
                          const rec = byDate[d.date] || { status: 'BLANK', originalStatus: 'BLANK', isManual: false, manualChange: null };
                          const status = rec.status as 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';
                          const showManual = rec.isManual && rec.status !== rec.originalStatus;
                          const display = status === 'PRESENT' ? 'P' : status === 'ABSENT' ? 'A' : status === 'EXCUSED' ? 'E' : status === 'NOT_JOINED' ? 'NE' : '–';
                          const tooltipText = showManual && rec.manualChange
                            ? (() => {
                                const createdAt = rec.manualChange!.createdAt;
                                const dateKey = typeof createdAt === 'number'
                                  ? new Date(createdAt).toISOString().slice(0,10)
                                  : (createdAt || '').slice(0,10);
                                return `Instructor manually changed the status to ${status} on ${formatDateMDY(dateKey)}`;
                              })()
                            : (() => {
                                const name = studentName || 'Student';
                                if (status === 'PRESENT') return `${name} was Present in class on ${formatDateMDY(d.date)}.`;
                                if (status === 'ABSENT') return `${name} was Absent on ${formatDateMDY(d.date)}.`;
                                if (status === 'EXCUSED') return `${name} was Excused on ${formatDateMDY(d.date)}.`;
                                if (status === 'NOT_JOINED') return `${name} was not enrolled in this course on ${formatDateMDY(d.date)}.`;
                                return '';
                              })();
                          return (
                            <td key={d.date} aria-label={isRefreshing ? 'Loading attendance status' : tooltipText || `${formatDateMDY(d.date)}: no attendance status`} className="pl-1 pr-2 py-2 text-center" style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }}>
                              <div className="h-6 flex items-center justify-center">{isRefreshing ? (
                                hasRefreshDelayElapsed ? (
                                  <Skeleton className="h-6 w-8 mx-auto rounded" />
                                ) : (
                                  <span className="inline-block h-6 w-8" />
                                )
                              ) : (
                                <div 
                                  className="relative group inline-block rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                                  {...tooltipEvents(tooltipText)}
                                  tabIndex={tooltipText ? 0 : undefined}
                                  role={tooltipText ? 'note' : undefined}
                                  aria-label={tooltipText || undefined}
                                >
                                  {status === 'PRESENT' ? (
                                    <Badge tone="green">{display}{showManual ? '*' : ''}</Badge>
                                  ) : status === 'ABSENT' ? (
                                    <Badge tone="red">{display}{showManual ? '*' : ''}</Badge>
                                  ) : status === 'EXCUSED' ? (
                                    <Badge tone="yellow">{display}{showManual ? '*' : ''}</Badge>
                                  ) : status === 'NOT_JOINED' ? (
                                    <Badge tone="gray">{display}{showManual ? '*' : ''}</Badge>
                                  ) : (
                                    <span className="text-slate-400 dark:text-slate-500">{display}{showManual ? '*' : ''}</span>
                                  )}
                                </div>
                              )}</div>
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  );
                }
                // Non-compact: original single-row with left course column, include absence summary below title
                return (
                  <tr key={s.id} className="odd:bg-slate-50 dark:odd:bg-neutral-900">
                    <td className={`sticky left-0 z-0 bg-white dark:bg-neutral-950 ${isCompact ? 'pl-2' : 'pl-4'} pr-1 py-1 text-sm`} style={{ width: courseColWidth, minWidth: courseColWidth, maxWidth: courseColWidth }}>
                      <div className={`rounded-md ${gradientClass} text-white px-2 py-1`}>
                        <div className="font-medium truncate whitespace-nowrap overflow-hidden">{s.title}</div>
                      </div>
                      {(() => {
                        const permitted = detailsBySectionId.get(s.id)?.permittedAbsences ?? null;
                        const totalAbsences = grid.totalsBySection.get(s.id);
                        const over = permitted != null && typeof totalAbsences === 'number' && totalAbsences > permitted;
                        return (
                          <div className={`mt-1 text-xs ${over ? 'text-rose-700' : 'text-slate-600 dark:text-slate-300'}`}>
                            {typeof totalAbsences !== 'number' ? (
                              <span className="text-slate-400">Absences: —</span>
                            ) : permitted != null ? (
                              <span>
                                Absences: <span className={over ? 'font-semibold underline' : 'font-medium'}>{totalAbsences}</span> of {permitted} used
                              </span>
                            ) : (
                              <span>Absences: <span className="font-medium text-slate-700 dark:text-slate-200">{totalAbsences}</span></span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="p-0 bg-white dark:bg-neutral-950" style={{ width: fillerWidth, minWidth: fillerWidth, maxWidth: fillerWidth }} aria-hidden />
                    {[...grid.days].reverse().map((d) => {
                      const rec = byDate[d.date] || { status: 'BLANK', originalStatus: 'BLANK', isManual: false, manualChange: null };
                      const status = rec.status as 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';
                      const showManual = rec.isManual && rec.status !== rec.originalStatus;
                      const display =
                        status === 'PRESENT' ? 'P' : status === 'ABSENT' ? 'A' : status === 'EXCUSED' ? 'E' : status === 'NOT_JOINED' ? 'NE' : '–';
                      const tooltipText = showManual && rec.manualChange
                        ? (() => {
                            const createdAt = rec.manualChange!.createdAt;
                            const dateKey = typeof createdAt === 'number' 
                              ? new Date(createdAt).toISOString().slice(0,10)
                              : (createdAt || '').slice(0,10);
                            return `Instructor manually changed the status to ${status} on ${formatDateMDY(dateKey)}`;
                          })()
                        : (() => {
                            const name = studentName || 'Student';
                            if (status === 'PRESENT') return `${name} was Present in class on ${formatDateMDY(d.date)}.`;
                            if (status === 'ABSENT') return `${name} was Absent on ${formatDateMDY(d.date)}.`;
                            if (status === 'EXCUSED') return `${name} was Excused on ${formatDateMDY(d.date)}.`;
                            if (status === 'NOT_JOINED') return `${name} was not enrolled in this course on ${formatDateMDY(d.date)}.`;
                            return '';
                          })();
                      return (
                        <td 
                          key={d.date} 
                          aria-label={isRefreshing ? 'Loading attendance status' : tooltipText || `${formatDateMDY(d.date)}: no attendance status`}
                          className="pl-1 pr-2 py-2 text-center"
                          style={{ width: DAY_COL_CONTENT, minWidth: DAY_COL_CONTENT, maxWidth: DAY_COL_CONTENT }}
                        >
                          <div className="h-6 flex items-center justify-center">{isRefreshing ? (
                            hasRefreshDelayElapsed ? (
                              <Skeleton className="h-6 w-8 mx-auto rounded" />
                            ) : (
                              <span className="inline-block h-6 w-8" />
                            )
                          ) : (
                            <div 
                              className="relative group inline-block rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                              {...tooltipEvents(tooltipText)}
                              tabIndex={tooltipText ? 0 : undefined}
                              role={tooltipText ? 'note' : undefined}
                              aria-label={tooltipText || undefined}
                            >
                              {status === 'PRESENT' ? (
                                <Badge tone="green">{display}{showManual ? '*' : ''}</Badge>
                              ) : status === 'ABSENT' ? (
                                <Badge tone="red">{display}{showManual ? '*' : ''}</Badge>
                              ) : status === 'EXCUSED' ? (
                                <Badge tone="yellow">{display}{showManual ? '*' : ''}</Badge>
                              ) : status === 'NOT_JOINED' ? (
                                <Badge tone="gray">{display}{showManual ? '*' : ''}</Badge>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">{display}{showManual ? '*' : ''}</span>
                              )}
                            </div>
                          )}</div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {isRefreshing && hasRefreshDelayElapsed && (
            <div className="absolute inset-0 pointer-events-none">
              {/* subtle shimmer already provided by Skeletons; keep area interactive for navigation */}
            </div>
          )}
        </div>
        )}
        <TooltipOverlay visible={tooltip.visible} text={tooltip.text} anchorX={tooltip.anchorX} anchorY={tooltip.anchorY} />
      </Card>
      </div>
      {/* Contact Instructor Section */}
      <div className="-mx-4 sm:mx-0 px-[5px] sm:px-0">
        <Card className="py-4 px-4 sm:px-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="text-base font-medium">Have a question about your attendance?</div>
              <div className="text-sm text-slate-600 dark:text-slate-300">Email your professor to ask about a specific day or status.</div>
            </div>
            <div className="w-full sm:w-auto">
              <Button className="w-full sm:w-auto" onClick={() => setEmailModalOpen(true)}>Email your professor…</Button>
            </div>
          </div>
        </Card>
      </div>

      <Modal open={emailModalOpen} onClose={() => setEmailModalOpen(false)} ariaLabel="Contact your instructors">
        <Card className="p-4 sm:p-6 w-[94vw] sm:w-[92vw] max-w-2xl text-slate-900 dark:text-slate-100">
          <div className="flex items-start justify-between gap-3 mb-2 sm:mb-3">
            <div>
              <div className="text-lg font-semibold">Contact your instructors</div>
              <div className="mt-1 text-xs sm:text-sm font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded px-2 py-1 inline-block">Be sure to use your school email.</div>
            </div>
            <Button variant="ghost" onClick={() => setEmailModalOpen(false)}>Close</Button>
          </div>
          {/* Stacked list (all viewports) */}
          <div className="space-y-3 mt-2">
            {contactRows.map((s) => {
              const gradientClass = s.gradient || gradientBySectionId.get(s.id) || 'gradient-1';
              const teacherName = s.teacherName;
              const email = s.teacherEmail;
              return (
                <div key={`mob-${s.id}`} className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 bg-white/70 dark:bg-slate-900/60">
                  <div className="mb-2">
                    <div className={`rounded-md ${gradientClass} text-white px-3 py-1.5 w-full grid place-items-center`}>
                      <div className="font-medium truncate whitespace-nowrap overflow-hidden leading-tight text-center">{s.title}</div>
                    </div>
                  </div>
                  <div className="text-sm text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-slate-600 dark:text-slate-400">Instructor</div>
                      <div className="truncate">{teacherName || '—'}</div>
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <div className="text-slate-600 dark:text-slate-400">Email</div>
                      <div className="truncate text-right">
                        {email ? (
                          <a className="text-indigo-600 dark:text-indigo-400 hover:underline break-all" href={`mailto:${email}?subject=${emailSubject}`}>{email}</a>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">—</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {contactRows.length === 0 && (
              <div className="text-sm text-slate-600 dark:text-slate-300">
                {enrollments ? "No active course enrollments found." : "Loading your courses..."}
              </div>
            )}
          </div>
        </Card>
      </Modal>
    </div>
  );
}
