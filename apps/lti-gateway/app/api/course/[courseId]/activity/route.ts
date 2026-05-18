import { NextResponse } from 'next/server';
import { api, createConvexHttpClient } from '../../../../_lib/convex';
import { readCourseSession } from '../../../_lib/course-session';

type RouteContext = {
  params: {
    courseId: string;
  };
};

const BIBLE_API_BASE = 'https://bible-api.com';

const TRANSLATIONS = [
  { id: 'web', name: 'World English Bible (WEB)' },
  { id: 'webbe', name: 'World English Bible, British Edition (WEBBE)' },
  { id: 'oeb-us', name: 'Open English Bible (US)' },
  { id: 'oeb-cw', name: 'Open English Bible (Commonwealth)' },
  { id: 'kjv', name: 'King James Version (KJV)' },
  { id: 'asv', name: 'American Standard Version (ASV)' },
  { id: 'bbe', name: 'Bible in Basic English (BBE)' },
  { id: 'darby', name: 'Darby Bible' },
  { id: 'dra', name: 'Douay-Rheims 1899 American Edition' },
  { id: 'ylt', name: "Young's Literal Translation (NT only)" },
];

function resolveTranslation(id: unknown) {
  const lower = String(id ?? '').toLowerCase();
  return TRANSLATIONS.find((translation) => translation.id === lower) ?? TRANSLATIONS[0];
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

export async function GET(request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind');
  const sessionId = url.searchParams.get('sessionId');
  const convex = createConvexHttpClient();

  try {
    if (resolved.session.role === 'student') {
      const activity = await convex.query((api as any).functions.canvas.getCanvasActiveInteractive, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        tick: Date.now(),
      });
      return NextResponse.json(activity ?? null);
    }

    if (kind === 'wordcloud' && sessionId) {
      const results = await convex.query((api as any).functions.canvas.getCanvasWordCloudResults, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId,
      });
      return NextResponse.json(results);
    }

    if (kind === 'poll' && sessionId) {
      const results = await convex.query((api as any).functions.canvas.getCanvasPollResults, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId,
      });
      return NextResponse.json(results);
    }

    if (kind === 'bible' && sessionId) {
      const session = await convex.query((api as any).functions.canvas.getCanvasBibleSession, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId,
      });
      return NextResponse.json(session);
    }

    return NextResponse.json({ error: 'Activity kind is required' }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to load activity' },
      { status: 400 }
    );
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const resolved = await readCourseSession(params.courseId);
  if ('error' in resolved) return resolved.error;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const action = String(body.action ?? '');
  const kind = String(body.kind ?? '');
  const convex = createConvexHttpClient();

  try {
    if (action === 'start' && resolved.session.role !== 'teacher') {
      return NextResponse.json({ error: 'Only instructors can start activities' }, { status: 403 });
    }

    if (action === 'submit' && resolved.session.role !== 'student') {
      return NextResponse.json({ error: 'Only students can submit activities' }, { status: 403 });
    }

    if (action === 'start' && kind === 'wordcloud') {
      const sessionId = await convex.mutation((api as any).functions.canvas.startCanvasWordCloud, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        prompt: String(body.prompt ?? ''),
        showPromptToStudents: body.showPromptToStudents !== false,
        allowMultipleAnswers: body.allowMultipleAnswers === true,
      });
      return NextResponse.json({ sessionId });
    }

    if (action === 'start' && kind === 'poll') {
      const sessionId = await convex.mutation((api as any).functions.canvas.startCanvasPoll, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        prompt: String(body.prompt ?? ''),
        options: Array.isArray(body.options) ? body.options.map(String) : [],
        showResults: body.showResults !== false,
      });
      return NextResponse.json({ sessionId });
    }

    if (action === 'start' && kind === 'bible') {
      const reference = String(body.reference ?? body.bookAndRange ?? '').trim();
      const translation = resolveTranslation(body.translationId);
      const passage = await fetchBiblePassage(reference, translation.id);
      const sessionId = await convex.mutation((api as any).functions.canvas.startCanvasBiblePassage, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        reference,
        translationId: translation.id,
        translationName: translation.name,
        text: passage.text,
        versesJson: passage.versesJson,
      });
      return NextResponse.json({ sessionId });
    }

    if (action === 'update' && kind === 'bible' && resolved.session.role === 'teacher') {
      const reference = String(body.reference ?? body.bookAndRange ?? '').trim();
      const translation = resolveTranslation(body.translationId);
      const passage = await fetchBiblePassage(reference, translation.id);
      const sessionId = await convex.mutation((api as any).functions.canvas.updateCanvasBiblePassage, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId: String(body.sessionId ?? ''),
        reference,
        translationId: translation.id,
        translationName: translation.name,
        text: passage.text,
        versesJson: passage.versesJson,
      });
      return NextResponse.json({ sessionId });
    }

    if (action === 'submit' && kind === 'wordcloud') {
      const answerId = await convex.mutation((api as any).functions.canvas.submitCanvasWordCloudAnswer, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId: String(body.sessionId ?? ''),
        text: String(body.text ?? ''),
      });
      return NextResponse.json({ ok: true, answerId });
    }

    if (action === 'submit' && kind === 'poll') {
      const answerId = await convex.mutation((api as any).functions.canvas.submitCanvasPollAnswer, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId: String(body.sessionId ?? ''),
        optionIdx: Number(body.optionIdx),
      });
      return NextResponse.json({ ok: true, answerId });
    }

    if (action === 'heartbeat' && resolved.session.role === 'teacher') {
      const result = await convex.mutation((api as any).functions.canvas.heartbeatCanvasActivity, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        kind,
        sessionId: String(body.sessionId ?? ''),
      });
      return NextResponse.json(result);
    }

    if (action === 'close' && resolved.session.role === 'teacher') {
      const result = await convex.mutation((api as any).functions.canvas.closeCanvasActivity, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        kind,
        sessionId: String(body.sessionId ?? ''),
      });
      return NextResponse.json(result);
    }

    if (action === 'toggle-results' && resolved.session.role === 'teacher' && kind === 'poll') {
      const result = await convex.mutation((api as any).functions.canvas.toggleCanvasPollResults, {
        sectionId: resolved.sectionId,
        gatewaySessionToken: resolved.gatewaySessionToken,
        sessionId: String(body.sessionId ?? ''),
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: 'Unsupported activity action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update activity' },
      { status: 400 }
    );
  }
}
