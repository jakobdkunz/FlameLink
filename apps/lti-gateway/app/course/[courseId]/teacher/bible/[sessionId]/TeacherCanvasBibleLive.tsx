'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Modal, TextInput } from '@flamelink/ui';
import { HiOutlinePencilSquare } from 'react-icons/hi2';

type BibleSession = {
  _id: string;
  sectionId: string;
  reference: string;
  translationId: string;
  translationName: string;
  text: string;
  versesJson?: string | null;
};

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

function splitReference(reference: string) {
  const trimmed = reference.trim();
  const lastSpace = trimmed.lastIndexOf(' ');
  if (lastSpace <= 0) return { book: trimmed, range: '' };
  return { book: trimmed.slice(0, lastSpace), range: trimmed.slice(lastSpace + 1) };
}

function toChapterReference(reference: string) {
  const trimmed = reference.trim();
  const index = trimmed.indexOf(':');
  return index === -1 ? trimmed : trimmed.slice(0, index);
}

function externalBibleUrl(reference: string, translationId: string) {
  const params = new URLSearchParams();
  params.set('search', toChapterReference(reference));
  params.set('version', translationId.toLowerCase() === 'kjv' ? 'KJV' : 'WEB');
  return `https://www.biblegateway.com/passage/?${params.toString()}`;
}

