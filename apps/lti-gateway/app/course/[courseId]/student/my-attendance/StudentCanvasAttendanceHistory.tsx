'use client';

import { useState } from 'react';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery } from 'convex/react';
import { useLtiClientSession } from '../../../../_components/lti-convex-provider';
import {
  AttendanceStatusBadge,
  formatDateMDY,
  type AttendanceStatus as Status,
} from '../../../../_components/attendance-history-ui';

type StudentHistory = {
  sections: { id: string; title: string }[];
  days: { date: string }[];
  records: { sectionId: string; byDate: Record<string, { status: Status; originalStatus: Status; isManual: boolean }> }[];
  totals?: { sectionId: string; total: number }[];
  totalDays: number;
};

export function StudentCanvasAttendanceHistory({
  courseId,
  studentName,
  courseTitle,
}: {
  courseId: string;
  studentName: string;
  courseTitle: string;
}) {
  const [offset, setOffset] = useState(0);
  const [limit] = useState(12);
  const { session, loading: sessionLoading, error } = useLtiClientSession();
  const data = useQuery(
    api.functions.canvas.getCanvasStudentHistory,
    session
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          offset,
          limit,
        }
      : 'skip'
  ) as StudentHistory | undefined;
  const loading = sessionLoading || data === undefined;

  const section = data?.sections?.[0] ?? { id: courseId, title: courseTitle };
  const record = data?.records?.find((entry) => String(entry.sectionId) === String(section.id));
  const totalAbsences = data?.totals?.find((entry) => String(entry.sectionId) === String(section.id))?.total ?? 0;
  const days = data?.days ?? [];
  const canPrevious = offset > 0;
  const canNext = data ? offset + days.length < data.totalDays : false;

  return (
    <div className="space-y-6">
      <div className="text-center">
        <div className="text-xl font-semibold">{studentName}</div>
        <div className="text-sm text-slate-500 dark:text-slate-400">My attendance</div>
      </div>

      <Card className="p-4 sm:p-6">
        {error ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">{error}</div>
        ) : null}
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm text-slate-600 dark:text-slate-400">
            {loading && !data ? 'Loading...' : `${data?.totalDays ? offset + 1 : 0}-${Math.min(data?.totalDays ?? 0, offset + days.length)} of ${data?.totalDays ?? 0} class days`}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" disabled={!canPrevious || loading} onClick={() => setOffset((value) => Math.max(0, value - limit))}>← Previous</Button>
            <Button variant="ghost" disabled={!canNext || loading} onClick={() => setOffset((value) => value + limit)}>Next →</Button>
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-9 w-full" />)}
          </div>
        ) : !data || data.totalDays === 0 ? (
          <div className="py-12 grid place-items-center">
            <div className="text-center max-w-md">
              <div className="text-lg font-semibold mb-1">No attendance history yet</div>
              <div className="text-slate-600 dark:text-slate-300">Once you attend your first class, your history will appear here.</div>
            </div>
          </div>
        ) : (
          <div className="relative overflow-x-auto w-full">
            <table className="border-separate border-spacing-0 table-fixed min-w-full">
              <colgroup>
                <col style={{ width: 220 }} />
                {days.map((day) => <col key={day.date} style={{ width: 96 }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-white dark:bg-neutral-900 pl-4 pr-1 py-2 text-left">Course</th>
                  {days.map((day) => (
                    <th key={day.date} className="pl-1 pr-2 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 text-center whitespace-nowrap">{formatDateMDY(day.date)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="odd:bg-slate-50 dark:odd:bg-neutral-900">
                  <td className="sticky left-0 z-10 bg-white dark:bg-neutral-900 pl-4 pr-1 py-1 text-sm">
                    <div className="font-medium truncate whitespace-nowrap overflow-hidden">{section.title}</div>
                    <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      Absences: <span className="font-medium text-slate-700 dark:text-slate-300">{totalAbsences}</span>
                    </div>
                  </td>
                  {days.map((day) => {
                    const status = record?.byDate?.[day.date];
                    const showManualIndicator = Boolean(status?.isManual && status.status !== status.originalStatus);
                    return (
                      <td key={day.date} className="pl-1 pr-2 py-2 text-center">
                        {status ? <AttendanceStatusBadge status={status.status} isManual={showManualIndicator} /> : <span className="text-slate-400">-</span>}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
