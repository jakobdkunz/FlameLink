'use client';

import { useState } from 'react';
import { Button } from '@flamelink/ui';
import { HiOutlineArrowPath } from 'react-icons/hi2';
import { InfoTooltip } from '../../../../_components/attendance-history-ui';

const CANVAS_ROSTER_TOOLTIP =
  "This course roster is managed in Canvas. To add or remove students, modify the course roster in Canvas, then select 'Sync from Canvas.'";

function formatSyncTime(value: number | null | undefined) {
  if (!value) return 'Not synced yet';
  return `Last synced ${new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))}`;
}

export function CanvasRosterSync({
  courseId,
  syncedAt,
  canSync,
}: {
  courseId: string;
  syncedAt?: number | null;
  canSync: boolean;
}) {
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function syncRoster() {
    setSyncing(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/roster/sync`, {
        method: 'POST',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to sync Canvas roster');
      if (payload.skipped) {
        setMessage(payload.reason || 'Roster sync was skipped.');
        return;
      }
      setMessage(`Synced ${payload.studentCount ?? 0} students from Canvas.`);
      window.setTimeout(() => window.location.reload(), 500);
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : 'Unable to sync Canvas roster');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
            <span>Managed by Canvas</span>
            <InfoTooltip text={CANVAS_ROSTER_TOOLTIP} />
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">{formatSyncTime(syncedAt)}</div>
        </div>
        <Button variant="ghost" disabled={!canSync || syncing} onClick={syncRoster} className="inline-flex items-center justify-center gap-2">
          <HiOutlineArrowPath className={`h-5 w-5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync from Canvas'}
        </Button>
      </div>
      {message ? <div className="text-sm text-green-700 dark:text-green-300">{message}</div> : null}
      {error ? <div className="text-sm text-red-700 dark:text-red-300">{error}</div> : null}
    </div>
  );
}
