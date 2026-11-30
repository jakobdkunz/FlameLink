'use client';

import { useEffect, useState } from 'react';
import { Button, Card, Skeleton } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useQuery } from 'convex/react';
import { useLtiClientSession } from '../../../_components/lti-convex-provider';
import {
  AttendanceStatusBadge,
  formatDateMDY,
  type AttendanceStatus as Status,
} from '../../../_components/attendance-history-ui';

type StudentHistory = {
  days: { date: string }[];
  records: { sectionId: string; byDate: Record<string, { status: Status; originalStatus: Status; isManual: boolean }> }[];
  totals?: { sectionId: string; total: number }[];
  totalDays: number;
};

export function StudentCanvasAttendanceHistory() {
  const [offset, setOffset] = useState(0);
  const limit = 12;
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

  const record = data?.records?.find((entry) => String(entry.sectionId) === String(session?.sectionId));
  const totalAbsences = data?.totals?.find((entry) => String(entry.sectionId) === String(session?.sectionId))?.total ?? 0;
  const days = data?.days ?? [];
  const totalDays = data?.totalDays ?? 0;
  const canPrevious = data ? offset + days.length < totalDays : false;
  const canNext = offset > 0;

  useEffect(() => {
    if (data && offset >= data.totalDays && offset > 0) {
      setOffset(Math.max(0, Math.ceil(data.totalDays / limit) - 1) * limit);
    }
  }, [data, limit, offset]);

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="font-medium">My attendance</div>
          <div className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {loading && !data ? (
              'Loading...'
            ) : (
              <>
                Absences: <span className="font-medium text-slate-800 dark:text-slate-200">{totalAbsences}</span>
                <span className="mx-2 text-slate-300 dark:text-slate-700">|</span>
                {totalDays > 0 ? `${totalDays - offset - days.length + 1}-${totalDays - offset}` : '0'} of {totalDays} class days
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button
            variant="ghost"
            disabled={!canPrevious || loading}
            onClick={() => setOffset((value) => value + limit)}
          >
            Previous
          </Button>
          <Button
            variant="ghost"
            disabled={!canNext || loading}
            onClick={() => setOffset((value) => Math.max(0, value - limit))}
          >
            Next
          </Button>
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
          {error}
        </div>
      ) : null}

      <div className="mt-4">
        {loading && !data ? (
          <div className="space-y-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : !data || totalDays === 0 ? (
          <div className="py-8 text-center">
            <div className="font-medium">No attendance history yet</div>
            <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">Your class days will appear here once attendance begins.</div>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="min-w-full table-fixed border-separate border-spacing-0" aria-label="My attendance history">
              <colgroup>
                {days.map((day) => <col key={day.date} style={{ width: 96 }} />)}
              </colgroup>
              <thead>
                <tr>
                  {days.map((day) => (
                    <th key={day.date} className="px-2 py-2 text-center text-sm font-medium whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {formatDateMDY(day.date)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-50 dark:bg-neutral-900">
                  {days.map((day) => {
                    const status = record?.byDate?.[day.date];
                    const showManualIndicator = Boolean(status?.isManual && status.status !== status.originalStatus);
                    return (
                      <td
                        key={day.date}
                        className="px-2 py-3 text-center"
                        aria-label={`${formatDateMDY(day.date)}: ${status ? status.status.toLowerCase().replace('_', ' ') : 'no attendance status'}${showManualIndicator ? ', changed by instructor' : ''}`}
                      >
                        <span aria-hidden="true">{status ? <AttendanceStatusBadge status={status.status} isManual={showManualIndicator} /> : <span className="text-slate-400">-</span>}</span>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
