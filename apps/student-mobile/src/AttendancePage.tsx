import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from 'convex/react';
import { api, type Id } from '@flamelink/convex-client';
import { HiOutlineArrowLeft, HiOutlineChevronRight, HiOutlineEnvelope } from 'react-icons/hi2';
import { Skeleton } from '@flamelink/ui';
import { useRouter } from './adapters/next-navigation';
import { StatusTooltip } from './StatusTooltip';
import { absenceSuffix } from './attendance-copy';

type History = {
  sections: { id: Id<'sections'>; title: string }[];
  days: { date: string }[];
  records: ({ sectionId: Id<'sections'>; hasMore?: boolean; byDate: Record<string, {
    status: string; originalStatus: string; isManual: boolean;
    manualChange: { teacherName: string; createdAt: number; status: string } | null;
  }> } | null)[];
  totals: { sectionId: Id<'sections'>; total: number }[];
  totalDays: number;
};
type CourseDetails = { id: Id<'sections'>; gradient: string; permittedAbsences: number | null; teacher: { email: string } }[];
const labels: Record<string, string> = { PRESENT: 'Present', ABSENT: 'Absent', EXCUSED: 'Excused', NOT_JOINED: 'Not enrolled', BLANK: 'Not recorded' };
const symbols: Record<string, string> = { PRESENT: 'P', ABSENT: 'A', EXCUSED: 'E', NOT_JOINED: 'NE', BLANK: '-' };
function calendarDate(date: string) { return new Date(`${date}T12:00:00`); }