export function TeacherCanvasBibleLive({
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
  const [session, setSession] = useState<BibleSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/activity?kind=bible&sessionId=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load Bible passage');
      setSession(payload);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load Bible passage');
    } finally {
      setLoading(false);
    }
  }, [courseId, sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const heartbeat = () => fetch(`/api/course/${encodeURIComponent(courseId)}/activity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'heartbeat', kind: 'bible', sessionId }),
    }).catch(() => undefined);
    void heartbeat();
    const id = window.setInterval(() => void heartbeat(), 10000);
    return () => window.clearInterval(id);
  }, [courseId, sessionId]);

  const verses = useMemo(() => {
    if (!session?.versesJson) return null;
    try {
      return JSON.parse(session.versesJson) as Array<{ verse?: number | string; text?: string }>;
    } catch {
      return null;
    }
  }, [session?.versesJson]);

  const paragraphs = useMemo(() => {
    if (!session || verses) return [];
    return session.text.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean);
  }, [session, verses]);

  if (loading && !session) {
    return (
      <div className="min-h-[calc(100vh-120px)] grid place-items-center">
        <Card className="p-6">Loading Bible passage...</Card>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-[calc(100vh-120px)] grid place-items-center">
        <Card className="p-6 max-w-md w-full text-center">
          <div className="font-medium mb-1">Bible Passage</div>
          <div className="text-sm text-neutral-600 dark:text-neutral-400">{error || 'This session is no longer active.'}</div>
          <Button className="mt-4" onClick={() => { window.location.href = `/course/${encodeURIComponent(courseId)}/teacher`; }}>Back</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="relative min-h-[calc(100vh-120px)]">
      <div className={`pointer-events-none fixed inset-0 ${gradient}`} style={{ opacity: 0.3 }} />
      <div className="pointer-events-none fixed inset-0 bg-white/35 dark:bg-neutral-950/60" />
      <div className="relative z-10 max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Button variant="ghost" className="bg-white/80 dark:bg-neutral-900/80" onClick={async () => {
            await fetch(`/api/course/${encodeURIComponent(courseId)}/activity`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'close', kind: 'bible', sessionId }),
            }).catch(() => undefined);
            window.location.href = `/course/${encodeURIComponent(courseId)}/teacher`;
          }}>← Back</Button>
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="flex-1 inline-flex flex-col items-center gap-1 px-3 py-1 rounded-lg hover:bg-white/70 dark:hover:bg-neutral-900/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 group"
            aria-label="Edit Bible passage"
          >
            <div className="text-sm text-neutral-700 dark:text-neutral-300 truncate max-w-xs">{courseTitle}</div>
            <div className="inline-flex items-center justify-center gap-2">
              <span className="text-2xl sm:text-3xl md:text-4xl font-semibold text-neutral-900 dark:text-neutral-50">{session.reference}</span>
              <HiOutlinePencilSquare className="h-5 w-5 text-neutral-400 group-hover:text-neutral-600 dark:text-neutral-500 dark:group-hover:text-neutral-300" />
            </div>
            <div className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{session.translationName}</div>
          </button>
          <div className="w-[96px]" />
        </div>
        <Card className="p-6 bg-white/90 dark:bg-neutral-950/90 border border-neutral-200/70 dark:border-neutral-800 shadow-soft">
          <div className="space-y-4 text-neutral-900 dark:text-neutral-100 leading-relaxed text-lg">
            {verses && verses.length > 0 ? (
              verses.map((verse, index) => (
                <p key={`${verse.verse ?? index}`} className="whitespace-pre-wrap">
                  {typeof verse.verse !== 'undefined' ? <sup className="align-super text-xs text-neutral-500 mr-1">{String(verse.verse)}</sup> : null}
                  {(verse.text || '').trim()}
                </p>
              ))
            ) : paragraphs.length > 0 ? (
              paragraphs.map((paragraph, index) => <p key={index} className="whitespace-pre-wrap">{paragraph}</p>)
            ) : (
              <p className="whitespace-pre-wrap">{session.text}</p>
            )}
          </div>
          <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-sm text-neutral-500 dark:text-neutral-400">
            <div>{session.reference} ({session.translationName})</div>
            <button
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
              onClick={() => window.open(externalBibleUrl(session.reference, session.translationId), '_blank', 'noopener,noreferrer')}
            >
              View full passage on Bible Gateway →
            </button>
          </div>
        </Card>
      </div>

      <CanvasBibleEditModal
        courseId={courseId}
        session={session}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={async () => {
          setEditOpen(false);
          await loadSession();
        }}
      />
    </div>
  );
}

function CanvasBibleEditModal({
  courseId,
  session,
  open,
  onClose,
  onSaved,
}: {
  courseId: string;
  session: BibleSession;
  open: boolean;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const initial = splitReference(session.reference);
  const [bookQuery, setBookQuery] = useState('');
  const [selectedBook, setSelectedBook] = useState(initial.book);
  const [verseRange, setVerseRange] = useState(initial.range);
  const [translation, setTranslation] = useState(session.translationId || 'web');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const next = splitReference(session.reference);
    setBookQuery('');
    setSelectedBook(next.book);
    setVerseRange(next.range);
    setTranslation(session.translationId || 'web');
    setError(null);
    setSaving(false);
  }, [open, session.reference, session.translationId]);

  const normalized = bookQuery.trim().toLowerCase();
  const matches = normalized.length === 0
    ? BIBLE_BOOKS.slice(0, 8)
    : BIBLE_BOOKS.filter((book) => book.toLowerCase().includes(normalized)).slice(0, 8);
  const reference = `${selectedBook || bookQuery}${verseRange ? ` ${verseRange}` : ''}`.trim();

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/course/${encodeURIComponent(courseId)}/activity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          kind: 'bible',
          sessionId: session._id,
          reference,
          translationId: translation,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to update Bible passage');
      await onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to update Bible passage');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-lg p-6 w-[90vw] max-w-md mx-4">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold">Bible Passage</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300" aria-label="Close">x</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">Book</label>
            <TextInput
              value={selectedBook || bookQuery}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                setSelectedBook('');
                setBookQuery(event.target.value);
              }}
              placeholder="Start typing (e.g. John)"
            />
            {matches.length > 0 ? (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
                {matches.map((book) => (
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
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">Verse or range</label>
            <TextInput value={verseRange} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setVerseRange(event.target.value)} placeholder="e.g. 3:16-18" />
          </div>
          <div>
            <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">Translation</label>
            <select
              value={translation}
              onChange={(event) => setTranslation(event.target.value)}
              className="w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm px-2 py-1.5 text-neutral-900 dark:text-neutral-100"
            >
              {TRANSLATIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>
          {error ? <div className="text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded p-2">{error}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button disabled={saving || !selectedBook || !verseRange.trim()} onClick={save}>{saving ? 'Saving...' : 'Read Passage'}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
