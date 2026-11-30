"use client";
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Modal, Button, TextInput } from '@flamelink/ui';
import { useMutation } from 'convex/react';
import { api } from '@flamelink/convex-client';
import type { Id } from '@flamelink/convex-client';

export default function WordCloudStartModal({ open, onClose, sectionId, demoUserEmail }: { open: boolean; onClose: () => void; sectionId: Id<'sections'> | null; demoUserEmail?: string }) {
  const router = useRouter();
  const isDemoMode = (process.env.NEXT_PUBLIC_DEMO_MODE ?? "false") === "true";
  const demoArgs = isDemoMode && demoUserEmail ? { demoUserEmail } : {};
  const [prompt, setPrompt] = useState('One word to describe how you feel');
  const [showPrompt, setShowPrompt] = useState(true);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startWordCloud = useMutation(api.functions.wordcloud.startWordCloud);
  const visible = open && !!sectionId;

  function hasId(v: unknown): v is { _id: string } {
    return typeof v === 'object' && v !== null && typeof (v as Record<string, unknown>)._id === 'string';
  }

  return (
    <Modal open={visible} onClose={onClose} ariaLabel="Start word cloud" returnFocusId={sectionId ? `activities-${sectionId}` : undefined}>
      <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 w-[90vw] max-w-md mx-4">
        <div className="flex items-center justify-between mb-4">
          <div className="inline-flex items-center gap-2 text-lg font-semibold">Start Word Cloud</div>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label htmlFor="wordcloud-modal-prompt" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Prompt</label>
            <TextInput id="wordcloud-modal-prompt" value={prompt} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPrompt(e.target.value)} placeholder="Enter prompt" />
          </div>
          <div className="flex items-center justify-between">
            <span>Show prompt on student devices</span>
            <button onClick={() => setShowPrompt(v => !v)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showPrompt ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={showPrompt} aria-label="Toggle show prompt">
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${showPrompt ? 'translate-x-5' : 'translate-x-1'}`} />
            </button>
          </div>
          <div className="flex items-center justify-between">
            <span>Allow multiple answers</span>
            <button onClick={() => setAllowMultiple(v => !v)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${allowMultiple ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={allowMultiple} aria-label="Toggle allow multiple answers">
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${allowMultiple ? 'translate-x-5' : 'translate-x-1'}`} />
            </button>
          </div>
          {error && (
            <div className="text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded p-2">{error}</div>
          )}
          <div className="pt-2">
            <Button onClick={async () => {
              if (!sectionId) return;
              if (!prompt.trim()) { setError('Please enter a prompt.'); return; }
              try {
                setWorking(true);
                setError(null);
                const sessionId = await startWordCloud({ sectionId, prompt, showPromptToStudents: showPrompt, allowMultipleAnswers: allowMultiple, ...demoArgs });
                onClose();
                const idStr = hasId(sessionId) ? sessionId._id : String(sessionId);
                setTimeout(() => router.push(`/wordcloud/live/${idStr}`), 120);
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : 'Failed to start word cloud. Please try again.');
              } finally {
                setWorking(false);
              }
            }} className="w-full inline-flex items-center justify-center gap-2" disabled={working}>
              {working ? 'Starting…' : 'Continue'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
