"use client";
import { useRouter } from 'next/navigation';
import { useAuth } from '@workos-inc/authkit-nextjs/components';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, TextInput, Modal, Skeleton, FlameLinkErrorScreen, FocusHelpTooltip, hasSavedScrollPosition, saveScrollPosition, useRestoreScrollPosition } from '@flamelink/ui';
import { HiOutlineCog6Tooth, HiOutlineUserGroup, HiOutlineDocumentChartBar, HiOutlinePlus, HiOutlineSparkles, HiOutlineArchiveBox, HiOutlineChevronDown } from 'react-icons/hi2';
import { api } from '@flamelink/convex-client';
import { useQuery, useMutation, useConvexAuth } from 'convex/react';
import type { Id } from '@flamelink/convex-client';
import type { Doc } from '../../../../convex/_generated/dataModel';
import WordCloudStartModal from './_components/WordCloudStartModal';
import PollStartModal from './_components/PollStartModal';
import BiblePassageStartModal from './_components/BiblePassageStartModal';
import { useDemoUser } from '../_components/DemoUserContext';

type SectionDoc = Doc<'sections'>;

let dashboardReturnCache: { teacherId: string; sections: SectionDoc[] } | null = null;

// (dynamic modals are rendered inline at bottom via IIFE)

function hasId(record: unknown): record is { _id: string } {
  if (typeof record !== 'object' || record === null) return false;
  const obj = record as Record<string, unknown>;
  return typeof obj._id === 'string';
}

// extractId no longer used after moving to dynamic modals
type CurrentUser = { _id: string } | null | undefined;

export default function DashboardPage() {
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  return isDemoMode ? <DashboardPageDemo /> : <DashboardPageWorkOS />;
}

function DashboardPageDemo() {
  const { demoUserEmail } = useDemoUser();
  // Demo mode has no Clerk; allow queries immediately and skip upsert.
  return <DashboardPageCore canUpsert={false} demoUserEmail={demoUserEmail} />;
}

function DashboardPageWorkOS() {
  const { user, loading } = useAuth();
  const { isAuthenticated } = useConvexAuth();
  const canUpsert = !loading && !!user && isAuthenticated;
  // Pass user info for upsert (WorkOS JWT doesn't include email, but user object does)
  const userInfo = user ? {
    email: user.email ?? undefined,
    firstName: user.firstName ?? undefined,
    lastName: user.lastName ?? undefined,
  } : undefined;
  return <DashboardPageCore key={user?.id ?? 'signed-out'} canUpsert={canUpsert} userInfo={userInfo} />;
}

