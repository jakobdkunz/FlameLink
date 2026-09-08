import * as React from 'react';
import { Skeleton } from '../primitives/Skeleton';

export function AttendanceHistorySkeleton({ controls = false }: { controls?: boolean }) {
  return (
    <div role="status" aria-label="Loading attendance history" className="min-w-0">
      {controls && <>
        <div className="mb-3 flex h-10 items-center justify-between gap-4 px-2 sm:px-4">
          <Skeleton className="h-4 w-36 min-w-0" />
          <div className="flex shrink-0 gap-3">
            <Skeleton className="h-9 w-9 sm:w-20" />
            <Skeleton className="h-9 w-9 sm:w-20" />
            <Skeleton className="h-9 w-9 sm:w-20" />
          </div>
        </div>
        <div className="mb-3 flex flex-col gap-2 px-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <Skeleton className="h-10 w-full rounded-xl sm:max-w-md" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </>}
      <div className="attendance-history-skeleton overflow-hidden" aria-hidden="true" style={{ containerType: 'inline-size' }}>
        <style>{`
          .attendance-history-skeleton .history-placeholder-name { width: 220px; }
          .attendance-history-skeleton .history-placeholder-day { width: 108px; }
          .attendance-history-skeleton .history-placeholder-row { height: 44px; }
          @container (max-width: 639px) {
            .attendance-history-skeleton .history-placeholder-name { width: 120px; padding-left: 8px; }
            .attendance-history-skeleton .history-placeholder-day { width: 60px; }
            .attendance-history-skeleton .history-placeholder-email { display: none; }
            .attendance-history-skeleton .history-placeholder-row { height: 32px; }
          }
        `}</style>
        {Array.from({ length: 26 }, (_, row) => (
          <div key={row} className={`flex items-center ${row === 0 ? 'h-9' : 'history-placeholder-row even:bg-slate-50 dark:even:bg-neutral-900'}`}>
            <div className="history-placeholder-name shrink-0 space-y-1 pl-4 pr-3">
              <Skeleton className={row === 0 ? 'h-3 w-16' : 'h-4 w-3/4'} />
              {row > 0 && <Skeleton className="history-placeholder-email h-3 w-5/6" />}
            </div>
            {Array.from({ length: 24 }, (_, column) => (
              <div key={column} className="history-placeholder-day flex shrink-0 justify-center pl-1 pr-2">
                <Skeleton className={row === 0 ? 'h-3 w-10' : 'h-5 w-7'} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
