'use client';

import { useState } from 'react';
import { Button, Modal, TextInput } from '@flamelink/ui';

type ActivityKind = 'wordcloud' | 'poll' | 'bible';

const BIBLE_BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
  'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs',
  'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
  'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
  'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
  'Matthew', 'Mark', 'Luke', 'John', 'Acts',
  'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy',
  '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John',
  'Jude', 'Revelation',
];

const TRANSLATIONS = [
  { id: 'web', label: 'World English Bible (WEB)' },
  { id: 'webbe', label: 'World English Bible, British Edition (WEBBE)' },
  { id: 'oeb-us', label: 'Open English Bible (US)' },
  { id: 'oeb-cw', label: 'Open English Bible (Commonwealth)' },
  { id: 'kjv', label: 'King James Version (KJV)' },
  { id: 'asv', label: 'American Standard Version (ASV)' },
  { id: 'bbe', label: 'Bible in Basic English (BBE)' },
  { id: 'darby', label: 'Darby Bible' },
  { id: 'dra', label: 'Douay-Rheims 1899 American Edition' },
  { id: 'ylt', label: "Young's Literal Translation (YLT, NT only)" },
];

function sessionIdToString(value: unknown) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && '_id' in value) return String((value as { _id: unknown })._id);
  return String(value ?? '');
}

export function TeacherActivityDialogs({
  courseId,
  open,
  onClose,
}: {
  courseId: string;
  open: ActivityKind | null;
  onClose: () => void;
}) {
  const [wordPrompt, setWordPrompt] = useState('One word to describe how you feel');
  const [showPrompt, setShowPrompt] = useState(true);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [pollPrompt, setPollPrompt] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [bookQuery, setBookQuery] = useState('');
  const [selectedBook, setSelectedBook] = useState('');
  const [verseRange, setVerseRange] = useState('');
  const [translation, setTranslation] = useState('web');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedBookQuery = bookQuery.trim().toLowerCase();
  const bookMatches = normalizedBookQuery.length === 0
    ? BIBLE_BOOKS.slice(0, 8)
    : BIBLE_BOOKS.filter((book) => book.toLowerCase().includes(normalizedBookQuery)).slice(0, 8);
  const bibleReference = `${selectedBook || bookQuery}${verseRange ? ` ${verseRange}` : ''}`.trim();

  async function startActivity(kind: ActivityKind) {
    setWorking(true);
    setError(null);
    try {
      const body = (() => {
        if (kind === 'wordcloud') {
          return {
            action: 'start',
            kind,
            prompt: wordPrompt,
            showPromptToStudents: showPrompt,
            allowMultipleAnswers: allowMultiple,
          };
        }
        if (kind === 'bible') {
          return {
            action: 'start',
            kind,
            reference: bibleReference,
            translationId: translation,
          };
        }
        return {
          action: 'start',
          kind,
          prompt: pollPrompt,
          options: options.map((option) => option.trim()).filter(Boolean),
        };
      })();
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to start activity');
      const sessionId = sessionIdToString(payload.sessionId);
      onClose();
      window.location.href = `/course/${encodeURIComponent(courseId)}/teacher/${kind}/${encodeURIComponent(sessionId)}`;
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start activity');
    } finally {
      setWorking(false);
    }
  }

  const visible = open !== null;

  return (
    <Modal open={visible} onClose={onClose}>
      <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 w-[90vw] max-w-md mx-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">
            {open === 'poll' ? 'Start Poll' : open === 'bible' ? 'Bible Passage' : 'Start Word Cloud'}
          </h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">x</button>
        </div>

        {open === 'wordcloud' ? (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Prompt</label>
              <TextInput value={wordPrompt} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setWordPrompt(event.target.value)} placeholder="Enter prompt" />
            </div>
            <div className="flex items-center justify-between">
              <span>Show prompt on student devices</span>
              <button onClick={() => setShowPrompt((value) => !value)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showPrompt ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={showPrompt} aria-label="Toggle show prompt">
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${showPrompt ? 'translate-x-5' : 'translate-x-1'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span>Allow multiple answers</span>
              <button onClick={() => setAllowMultiple((value) => !value)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${allowMultiple ? 'bg-blue-600' : 'bg-neutral-300 dark:bg-neutral-700'}`} aria-pressed={allowMultiple} aria-label="Toggle allow multiple answers">
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-neutral-200 transition ${allowMultiple ? 'translate-x-5' : 'translate-x-1'}`} />
              </button>
            </div>
          </div>
        ) : null}

        {open === 'poll' ? (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Prompt</label>
              <TextInput value={pollPrompt} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setPollPrompt(event.target.value)} placeholder="Type your prompt here..." />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Options</label>
              <div className="space-y-2">
                {options.map((option, index) => (
                  <TextInput
                    key={index}
                    value={option}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setOptions((previous) => previous.map((value, optionIndex) => optionIndex === index ? event.target.value : value))}
                    placeholder={`Option ${index + 1}`}
                  />
                ))}
                <TextInput
                  value=""
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                    const value = event.target.value;
                    if (!value) return;
                    setOptions((previous) => [...previous, value]);
                  }}
                  placeholder="Add another option..."
                />
              </div>
            </div>
          </div>
        ) : null}

        {open === 'bible' ? (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Book</label>
              <TextInput
                value={selectedBook || bookQuery}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                  setSelectedBook('');
                  setBookQuery(event.target.value);
                }}
                placeholder="Start typing (e.g. John)"
              />
              {bookMatches.length > 0 ? (
                <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
                  {bookMatches.map((book) => (
                    <button
                      key={book}
                      type="button"
                      className={`w-full text-left px-3 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800 ${selectedBook === book ? 'bg-neutral-100 dark:bg-neutral-800 font-medium' : ''}`}
                      onClick={() => {
                        setSelectedBook(book);
                        setBookQuery('');
                      }}
                    >
                      {book}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Verse or range</label>
              <TextInput value={verseRange} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setVerseRange(event.target.value)} placeholder="e.g. 3:16-18" />
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">You can enter a single verse, range, or multiple segments.</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Translation</label>
              <select
                value={translation}
                onChange={(event) => setTranslation(event.target.value)}
                className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm px-2 py-1.5 text-neutral-900 dark:text-neutral-100"
              >
                {TRANSLATIONS.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 text-sm text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded p-2">{error}</div>
        ) : null}

        <div className="flex justify-end gap-2 pt-6">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={
              working ||
              (open === 'wordcloud' && !wordPrompt.trim()) ||
              (open === 'poll' && (!pollPrompt.trim() || options.filter((option) => option.trim()).length < 2)) ||
              (open === 'bible' && (!selectedBook || !verseRange.trim()))
            }
            onClick={() => open && startActivity(open)}
          >
            {working ? 'Starting...' : open === 'poll' ? 'Start' : open === 'bible' ? 'Read Passage' : 'Continue'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
