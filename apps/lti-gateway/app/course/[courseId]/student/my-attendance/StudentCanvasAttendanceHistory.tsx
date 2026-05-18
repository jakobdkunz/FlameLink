'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Skeleton } from '@flamelink/ui';

type Status = 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';

type StudentHistory = {
  sections: { id: string; title: string }[];
  days: { date: string }[];
  records: { sectionId: string; byDate: Record<string, { status: Status; originalStatus: Status; isManual: boolean }> }[];
  totals?: { sectionId: string; total: number }[];
  totalDays: number;
};

function formatDateMDY(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map((part) => parseInt(part, 10));
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${year}`;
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
  const [data, setData] = useState<StudentHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/student-history?offset=${offset}&limit=${limit}`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load attendance history');
      setData(payload);
      setError(null);
    } catch (historyError) {
      setError(historyError instanceof Error ? historyError.message : 'Unable to load attendance history');
    } finally {
      setLoading(false);
    }
  }, [courseId, limit, offset]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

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
                    return (
                      <td key={day.date} className="pl-1 pr-2 py-2 text-center">
                        {status ? statusBadge(status.status, status.isManual) : <span className="text-slate-400">-</span>}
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
