'use client';

import { useEffect, useState } from 'react';
import { Button, Card } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { useLtiClientSession } from '../../../../../_components/lti-convex-provider';

type PollResults = {
  session?: { prompt?: string; showResults?: boolean };
  results?: { option: string; count: number }[];
  totalAnswers?: number;
};

export function TeacherCanvasPollLive({
  courseId,
  sessionId,
  courseTitle,
  gradient,
}: {
  courseId: string;
  sessionId: string;
  courseTitle: string;
  gradient: string;
}) {
  const [showLocal, setShowLocal] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);
  const { session } = useLtiClientSession();
  const heartbeatCanvasActivity = useMutation(api.functions.canvas.heartbeatCanvasActivity);
  const closeCanvasActivity = useMutation(api.functions.canvas.closeCanvasActivity);
  const toggleCanvasPollResults = useMutation(api.functions.canvas.toggleCanvasPollResults);
  const data = useQuery(
    api.functions.canvas.getCanvasPollResults,
    session
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          sessionId: sessionId as Id<'pollSessions'>,
        }
      : 'skip'
  ) as PollResults | undefined;

  useEffect(() => {
    if (data?.session && showLocal === null) {
      setShowLocal(Boolean(data.session.showResults));
    }
  }, [data?.session, showLocal]);

  useEffect(() => {
    if (!session) return;
    const heartbeat = () => heartbeatCanvasActivity({
      sectionId: session.sectionId as Id<'sections'>,
      canvasSessionToken: session.clientToken,
      kind: 'poll',
      sessionId,
    }).catch(() => undefined);
    void heartbeat();
    const id = window.setInterval(() => void heartbeat(), 10000);
    return () => window.clearInterval(id);
  }, [heartbeatCanvasActivity, session, sessionId]);

  const total = data?.totalAnswers ?? 0;
  const showResults = showLocal ?? data?.session?.showResults ?? false;

  return (
    <div className="relative min-h-[calc(100vh-120px)]">
      <div className={`pointer-events-none fixed inset-0 ${gradient}`} style={{ opacity: 0.3 }} />
      <div className="pointer-events-none fixed inset-0 bg-white/35 dark:bg-black/35" />
      <div className="relative z-10 max-w-4xl mx-auto space-y-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <Button variant="ghost" className="bg-white/80 dark:bg-neutral-900/80" onClick={async () => {
            if (session) {
              await closeCanvasActivity({
                sectionId: session.sectionId as Id<'sections'>,
                canvasSessionToken: session.clientToken,
                kind: 'poll',
                sessionId,
              }).catch(() => undefined);
            }
            window.location.href = `/course/${encodeURIComponent(courseId)}/teacher`;
          }}>← Back</Button>
          <div className="flex-1 text-center">
            <div className="text-sm text-slate-700 dark:text-slate-300 truncate mb-1">{courseTitle}</div>
            <div className="text-2xl sm:text-3xl md:text-4xl font-semibold text-slate-800 dark:text-slate-100">{data?.session?.prompt ?? 'Loading...'}</div>
          </div>
          <div className="w-[96px]" />
        </div>
        <Card className="p-6 bg-white/90 dark:bg-neutral-900/90 backdrop-blur">
          <div className="space-y-3">
            {(data?.results ?? []).map((result, index) => {
              const percent = total > 0 ? Math.round((result.count / total) * 100) : 0;
              return (
                <div key={index} className="relative overflow-hidden rounded-xl border bg-slate-50 dark:bg-neutral-800 border-slate-200 dark:border-neutral-700">
                  <div className="absolute inset-y-0 left-0 bg-blue-500/80 transition-all duration-500" style={{ width: showResults ? `${percent}%` : '0%' }} />
                  <div className="relative z-10 flex items-center justify-between px-4 py-3 text-lg">
                    <div className="font-medium">{result.option}</div>
                    {showResults ? (
                      <div className="text-slate-800 dark:text-slate-100 font-semibold">{result.count} ({percent}%)</div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between items-center mt-5">
            <div className="text-slate-500 dark:text-slate-400">{total} {total === 1 ? 'response' : 'responses'}</div>
            <Button disabled={toggling} onClick={async () => {
              if (!session) return;
              setShowLocal((previous) => !(previous ?? data?.session?.showResults ?? false));
              setToggling(true);
              try {
                const payload = await toggleCanvasPollResults({
                  sectionId: session.sectionId as Id<'sections'>,
                  canvasSessionToken: session.clientToken,
                  sessionId: sessionId as Id<'pollSessions'>,
                });
                if (typeof payload?.showResults === 'boolean') {
                  setShowLocal(payload.showResults);
                }
              } finally {
                setToggling(false);
              }
            }}>{showResults ? 'Hide Results' : 'Show Results'}</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