export default function AttendancePage({ selectedCourse = null }: { selectedCourse?: string | null }) {
  const user = useQuery(api.functions.auth.getCurrentUser, {});
  const [limit, setLimit] = useState(20);
  const router = useRouter();
  const selected = selectedCourse;
  const live = useQuery(api.functions.history.getStudentHistory,
    user?.role === 'STUDENT' ? { studentId: user._id, offset: 0, limit } : 'skip') as History | undefined;
  const [cached, setCached] = useState<History>();
  useEffect(() => { if (live) setCached(live); }, [live]);
  const history = live ?? cached;
  const details = useQuery(api.functions.sections.getDetailsByIds,
    history?.sections.length ? { ids: history.sections.map(section => section.id) } : 'skip') as CourseDetails | undefined;
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    root.current?.closest('main')?.scrollTo({ top: 0 });
  }, [selected]);
  function selectCourse(id: string | null) {
    if (id) router.push(`/my-attendance?course=${encodeURIComponent(id)}`);
    else router.replace('/my-attendance');
  }

  if (user === undefined || (user?.role === 'STUDENT' && !history)) return (
    <section className="space-y-5"><h1 className="text-2xl font-semibold">My Attendance</h1>{[0, 1, 2].map(key => <Skeleton key={key} className="h-32 w-full rounded-2xl" />)}</section>
  );
  if (user?.role !== 'STUDENT') return <p>Attendance history is available to student accounts.</p>;
  if (!history) return null;
  const section = history.sections.find(item => item.id === selected);
  const detail = details?.find(item => item.id === selected);
  const total = history.totals.find(item => item.sectionId === selected)?.total;
  const courseHistory = history.records.find(item => item?.sectionId === selected);
  const records = courseHistory?.byDate ?? {};
  const hasMore = courseHistory?.hasMore ?? (history.days.length < history.totalDays);
  const dates = Object.keys(records).sort().reverse();
  const loadingMore = live === undefined;

  return (
    <section ref={root} className="mobile-history">
      {!section ? <>
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">My Attendance</h1>
        <div className="history-course-list">
          {history.sections.map(course => {
            const info = details?.find(item => item.id === course.id);
            const absences = history.totals.find(item => item.sectionId === course.id)?.total;
            const recent = history.records.find(item => item?.sectionId === course.id)?.byDate ?? {};
            const recentDates = Object.keys(recent).sort().reverse().slice(0, 6).reverse();
            return <button key={course.id} className="history-course" onClick={() => selectCourse(course.id)}>
              <span aria-hidden="true" className={`history-course-accent ${info?.gradient ?? 'gradient-1'}`} />
              <span aria-hidden="true" className={`history-course-tint ${info?.gradient ?? 'gradient-1'}`} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{course.title}</span>
                <span className="mt-2 block text-sm text-slate-600 dark:text-neutral-400">
                  <strong className="text-slate-900 dark:text-neutral-100">{absences ?? '-'}</strong> {absenceSuffix(absences, info?.permittedAbsences)}
                </span>
                <span className="mt-4 flex items-center gap-1.5" aria-label="Recent attendance, oldest to newest">
                  {recentDates.map(date => <span key={date} className={`history-recent history-status-${recent[date].status}`} aria-label={`${date}: ${labels[recent[date].status] ?? recent[date].status}`}>{symbols[recent[date].status] ?? '-'}</span>)}
                  {!recentDates.length && <span className="text-xs text-slate-500">No recent class days</span>}
                </span>
              </span>
              <HiOutlineChevronRight className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
            </button>;
          })}
        </div>
        {!history.sections.length && <p className="py-10 text-center text-slate-500">Your courses will appear here once you are enrolled.</p>}
      </> : <>
        <button className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm text-blue-600 dark:text-blue-400" onClick={() => selectCourse(null)}><HiOutlineArrowLeft className="h-5 w-5" />All courses</button>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">{section.title}</h1>
        <div className="history-summary">
          <div><span className="text-4xl font-semibold tabular-nums">{total ?? '-'}</span><span className="ml-2 text-slate-500 dark:text-neutral-400">{absenceSuffix(total, detail?.permittedAbsences)}</span></div>
          {detail?.permittedAbsences != null && total != null && total > detail.permittedAbsences && <p className="mt-2 text-sm text-red-600 dark:text-red-400">You have exceeded the permitted absences.</p>}
          {detail?.teacher.email && <a className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm text-blue-600 dark:text-blue-400" href={`mailto:${detail.teacher.email}?subject=${encodeURIComponent(`Attendance: ${section.title}`)}`}><HiOutlineEnvelope className="h-5 w-5" />Email instructor</a>}
        </div>
        {dates.map((date, index) => {
          const record = records[date];
          const month = date.slice(0, 7);
          const changed = record.isManual && record.status !== record.originalStatus;
          return <div key={date}>
            {(index === 0 || dates[index - 1].slice(0, 7) !== month) && <h2 className="history-month">{calendarDate(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>}
            <div className="history-day">
              <div className="history-day-row">
                <span><span className="block font-medium">{calendarDate(date).toLocaleDateString(undefined, { weekday: 'long' })}</span><span className="mt-0.5 block text-sm text-slate-500 dark:text-neutral-400">{calendarDate(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></span>
                <StatusTooltip className={`history-status history-status-${record.status}`} label={`${labels[record.status] ?? record.status}${changed ? ' *' : ''}`} text={
                  record.manualChange ? `Updated by ${record.manualChange.teacherName || 'your instructor'} on ${new Date(record.manualChange.createdAt).toLocaleDateString()}. Original status: ${labels[record.originalStatus] ?? record.originalStatus}.` : record.status === 'NOT_JOINED' ? 'You were not enrolled in this course on this date.' : record.status === 'BLANK' ? 'No attendance status has been recorded for this class day.' : `Your attendance for this class was ${labels[record.status]?.toLowerCase() ?? record.status}.`
                } />
              </div>
            </div>
          </div>;
        })}
        {!dates.length && <p className="py-8 text-sm text-slate-500">No class days in the loaded date range.</p>}
        {hasMore && <button className="history-earlier" disabled={loadingMore} onClick={() => setLimit(value => value + 20)}>{loadingMore ? 'Loading...' : 'Show More'}</button>}
      </>}
    </section>
  );
}
