'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Card, TextInput } from '@flamelink/ui';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';
import { useMutation, useQuery } from 'convex/react';
import { useLtiClientSession } from '../../../_components/lti-convex-provider';

type ActiveActivity =
  | {
      kind: 'wordcloud';
      sessionId: string;
      prompt?: string;
      showPromptToStudents?: boolean;
      allowMultipleAnswers?: boolean;
      hasSubmitted?: boolean;
    }
  | {
      kind: 'poll';
      sessionId: string;
      prompt?: string;
      options: string[];
      hasSubmitted?: boolean;
    }
  | {
      kind: 'bible';
      sessionId: string;
      reference: string;
      translationName: string;
      text: string;
      versesJson?: string | null;
    };

export function StudentCanvasActivities() {
  const [word, setWord] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { session, error: sessionError } = useLtiClientSession();
  const submitCanvasWordCloudAnswer = useMutation(api.functions.canvas.submitCanvasWordCloudAnswer);
  const submitCanvasPollAnswer = useMutation(api.functions.canvas.submitCanvasPollAnswer);
  const activity = useQuery(
    api.functions.canvas.getCanvasActiveInteractive,
    session
      ? {
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          tick,
        }
      : 'skip'
  ) as ActiveActivity | null | undefined;
  const activityKey = useMemo(() => activity ? `${activity.kind}:${activity.sessionId}` : 'none', [activity]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setWord('');
    setMessage(null);
    setError(null);
    setSubmitting(false);
  }, [activityKey]);

  async function submit(body: Record<string, unknown>) {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      if (!session) throw new Error('Canvas client session is not ready');
      if (body.kind === 'wordcloud') {
        await submitCanvasWordCloudAnswer({
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          sessionId: body.sessionId as Id<'wordCloudSessions'>,
          text: String(body.text ?? ''),
        });
      } else if (body.kind === 'poll') {
        await submitCanvasPollAnswer({
          sectionId: session.sectionId as Id<'sections'>,
          canvasSessionToken: session.clientToken,
          sessionId: body.sessionId as Id<'pollSessions'>,
          optionIdx: Number(body.optionIdx),
        });
      }
      setMessage('Submitted!');
      setWord('');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to submit response');
    } finally {
      setSubmitting(false);
    }
  }

  if (!activity) {
    return (
      <Card className="relative overflow-hidden p-6">
        <div className="border-2 border-dashed rounded-xl p-6 text-center text-slate-600 dark:text-slate-300 border-slate-200 dark:border-neutral-700">
          <div className="font-medium mb-1">Activities</div>
          <div className="text-sm">Your instructors have not started any live activites yet...</div>
          <div className="mt-3 flex items-center justify-center gap-2 text-slate-400 dark:text-slate-500">
            <span className="inline-block w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 animate-pulse" />
            <span className="inline-block w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 animate-[pulse_1.2s_0.2s_ease-in-out_infinite]" />
            <span className="inline-block w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 animate-[pulse_1.2s_0.4s_ease-in-out_infinite]" />
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="relative overflow-hidden p-6">
      <div className="space-y-4">
        <div className="text-center">
          <div className="font-medium">
            {activity.kind === 'poll' ? 'Poll' : activity.kind === 'bible' ? 'Bible Passage' : 'Word Cloud'}
          </div>
          {activity.kind === 'bible' ? (
            <div className="text-slate-600 dark:text-slate-300 text-sm mt-1">{activity.reference} ({activity.translationName})</div>
          ) : activity.kind === 'poll' || activity.showPromptToStudents ? (
            <div className="text-slate-600 dark:text-slate-300 text-sm mt-1">{activity.prompt}</div>
          ) : null}
        </div>

        {activity.kind === 'bible' ? (
          <BiblePassageText activity={activity} />
        ) : activity.kind === 'wordcloud' ? (
          <div className="space-y-3">
            {activity.hasSubmitted && !activity.allowMultipleAnswers ? (
              <div className="text-center text-sm text-slate-600 dark:text-slate-300">Response submitted.</div>
            ) : (
              <>
                <TextInput aria-label="Word cloud response" value={word} maxLength={25} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setWord(event.target.value)} placeholder="Type your word..." />
                <Button className="w-full" disabled={submitting || !word.trim()} onClick={() => submit({ action: 'submit', kind: 'wordcloud', sessionId: activity.sessionId, text: word })}>
                  {submitting ? 'Submitting...' : 'Submit'}
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {activity.options.map((option, index) => (
              <Button
                key={index}
                variant="ghost"
                className="w-full justify-start"
                disabled={submitting || activity.hasSubmitted}
                onClick={() => submit({ action: 'submit', kind: 'poll', sessionId: activity.sessionId, optionIdx: index })}
              >
                {option}
              </Button>
            ))}
            {activity.hasSubmitted ? <div className="text-center text-sm text-slate-600 dark:text-slate-300">Vote submitted.</div> : null}
          </div>
        )}

        {activity.kind !== 'bible' && message ? <div className="text-green-700 bg-green-50 border border-green-200 rounded-lg p-3 dark:text-green-200 dark:bg-green-900/30 dark:border-green-800">{message}</div> : null}
        {error || sessionError ? <div className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 dark:text-red-200 dark:bg-red-900/30 dark:border-red-800">{error || sessionError}</div> : null}
      </div>
    </Card>
  );
}

function BiblePassageText({
  activity,
}: {
  activity: Extract<ActiveActivity, { kind: 'bible' }>;
}) {
  let verses: Array<{ verse?: number | string; text?: string }> | null = null;
  if (typeof activity.versesJson === 'string') {
    try {
      verses = JSON.parse(activity.versesJson) as Array<{ verse?: number | string; text?: string }>;
    } catch {
      verses = null;
    }
  }
  const paragraphs = !verses
    ? activity.text.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean)
    : [];

  return (
    <div className="space-y-3 text-neutral-900 dark:text-neutral-100 leading-relaxed">
      {verses && verses.length > 0 ? (
        verses.map((verse, index) => (
          <p key={`${verse.verse ?? index}`} className="whitespace-pre-wrap">
            {typeof verse.verse !== 'undefined' ? (
              <sup className="align-super text-xs text-neutral-500 mr-1">{String(verse.verse)}</sup>
            ) : null}
            {(verse.text || '').trim()}
          </p>
        ))
      ) : paragraphs.length > 0 ? (
        paragraphs.map((paragraph, index) => (
          <p key={index} className="whitespace-pre-wrap">{paragraph}</p>
        ))
      ) : (
        <p className="whitespace-pre-wrap">{activity.text}</p>
      )}
    </div>
  );
}