function DashboardPageCore({ canUpsert, userInfo, demoUserEmail }: { canUpsert: boolean; userInfo?: { email?: string; firstName?: string; lastName?: string }; demoUserEmail?: string }) {
  const router = useRouter();
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const [mounted, setMounted] = useState(false);
  const [initializationError, setInitializationError] = useState<Error | null>(null);
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const [returningFromAttendance, setReturningFromAttendance] = useState(false);
  const [customizeModal, setCustomizeModal] = useState<{ open: boolean; section: SectionDoc | null }>({ open: false, section: null });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createAbsences, setCreateAbsences] = useState<{ mode: 'not_set' | 'policy' | 'custom'; timesPerWeek: 1 | 2 | 3; duration: 'semester' | '8week'; custom?: string }>({ mode: 'not_set', timesPerWeek: 3, duration: 'semester', custom: '' });
  const [createError, setCreateError] = useState<string | null>(null);
  const [createAbsencesEnabled, setCreateAbsencesEnabled] = useState<boolean>(false);
  const [openMenuFor, setOpenMenuFor] = useState<Id<'sections'> | null>(null);
  const [wcOpen, setWcOpen] = useState(false);
  const [wcSectionId, setWcSectionId] = useState<Id<'sections'> | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollSectionId, setPollSectionId] = useState<Id<'sections'> | null>(null);
  const [bibleOpen, setBibleOpen] = useState(false);
  const [bibleSectionId, setBibleSectionId] = useState<Id<'sections'> | null>(null);

  // Convex mutations
  const createSection = useMutation(api.functions.sections.create);
  const updateSection = useMutation(api.functions.sections.update);
  const archiveSection = useMutation(api.functions.sections.setArchived);

  // Current user (demo returns demo teacher without auth)
  const currentUser: CurrentUser = useQuery(api.functions.auth.getCurrentUser, isDemoMode || canUpsert ? { demoUserEmail } : 'skip');
  const identityPolicy = useQuery(api.functions.identityPolicy.get, {});
  const canCreateManualSection = identityPolicy?.manualManagement === true;
  // Only set teacherId if user exists AND has TEACHER role (prevents getByTeacher query from erroring for students)
  const currentUserRole = (currentUser as unknown as { role?: string })?.role;
  const teacherId: Id<'users'> | null = hasId(currentUser) && currentUserRole === 'TEACHER' ? (currentUser._id as Id<'users'>) : null;
  const upsertUser = useMutation(api.functions.auth.upsertCurrentUser);
  const demoArgs = useMemo(() => (
    isDemoMode && demoUserEmail ? { demoUserEmail } : {}
  ), [isDemoMode, demoUserEmail]);

  // Data queries
  const sectionsResult = useQuery(
    api.functions.sections.getByTeacher,
    teacherId ? { teacherId, ...demoArgs } : "skip"
  ) as SectionDoc[] | undefined;
  const cachedReturn = returningFromAttendance
    && dashboardReturnCache
    && (!teacherId || dashboardReturnCache.teacherId === teacherId)
    ? dashboardReturnCache
    : null;
  const renderTeacherId = teacherId ?? (cachedReturn?.teacherId as Id<'users'> | undefined) ?? null;
  const visibleSectionsResult = sectionsResult ?? cachedReturn?.sections;
  const isSectionsLoading = !!renderTeacherId && visibleSectionsResult === undefined;
  const isDashboardLoading = !renderTeacherId || isSectionsLoading;
  useEffect(() => {
    if (!isDashboardLoading) {
      setLoadingTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => setLoadingTimedOut(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [isDashboardLoading]);
  const sections = useMemo(() => (visibleSectionsResult ?? []) as SectionDoc[], [visibleSectionsResult]);
  useRestoreScrollPosition('teacher-dashboard', mounted && Boolean(renderTeacherId) && !isSectionsLoading);
  const backfillJoinCodes = useMutation(api.functions.sections.backfillJoinCodesForTeacher);
  // const devMode = (process.env.NEXT_PUBLIC_DEV_MODE ?? 'false') === 'true';

  const gradients = [
    // First row
    { id: 'gradient-3', name: 'Blue Cyan', class: 'gradient-3' },
    { id: 'gradient-4', name: 'Green Teal', class: 'gradient-4' },
    { id: 'gradient-1', name: 'Purple Blue', class: 'gradient-1' },
    { id: 'gradient-9', name: 'Sunset', class: 'gradient-9' },
    { id: 'gradient-6', name: 'Teal Pink', class: 'gradient-6' },
    { id: 'gradient-2', name: 'Pink Red', class: 'gradient-2' },
    { id: 'gradient-7', name: 'Peach', class: 'gradient-7' },
    { id: 'gradient-8', name: 'Sky Blue', class: 'gradient-8' },
  ];

  function pickAutoGradient(): string {
    const available = gradients.map((g) => g.id);
    const used = new Set((sections || []).map((s) => s.gradient || ''));
    const unused = available.filter((id) => !used.has(id));
    if (unused.length > 0) return unused[0];
    const randomIndex = Math.floor(Math.random() * available.length);
    return available[randomIndex] || 'gradient-3';
  }

  useEffect(() => {
    setReturningFromAttendance(hasSavedScrollPosition('teacher-dashboard'));
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!teacherId || !sectionsResult) return;
    dashboardReturnCache = { teacherId, sections: sectionsResult };
  }, [sectionsResult, teacherId]);

  useEffect(() => {
    if (!sections || sections.length === 0) return;
    const missing = sections.some(s => !(typeof (s as { joinCode?: unknown }).joinCode === 'string' && ((s as { joinCode?: string }).joinCode || '').length > 0));
    if (missing) {
      backfillJoinCodes({ ...demoArgs }).catch((error) => {
        console.warn('Unable to backfill missing course join codes', error);
      });
    }
  }, [sections, backfillJoinCodes, demoArgs]);

  // Fallback: if signed in but no Convex user yet, upsert as TEACHER
  useEffect(() => {
    if (!canUpsert) return;
    if (currentUser === undefined) return;
    if (!currentUser) {
      upsertUser({ 
        role: 'TEACHER',
        email: userInfo?.email,
        firstName: userInfo?.firstName,
        lastName: userInfo?.lastName,
      }).then((id) => {
        if (!id) throw new Error('Your account could not be initialized: the database did not accept the signed-in session.');
      }).catch((error: unknown) => {
        setInitializationError(error instanceof Error ? error : new Error(String(error)));
      });
    }
  }, [canUpsert, currentUser, upsertUser, userInfo?.email, userInfo?.firstName, userInfo?.lastName]);

  // Word cloud start handled by dynamic modal

  // close any open Interact menu when clicking outside
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Ignore clicks on the Activities trigger itself to avoid race with toggle logic
      if (target.closest('[data-activities-trigger="true"]')) return;
      const menu = document.querySelector('[data-interact-menu="open"]');
      if (!menu) return;
      if (!menu.contains(target)) setOpenMenuFor(null);
    }
    function onEsc(e: KeyboardEvent) { if (e.key === 'Escape') setOpenMenuFor(null); }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  async function saveCustomization(
    title: string,
    gradient: string,
    permittedAbsences?: number | null,
    permittedAbsencesMode?: 'policy' | 'custom',
    policyTimesPerWeek?: 1 | 2 | 3,
    policyDuration?: 'semester' | '8week'
  ) {
    if (!customizeModal.section || !title.trim()) return;
    const sid = customizeModal.section._id as Id<'sections'>;
    type UpdateArgs = Parameters<typeof updateSection>[0] & {
      permittedAbsencesMode?: 'policy' | 'custom';
      policyTimesPerWeek?: 1 | 2 | 3;
      policyDuration?: 'semester' | '8week';
    };
    await (updateSection as unknown as (args: UpdateArgs) => Promise<unknown>)({
      id: sid,
      title: title.trim(),
      gradient,
      permittedAbsences: permittedAbsences == null ? undefined : permittedAbsences,
      clearPermittedAbsences: permittedAbsences == null,
      permittedAbsencesMode: permittedAbsences == null ? undefined : permittedAbsencesMode,
      policyTimesPerWeek: permittedAbsences == null ? undefined : policyTimesPerWeek,
      policyDuration: permittedAbsences == null ? undefined : policyDuration,
      ...demoArgs,
    });
    handleCloseCustomize();
  }

  function handleCloseCustomize() {
    // First close (triggers modal exit animation), then clear after transition
    setCustomizeModal((prev: { open: boolean; section: SectionDoc | null }) => ({ ...prev, open: false }));
    window.setTimeout(() => {
    setCustomizeModal({ open: false, section: null });
    }, 180);
  }

  if (!mounted) return null;

  if (isDashboardLoading && (initializationError || loadingTimedOut)) {
    return (
      <FlameLinkErrorScreen
        product="Instructor"
        title="Your dashboard is taking longer than expected"
        message="We couldn't finish loading your account or courses. Check your connection and try reloading."
        fullPage={false}
        details={initializationError?.stack ?? (
          !isDemoMode && !canUpsert
            ? 'Timed out waiting for the signed-in database connection.'
            : currentUser === undefined
              ? 'Timed out loading the current user.'
              : !teacherId
                ? 'Timed out initializing the instructor account.'
                : 'Timed out loading courses.'
        )}
        actions={<Button onClick={() => window.location.reload()}>Reload</Button>}
      />
    );
  }

  // Role mismatch: user exists but is not a TEACHER
  if (currentUser && currentUserRole !== 'TEACHER') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
        <Card className="p-8 max-w-md text-center space-y-4">
          <div className="text-red-500 text-5xl mb-2">⚠️</div>
          <div className="text-xl font-semibold text-slate-800 dark:text-slate-100">Wrong Account Type</div>
          <div className="text-slate-600 dark:text-slate-400">
            You&apos;re signed in as <span className="font-medium">{(currentUser as unknown as { email?: string })?.email}</span>, which is registered as a <span className="font-semibold capitalize">{currentUserRole?.toLowerCase() || 'unknown'}</span> account.
          </div>
          <div className="text-slate-500 dark:text-slate-400 text-sm">
            This is the instructor portal. Please sign in with a teacher account, or use the student portal if you&apos;re a student.
          </div>
          <Button
            className="w-full mt-4"
            onClick={() => { window.location.href = '/logout'; }}
          >
            Sign Out
          </Button>
        </Card>
      </div>
    );
  }

  if (!renderTeacherId || isSectionsLoading) {
    return (
      <div className="relative">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="p-3 sm:p-4 flex flex-col overflow-visible">
              <Skeleton className="aspect-[3/2] rounded-lg mb-3 sm:mb-4" />
              <Skeleton className="h-5 w-2/3 mb-2" />
              <div className="mt-auto space-y-2">
                <div className="flex gap-2">
                  <Skeleton className="h-9 flex-1" />
                  <Skeleton className="h-9 flex-1" />
                </div>
                <div className="flex gap-2">
                  <Skeleton className="h-9 flex-1" />
                  <Skeleton className="h-9 flex-1" />
                </div>
              </div>
            </Card>
          ))}
        </div>
        <div className="h-40" aria-hidden="true" />
      </div>
    );
  }

  const hasSections = sections.length > 0;

  return (
    <div className="relative">
      {!hasSections ? (
        <Card className="p-8 text-center">
          <div className="text-lg font-medium">No sections yet</div>
          <div className="text-slate-500 dark:text-slate-300">{canCreateManualSection ? 'Create your first section to begin.' : 'Your Canvas courses will appear here after you open the integration in Canvas.'}</div>
          {canCreateManualSection && <Button variant="primary" className="mt-4 inline-flex items-center gap-2" onClick={() => setCreateModalOpen(true)}><HiOutlinePlus className="h-5 w-5" /> Create New Section</Button>}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 overflow-visible">
          {sections.map((s: SectionDoc) => {
            const gradientClass = s.gradient;
            
            return (
                <Card key={s._id} className="p-3 sm:p-4 flex flex-col overflow-visible group bg-white/90 dark:bg-neutral-900/90">
                  <div className={`aspect-[3/2] rounded-lg ${gradientClass} mb-3 sm:mb-4 grid place-items-center text-white relative overflow-hidden`} data-dashboard-card="true">
                  <div className="absolute inset-0 bg-black/10"></div>
                  <div className="relative z-10 text-center">
                    <div className="font-bold text-lg leading-tight px-2">
                      {s.title}
                    </div>
                  </div>
                  <div className="absolute top-2 left-2 w-3 h-3 bg-white/20 rounded-full"></div>
                  <div className="absolute bottom-2 right-2 w-2 h-2 bg-white/30 rounded-full"></div>
                  
                  {/* Pencil icon that appears on hover */}
                  <button
                    onClick={() => setCustomizeModal({ open: true, section: s })}
                    aria-label={`Edit ${s.title}`}
                    className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity bg-white/20 hover:bg-white/30 rounded-full p-1 text-white text-sm"
                      title="Edit Section"
                    >
                      <HiOutlineCog6Tooth className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="font-medium mb-2 text-slate-900 dark:text-slate-100 truncate">{s.title}</div>
                  <div className="mt-auto space-y-2">
                    <div className="flex gap-2">
                      <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={() => router.push(`/modify/${s._id}`)} aria-label={`Roster for ${s.title}`}>
                        <HiOutlineUserGroup className="h-5 w-5" /> Roster
                      </Button>
                      <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={() => router.push(`/history/${s._id}`)} aria-label={`View report for ${s.title}`}>
                        <HiOutlineDocumentChartBar className="h-5 w-5" /> View Report
                      </Button>
                    </div>
                    <div
                      className="flex gap-2 items-stretch flex-wrap relative"
                      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpenMenuFor(null); }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape' && openMenuFor === s._id) {
                          event.stopPropagation();
                          setOpenMenuFor(null);
                          event.currentTarget.querySelector<HTMLElement>('[data-activities-trigger]')?.focus();
                        }
                      }}
                    >
                      <Button
                        id={`activities-${s._id}`}
                        variant="ghost"
                        className="flex-1 inline-flex items-center justify-center gap-2"
                        onMouseDown={(e) => { e.stopPropagation(); }}
                        onClick={() => setOpenMenuFor(openMenuFor===s._id ? null : s._id)}
                        aria-label={`Activities for ${s.title}`}
                        aria-expanded={openMenuFor===s._id}
                        data-activities-trigger="true"
                      >
                        <HiOutlineSparkles className="h-5 w-5" /> Activities
                        <HiOutlineChevronDown className={`h-4 w-4 transition-transform ${openMenuFor===s._id ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </Button>
                      {openMenuFor === s._id && (
                        <div data-interact-menu={openMenuFor===s._id? 'open':'closed'} className="absolute z-50 top-full left-0 mt-1 w-48 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg">
                          <button className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setWcSectionId(s._id); setWcOpen(true); setOpenMenuFor(null); }}>Start Word Cloud</button>
                          <button className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => { setPollSectionId(s._id as Id<'sections'>); setPollOpen(true); setOpenMenuFor(null); }}>Start Poll</button>
                          {(process.env.NEXT_PUBLIC_ENABLE_BIBLE_ACTIVITY ?? 'false') === 'true' && (
                            <button
                              className="w-full text-left px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                              onClick={() => {
                                setBibleSectionId(s._id as Id<'sections'>);
                                setBibleOpen(true);
                                setOpenMenuFor(null);
                              }}
                            >
                              Bible Passage
                            </button>
                          )}
                        </div>
                      )}
                      {/* Attendance button with responsive label */}
                      <Button
                        className="flex-1 truncate"
                        aria-label={`Take attendance for ${s.title}`}
                        onClick={() => {
                          saveScrollPosition('teacher-dashboard');
                          router.push(`/attendance/${s._id}?gradient=${encodeURIComponent(s.gradient || 'gradient-1')}`);
                        }}
                      >
                        <span className="hidden sm:inline">Take Attendance</span>
                        <span className="sm:hidden">Attendance</span>
                      </Button>
                    </div>
                </div>
              </Card>
            );
          })}
        </div>
          {/* Spacer so the floating button doesn't overlap the last row on mobile */}
          <div className="h-40" aria-hidden="true" />
          {/* dev-only controls removed */}
        </>
      )}
      
      {canCreateManualSection && <Button variant="primary" className="fixed right-6 rounded-full px-5 py-3 shadow-soft z-50 inline-flex items-center gap-2" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.5rem)' }} onClick={() => setCreateModalOpen(true)}><HiOutlinePlus className="h-5 w-5" /> Create New Section</Button>}

      {/* Edit Section Modal */}
      <Modal open={!!customizeModal.open && !!customizeModal.section} onClose={handleCloseCustomize} ariaLabel="Edit section">
        {customizeModal.section && (
          <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 max-w-xl w-[92vw] mx-4">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-semibold">Edit Section</h2>
              <button onClick={handleCloseCustomize} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">✕</button>
            </div>
            <CustomizeModal 
              section={customizeModal.section}
              gradients={gradients}
              onSave={saveCustomization}
              onCancel={handleCloseCustomize}
              onArchive={async (id: string) => {
                await archiveSection({ id: id as Id<'sections'>, archived: true, ...demoArgs });
                handleCloseCustomize();
              }}
            />
          </div>
        )}
      </Modal>

      {/* Create New Section Modal */}
      <Modal open={createModalOpen} onClose={() => setCreateModalOpen(false)} ariaLabel="New section">
        <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 max-w-xl w-[92vw] mx-4">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">New Section</h2>
            <button onClick={() => setCreateModalOpen(false)} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">✕</button>
          </div>
          <div className="space-y-6">
            {/* Title */}
            <TextInput aria-label="Section title" className="text-lg leading-tight font-bold" value={createTitle} onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setCreateTitle(e.target.value); if (createError) setCreateError(null); }} placeholder="Enter section title" onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && createTitle.trim()) { e.preventDefault(); (document.getElementById('create-section-submit') as HTMLButtonElement | null)?.click(); } }} />
            {createError && (
              <div className="mt-2 text-sm text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded p-2">{createError}</div>
            )}

            {/* Elective Absence tracking */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="inline-flex items-center gap-2">
                  <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Elective Absence limit</span>
                  <FocusHelpTooltip text="Track Elective Absences used by each student, and monitor whether students use more than the permitted number." className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs text-neutral-600 dark:text-neutral-300" />
                </div>
                <button onClick={() => setCreateAbsencesEnabled(v => !v)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${createAbsencesEnabled ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={createAbsencesEnabled} aria-label="Toggle elective absence tracking">
                  <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${createAbsencesEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
                </button>
              </div>
              {createAbsencesEnabled && (
              <div className="space-y-2 pl-3 border-l border-neutral-200 dark:border-neutral-800">
                <div className="flex gap-2 flex-wrap">
                  <button
                    className={`px-3 py-1.5 rounded border transition-colors ${
                      createAbsences.mode === 'policy'
                        ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:border-blue-500 dark:hover:bg-blue-500'
                        : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'
                    }`}
                    onClick={() => setCreateAbsences((p) => ({ ...p, mode: 'policy' }))}
                  >
                    University Policy
                  </button>
                  <button
                    className={`px-3 py-1.5 rounded border transition-colors ${
                      createAbsences.mode === 'custom'
                        ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:border-blue-500 dark:hover:bg-blue-500'
                        : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'
                    }`}
                    onClick={() => setCreateAbsences((p) => ({ ...p, mode: 'custom' }))}
                  >
                    Custom
                  </button>
                </div>
                {createAbsences.mode === 'policy' && (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-neutral-600 dark:text-neutral-400">Meets</span>
                      <select aria-label="Meetings per week" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={createAbsences.timesPerWeek} onChange={(e) => setCreateAbsences((p) => ({ ...p, timesPerWeek: Number(e.target.value) as 1|2|3 }))}>
                        <option value={1}>1x/week</option>
                        <option value={2}>2x/week</option>
                        <option value={3}>3x/week</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-neutral-600 dark:text-neutral-400">Course length</span>
                      <select aria-label="Course length" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={createAbsences.duration} onChange={(e) => setCreateAbsences((p) => ({ ...p, duration: e.target.value as 'semester' | '8week' }))}>
                        <option value="semester">Semester-long</option>
                        <option value="8week">8-week</option>
                      </select>
                    </div>
                    <div className="text-sm text-neutral-700 dark:text-neutral-300">
                      {(() => {
                        const t = createAbsences.timesPerWeek;
                        const d = createAbsences.duration;
                        const value = t === 3 ? (d === 'semester' ? 4 : 2) : t === 2 ? (d === 'semester' ? 3 : 1) : 1;
                        return <span>Permitted: <span className="font-medium">{value}</span></span>;
                      })()}
                    </div>
                  </div>
                )}
                {createAbsences.mode === 'custom' && (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-neutral-600 dark:text-neutral-400">Number</span>
                    <TextInput aria-label="Permitted elective absences" value={createAbsences.custom || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCreateAbsences((p) => ({ ...p, custom: e.target.value }))} placeholder="e.g., 3" />
                  </div>
                )}
              </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-2 pt-2 justify-end">
              <Button variant="ghost" onClick={() => setCreateModalOpen(false)}>Cancel</Button>
              <Button id="create-section-submit" onClick={async () => {
                if (!teacherId) return;
                const t = createTitle.trim();
                if (!t) { setCreateError('Please enter a section title.'); return; }
                if (t.length > 200) { setCreateError('Title must be 1–200 characters.'); return; }
                try {
                  const gradient = pickAutoGradient();
                  const permittedAbsences = createAbsencesEnabled ? (createAbsences.mode === 'policy' ? (() => { const tw = createAbsences.timesPerWeek; const d = createAbsences.duration; return tw === 3 ? (d === 'semester' ? 4 : 2) : tw === 2 ? (d === 'semester' ? 3 : 1) : 1; })() : (() => { const n = Number(createAbsences.custom); return Number.isFinite(n) ? Math.max(0, Math.min(60, Math.floor(n))) : undefined; })()) : undefined;
                  const permittedAbsencesMode = createAbsencesEnabled
                    ? (createAbsences.mode === 'policy' || createAbsences.mode === 'custom' ? createAbsences.mode : undefined)
                    : undefined;
                  const policyTimesPerWeek = createAbsencesEnabled && createAbsences.mode === 'policy' ? createAbsences.timesPerWeek : undefined;
                  const policyDuration = createAbsencesEnabled && createAbsences.mode === 'policy' ? createAbsences.duration : undefined;
                  type CreateArgs = Parameters<typeof createSection>[0] & {
                    permittedAbsencesMode?: 'policy' | 'custom';
                    policyTimesPerWeek?: 1 | 2 | 3;
                    policyDuration?: 'semester' | '8week';
                  };
                  await (createSection as unknown as (args: CreateArgs) => Promise<unknown>)({
                    title: t,
                    gradient,
                    permittedAbsences,
                    permittedAbsencesMode,
                    policyTimesPerWeek,
                    policyDuration,
                    ...demoArgs,
                  });
                  setCreateModalOpen(false);
                  setCreateTitle('');
                  setCreateAbsences({ mode: 'not_set', timesPerWeek: 3, duration: 'semester', custom: '' });
                  setCreateAbsencesEnabled(false);
                  setCreateError(null);
                } catch (e: unknown) {
                  const msg = e instanceof Error ? e.message : 'Failed to create section.';
                  setCreateError(msg);
                }
              }}>Create</Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Activity modals */}
      <WordCloudStartModal open={wcOpen} onClose={() => setWcOpen(false)} sectionId={wcSectionId} demoUserEmail={demoUserEmail} />
      <PollStartModal open={pollOpen} onClose={() => setPollOpen(false)} sectionId={pollSectionId} demoUserEmail={demoUserEmail} />
      <BiblePassageStartModal open={bibleOpen} onClose={() => setBibleOpen(false)} sectionId={bibleSectionId} demoUserEmail={demoUserEmail} />
    </div>
  );
}

function CustomizeModal({
  section,
  gradients,
  onSave,
  onCancel,
  onArchive,
}: {
  section: SectionDoc;
  gradients: Array<{ id: string; name: string; class: string }>;
  onSave: (
    title: string,
    gradient: string,
    permittedAbsences?: number | null,
    permittedAbsencesMode?: 'policy' | 'custom',
    policyTimesPerWeek?: 1 | 2 | 3,
    policyDuration?: 'semester' | '8week'
  ) => void;
  onCancel: () => void;
  onArchive: (id: string) => Promise<void> | void;
}) {
  const [title, setTitle] = useState<string>(section.title ?? "");
  const [gradient, setGradient] = useState<string>(section.gradient ?? "gradient-1");
  const [absencesEnabled, setAbsencesEnabled] = useState<boolean>(typeof (section as unknown as { permittedAbsences?: number }).permittedAbsences === 'number');
  const initialMode = (section as unknown as { permittedAbsencesMode?: 'policy' | 'custom' }).permittedAbsencesMode;
  const [permMode, setPermMode] = useState<'policy' | 'custom'>(absencesEnabled ? (initialMode ?? 'custom') : 'policy');
  const initialTimes = (section as unknown as { policyTimesPerWeek?: 1|2|3 }).policyTimesPerWeek ?? 3;
  const initialDuration = (section as unknown as { policyDuration?: 'semester' | '8week' }).policyDuration ?? 'semester';
  const [timesPerWeek, setTimesPerWeek] = useState<1|2|3>(initialTimes as 1|2|3);
  const [duration, setDuration] = useState<'semester' | '8week'>(initialDuration as 'semester' | '8week');
  const [customAbsences, setCustomAbsences] = useState<string>(absencesEnabled ? String((section as unknown as { permittedAbsences?: number }).permittedAbsences || '') : '');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  // Preview metrics derived from an on-page card so wrapping matches exactly
  const firstSwatchRef = useRef<HTMLButtonElement | null>(null);
  const [previewMetrics, setPreviewMetrics] = useState<{ scale: number; width: number; height: number } | null>(null);
  useEffect(() => {
    function compute() {
      try {
        const swatchEl = firstSwatchRef.current;
        const cardEl = document.querySelector('[data-dashboard-card="true"]') as HTMLElement | null;
        if (!swatchEl || !cardEl) return;
        const cardRect = cardEl.getBoundingClientRect();
        const swatchRect = swatchEl.getBoundingClientRect();
        if (cardRect.width > 0 && swatchRect.width > 0) {
          const scale = swatchRect.width / cardRect.width;
          setPreviewMetrics({ scale, width: cardRect.width, height: cardRect.height });
        }
      } catch (error) {
        console.warn('Unable to measure the course preview', error);
      }
    }
    let ro: ResizeObserver | null = null;
    const swatchEl = firstSwatchRef.current;
    if (swatchEl && 'ResizeObserver' in window) {
      try {
        ro = new ResizeObserver(() => compute());
        ro.observe(swatchEl);
      } catch (error) {
        console.warn('ResizeObserver unavailable for the course preview', error);
      }
    }
    // Also recompute on window resize
    const onResize = () => compute();
    window.addEventListener('resize', onResize);
    // Initial compute (after current frame)
    const id = requestAnimationFrame(compute);
    return () => {
      if (ro) ro.disconnect();
      cancelAnimationFrame(id);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <TextInput
          aria-label="Section title"
          className="text-lg leading-tight font-bold"
          value={title}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && title.trim()) { e.preventDefault(); onSave(title, gradient); } }}
          placeholder="Enter section title"
        />
      </div>

      <div role="group" aria-labelledby="standalone-section-color-label">
        <div id="standalone-section-color-label" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Color</div>
        <div className="grid grid-cols-4 gap-2">
          {gradients.map((g, idx) => (
            <button
              key={g.id}
              onClick={() => setGradient(g.id)}
              aria-pressed={gradient === g.id}
              aria-label={g.name}
              className={`relative aspect-[3/2] w-full rounded border-0 transition overflow-hidden ${gradient === g.id ? 'ring-4 ring-neutral-700 dark:ring-neutral-300 ring-offset-2 ring-offset-white dark:ring-offset-neutral-900' : 'hover:opacity-95'}`}
              title={g.name}
              ref={idx === 0 ? firstSwatchRef : undefined}
            >
              {/* Scaled mini-card overlay; layout width/height match real card for identical wrapping */}
              <div className="absolute inset-0 z-10 grid place-items-center overflow-hidden rounded">
                <div
                  className={`relative rounded ${g.class} overflow-hidden`}
                  style={{
                    width: previewMetrics ? `${previewMetrics.width}px` : '178%',
                    height: previewMetrics ? `${previewMetrics.height}px` : '118%',
                    transform: `translate(-50%, -50%) scale(${previewMetrics ? previewMetrics.scale : 0.56})`,
                    transformOrigin: 'center',
                    left: '50%',
                    top: '50%',
                    position: 'absolute',
                  }}
                >
                  {/* Subtle dark overlay to match card appearance */}
                  <div className="absolute inset-0 bg-black/10" aria-hidden="true" />
                  <div className="absolute inset-0 grid place-items-center text-white text-center px-2">
                    <div className="font-bold text-lg leading-tight px-2">
                      {title || 'Section'}
                    </div>
                  </div>
                  <span className="absolute top-[14px] left-[14px] w-3 h-3 bg-white/20 rounded-full" aria-hidden="true" />
                  <span className="absolute bottom-[14px] right-[14px] w-2 h-2 bg-white/30 rounded-full" aria-hidden="true" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Elective Absence tracking */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="inline-flex items-center gap-2">
            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Elective Absence limit</span>
            <FocusHelpTooltip text="Track Elective Absences used by each student, and monitor whether students use more than the permitted number." className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs text-neutral-700 dark:text-neutral-300" />
          </div>
          <button onClick={() => setAbsencesEnabled(v => !v)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${absencesEnabled ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={absencesEnabled} aria-label="Toggle elective absence tracking">
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${absencesEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
          </button>
        </div>
        {absencesEnabled && (
        <div className="space-y-2 pl-3 border-l border-neutral-200 dark:border-neutral-800">
          <div className="flex gap-2 flex-wrap">
            <button
              aria-pressed={permMode === 'policy'}
              className={`px-3 py-1.5 rounded border transition-colors ${
                permMode === 'policy'
                  ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:border-blue-500 dark:hover:bg-blue-500'
                  : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'
              }`}
              onClick={() => setPermMode('policy')}
            >
              University Policy
            </button>
            <button
              aria-pressed={permMode === 'custom'}
              className={`px-3 py-1.5 rounded border transition-colors ${
                permMode === 'custom'
                  ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:border-blue-500 dark:hover:bg-blue-500'
                  : 'border-neutral-300 text-neutral-700 hover:bg-blue-50 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-blue-900/40'
              }`}
              onClick={() => setPermMode('custom')}
            >
              Custom
            </button>
          </div>
          {permMode === 'policy' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Meets</span>
                <select aria-label="Meetings per week" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={timesPerWeek} onChange={(e) => setTimesPerWeek(Number(e.target.value) as 1|2|3)}>
                  <option value={1}>1x/week</option>
                  <option value={2}>2x/week</option>
                  <option value={3}>3x/week</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">Course length</span>
                <select aria-label="Course length" className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded px-2 py-1 text-sm" value={duration} onChange={(e) => setDuration(e.target.value as 'semester' | '8week')}>
                  <option value="semester">Semester-long</option>
                  <option value="8week">8-week</option>
                </select>
              </div>
              <div className="text-sm text-neutral-700 dark:text-neutral-300">
                {(() => {
                  const t = timesPerWeek;
                  const d = duration;
                  const value = t === 3 ? (d === 'semester' ? 4 : 2) : t === 2 ? (d === 'semester' ? 3 : 1) : 1;
                  return <span>Permitted: <span className="font-medium">{value}</span></span>;
                })()}
              </div>
            </div>
          )}
          {permMode === 'custom' && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-neutral-600 dark:text-neutral-400">Number</span>
              <TextInput aria-label="Permitted elective absences" value={customAbsences} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCustomAbsences(e.target.value)} placeholder="e.g., 3" />
            </div>
          )}
        </div>
        )}
      </div>

      <div className="flex gap-2 pt-4 justify-end">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => {
          let permitted: number | null | undefined = undefined;
          if (absencesEnabled) {
            if (permMode === 'policy') {
              permitted = timesPerWeek === 3 ? (duration === 'semester' ? 4 : 2) : (timesPerWeek === 2 ? (duration === 'semester' ? 3 : 1) : 1);
            } else if (permMode === 'custom') {
              const n = Number(customAbsences);
              permitted = Number.isFinite(n) ? Math.max(0, Math.min(60, Math.floor(n))) : undefined;
            }
          } else {
            permitted = null;
          }
          const absMode = !absencesEnabled ? undefined : permMode;
          const policyTPW = !absencesEnabled || permMode !== 'policy' ? undefined : timesPerWeek;
          const policyDur = !absencesEnabled || permMode !== 'policy' ? undefined : duration;
          onSave(title, gradient, permitted, absMode, policyTPW, policyDur);
        }} disabled={!title.trim()}>
          Save Changes
        </Button>
      </div>

      <div className="mt-6 border border-amber-300 dark:border-amber-800 rounded-lg">
        <div className="px-3 py-2 text-sm font-medium text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-t-lg">Archive Section</div>
        <div className="p-3">
          <div className="text-sm text-neutral-700 dark:text-neutral-300 mb-2">Archive courses when they have concluded. The course will be removed from your homepage and students will no longer be able to access it.</div>
          {archiveError && <p role="alert" className="mb-2 text-sm text-amber-800 dark:text-amber-300">{archiveError}</p>}
          {!confirmArchive ? (
            <div className="flex justify-end">
              <Button variant="ghost" className="inline-flex items-center gap-2 text-amber-900 dark:text-amber-300 hover:text-white hover:!bg-amber-800" onClick={() => setConfirmArchive(true)}>
                <HiOutlineArchiveBox className="h-5 w-5" /> Archive Section
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 justify-end">
              <Button variant="ghost" disabled={archiving} onClick={() => setConfirmArchive(false)}>Cancel</Button>
              <Button className="!bg-amber-800" disabled={archiving} onClick={async () => {
                try {
                  setArchiveError(null);
                  setArchiving(true);
                  const sid = section._id as Id<'sections'>;
                  await onArchive(sid);
                } catch (e) {
                  setArchiveError(e instanceof Error ? e.message : 'Could not archive course.');
                } finally {
                  setArchiving(false);
                }
              }}>{archiving ? 'Archiving...' : 'Confirm Archive'}</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
