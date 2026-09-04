import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import AttendancePage from '../src/AttendancePage';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('convex/react', () => ({ useQuery: query }));
vi.mock('../src/adapters/next-navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@flamelink/convex-client', () => ({ api: { functions: {
  auth: { getCurrentUser: 'user' }, history: { getStudentHistory: 'history' }, sections: { getDetailsByIds: 'details' },
} } }));
vi.mock('@flamelink/ui', () => ({ Skeleton: () => <span>Loading</span> }));
beforeEach(() => query.mockReset());

it.each([false, true])('uses the selected course pagination flag (%s), not other courses', (hasMore) => {
  query.mockImplementation((name: string) => ({
    user: { _id: 'student', role: 'STUDENT' },
    history: {
      sections: [{ id: 'course', title: 'MATH350 - Discrete Math' }],
      days: [{ date: '2026-09-03' }], totalDays: 30, totals: [],
      records: [{ sectionId: 'course', byDate: {}, hasMore }],
    },
    details: [],
  })[name]);
  const html = renderToStaticMarkup(<AttendancePage selectedCourse="course" />);
  expect(html.includes('Show More')).toBe(hasMore);
});

it('shows course summaries with absence counts and recent status labels', () => {
  query.mockImplementation((name: string) => ({
    user: { _id: 'student', role: 'STUDENT' },
    history: { sections: [{ id: 'course', title: 'Data Structures' }], days: [{ date: '2026-09-03' }], records: [{ sectionId: 'course', byDate: { '2026-09-03': { status: 'PRESENT' } } }], totals: [{ sectionId: 'course', total: 2 }], totalDays: 1 },
    details: [{ id: 'course', permittedAbsences: 5, gradient: 'gradient-2', teacher: { email: 'teacher@example.com' } }],
  })[name]);
  const html = renderToStaticMarkup(<AttendancePage />);
  expect(html).toContain('Data Structures');
  expect(html).toContain('of 5 absences used');
  expect(html).toContain('2026-09-03: Present');
  expect(html).not.toContain('<table');
  const restored = renderToStaticMarkup(<AttendancePage selectedCourse="course" />);
  expect(restored).toContain('All courses');
  expect(restored).toContain('Email instructor');
  expect(restored).not.toContain('Your courses, at a glance.');
});

it('does not request student history for an instructor account', () => {
  query.mockImplementation((name: string) => name === 'user' ? { role: 'TEACHER' } : undefined);
  expect(renderToStaticMarkup(<AttendancePage />)).toContain('student accounts');
  expect(query).toHaveBeenCalledWith('history', 'skip');
});
