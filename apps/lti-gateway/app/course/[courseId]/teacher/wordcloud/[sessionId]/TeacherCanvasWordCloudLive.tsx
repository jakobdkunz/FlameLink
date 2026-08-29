'use client';

import { useEffect, useMemo } from 'react';
import { Button, Card } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { useLtiClientSession } from '../../../../../_components/lti-convex-provider';

type WordCloudResults = {
  session?: { prompt?: string };
  results?: { text: string; count: number }[];
  totalAnswers?: number;
};

export function TeacherCanvasWordCloudLive({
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
  const { session } = useLtiClientSession();
  const heartbeatCanvasActivity = useMutation(api.functions.canvas.heartbeatCanvasActivity);
  const closeCanvasActivity = useMutation(api.functions.canvas.closeCanvasActivity);
  const data = useQuery(
    api.functions.canvas.getCanvasWordCloudResults,
    session
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          sessionId: sessionId as Id<'wordCloudSessions'>,
        }
      : 'skip'
  ) as WordCloudResults | undefined;

  useEffect(() => {
    if (!session) return;
    const heartbeat = () => heartbeatCanvasActivity({
      sectionId: session.sectionId as Id<'sections'>,
      canvasSessionToken: session.clientToken,
      kind: 'wordcloud',
      sessionId,
    }).catch(() => undefined);
    void heartbeat();
    const id = window.setInterval(() => void heartbeat(), 10000);
    return () => window.clearInterval(id);
  }, [heartbeatCanvasActivity, session, sessionId]);

  const words = useMemo(() => data?.results ?? [], [data]);
  const maxCount = Math.max(1, ...words.map((word) => word.count));

  return (
    <div className="relative min-h-[calc(100vh-120px)]">
      <div className={`pointer-events-none fixed inset-0 ${gradient}`} style={{ opacity: 0.3 }} />
      <div className="pointer-events-none fixed inset-0 bg-white/35 dark:bg-black/35" />
      <div className="relative z-10 max-w-5xl mx-auto space-y-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <Button variant="ghost" className="bg-white/80 dark:bg-neutral-900/80" onClick={async () => {
            if (session) {
              await closeCanvasActivity({
                sectionId: session.sectionId as Id<'sections'>,
                canvasSessionToken: session.clientToken,
                kind: 'wordcloud',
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
        <Card className="min-h-[520px] p-8 grid place-items-center bg-white/80 dark:bg-neutral-900/80 backdrop-blur">
          {words.length === 0 ? (
            <div className="text-slate-500 dark:text-slate-400 text-center">Waiting for responses...</div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-5">
              {words.map((word) => {
                const scale = 1 + (word.count / maxCount) * 2.2;
                return (
                  <span key={word.text} className="font-black text-blue-600 dark:text-blue-300" style={{ fontSize: `${scale}rem` }}>
                    {word.text}
                  </span>
                );
              })}
            </div>
          )}
        </Card>
        <div className="text-center text-slate-600 dark:text-slate-300">{data?.totalAnswers ?? 0} responses</div>
      </div>
    </div>
  );
}
