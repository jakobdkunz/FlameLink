import { NextResponse } from 'next/server';
import { api, createConvexHttpClient, type Id } from '../../../../_lib/convex';
import { BIBLE_TRANSLATIONS } from '../../../../_lib/bible-options';
import { readCourseSession } from '../../../_lib/course-session';
import { requireSameOrigin } from '../../../_lib/csrf';

type RouteContext = {
  params: {
    courseId: string;
  };
};

const BIBLE_API_BASE = 'https://bible-api.com';

function resolveTranslation(id: unknown) {
  const lower = String(id ?? '').toLowerCase();
  return BIBLE_TRANSLATIONS.find((translation) => translation.id === lower) ?? BIBLE_TRANSLATIONS[0];
}

async function fetchBiblePassage(reference: string, translationId: string) {
  const trimmed = reference.trim();
  if (!trimmed) throw new Error('Reference is required');
  if (trimmed.length > 80) throw new Error('Reference is too long');

  const url = new URL(`${BIBLE_API_BASE}/${encodeURIComponent(trimmed)}`);
  if (translationId && translationId !== 'web') {
    url.searchParams.set('translation', translationId);
  }

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error('Unable to fetch passage. Please check the reference and try again.');
  }

  const payload = await response.json() as {
    text?: string;
    verses?: Array<{ verse?: number; text?: string }>;
  };
  const text = typeof payload.text === 'string' && payload.text.trim()
    ? payload.text.trim()
    : (payload.verses ?? []).map((verse) => verse.text?.trim()).filter(Boolean).join(' ');
  if (!text) throw new Error('No text returned for that passage. Try a different reference.');

  return {
    text,
    versesJson: Array.isArray(payload.verses) && payload.verses.length > 0 ? JSON.stringify(payload.verses) : undefined,
  };
}

export async function POST(request: Request, { params }: RouteContext) {
  const csrfError = requireSameOrigin(request);
  if (csrfError) return csrfError;

  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;
  if (resolved.session.role !== 'teacher') {
    return NextResponse.json({ error: 'Only instructors can manage Bible passages' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const action = String(body.action ?? '');
  const kind = String(body.kind ?? '');
  if (kind !== 'bible' || (action !== 'start' && action !== 'update')) {
    return NextResponse.json({ error: 'Unsupported activity action' }, { status: 400 });
  }

  try {
    const reference = String(body.reference ?? body.bookAndRange ?? '').trim();
    const translation = resolveTranslation(body.translationId);
    const passage = await fetchBiblePassage(reference, translation.id);
    const convex = createConvexHttpClient();

    if (action === 'start') {
      const sessionId = await convex.mutation(api.functions.canvas.startCanvasBiblePassage, {
        sectionId: resolved.sectionId,
        canvasSessionToken: resolved.gatewaySessionToken,
        reference,
        translationId: translation.id,
        translationName: translation.name,
        text: passage.text,
        versesJson: passage.versesJson,
      });
      return NextResponse.json({ sessionId });
    }

    const sessionId = await convex.mutation(api.functions.canvas.updateCanvasBiblePassage, {
      sectionId: resolved.sectionId,
      canvasSessionToken: resolved.gatewaySessionToken,
      sessionId: String(body.sessionId ?? '') as Id<'biblePassageSessions'>,
      reference,
      translationId: translation.id,
      translationName: translation.name,
      text: passage.text,
      versesJson: passage.versesJson,
    });
    return NextResponse.json({ sessionId });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update Bible passage' },
      { status: 400 }
    );
  }
}
