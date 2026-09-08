import * as React from '../apps/teacher-web/node_modules/react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { getFunctionName } from 'convex/server';

const state = vi.hoisted(() => ({ ready: false, totalStudents: 700, query: vi.fn() }));
const students = Array.from({ length: 25 }, (_, i) => ({ id: `student${i}`, firstName: 'Student', lastName: String(i), email: `student${i}@test.com` }));
const section = { status: 'ok', section: { title: 'Course' } };
const roster = { students, totalStudents: 700 };
const responses = new Map<string, object>();
const requests = new Set<string>();
vi.mock('../apps/teacher-web/node_modules/next/navigation.js', () => ({ useParams: () => ({ id: 'course' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../apps/teacher-web/node_modules/@workos-inc/authkit-nextjs/dist/esm/components/index.js', () => ({ useAuth: () => ({ user: { id: 'teacher' }, loading: false }) }));
vi.mock('convex/react', () => ({
  useMutation: () => vi.fn(), useConvex: () => ({ query: state.query }), useQueries: () => ({}),
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: Record<string, unknown> | 'skip') => {
    if (args === 'skip') return undefined;
    switch (getFunctionName(ref)) {
      case 'functions/sections:getAccessStatus': return section;
      case 'functions/history:getSectionHistoryRosterIndex': return roster;
      case 'functions/history:getSectionHistory':
        requests.add(JSON.stringify(args));
        if (!state.ready) return undefined;
        const key = JSON.stringify(args);
        const limit = Number(args.limit);
        const offset = Number(args.offset);
        if (!responses.has(key)) responses.set(key, {
          students, totalStudents: state.totalStudents, totalDays: 100, records: [], offset: args.latest ? 100 - limit : offset,
          days: Array.from({ length: limit }, (_, i) => ({ id: `day${offset + i}`, date: '2026-09-01' })),
        });
        return responses.get(key);
    }
  },
}));
vi.mock('../packages/ui/src/index.ts', async () => {
  const { createElement } = await import('../apps/teacher-web/node_modules/react');
  return {
    Button: (p: React.ComponentProps<'button'>) => createElement('button', p), Card: (p: React.ComponentProps<'div'>) => createElement('div', p),
    Badge: (p: React.ComponentProps<'span'>) => createElement('span', p), Skeleton: () => null,
    AttendanceHistorySkeleton: () => null,
    Modal: (p: React.ComponentProps<'div'> & { open: boolean }) => p.open ? createElement('div', p) : null,
  };
});
vi.mock('../apps/teacher-web/app/modify/[id]/_components/SectionHeader', () => ({ SectionHeader: () => null }));
import Page from '../apps/teacher-web/app/history/[id]/page';

let renderer: ReactTestRenderer;
afterEach(async () => { await act(async () => renderer?.unmount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('requests only the measured latest window initially, and retains columns during pagination', async () => {
  state.ready = false;
  state.totalStudents = 700;
  responses.clear();
  requests.clear();
  vi.useFakeTimers();
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { innerWidth: 1400, addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout, clearTimeout });
  await act(async () => {
    renderer = create(React.createElement(Page), { createNodeMock: () => ({ getBoundingClientRect: () => ({ width: 1400 }), clientWidth: 1400 }) });
  });
  expect([...requests].map(key => JSON.parse(key))).toEqual([expect.objectContaining({ latest: true, offset: 0, limit: 10 })]);
  state.ready = true;
  await act(async () => renderer.update(React.createElement(Page)));
  expect(requests.size).toBe(1);
  const spacerWidth = () => renderer.root.findByType('colgroup').findAllByType('col')[1].props.style.width;
  expect(renderer.root.findByType('tbody').findAllByType('tr')).toHaveLength(25);
  expect(spacerWidth()).toBeLessThan(120);
  expect(JSON.stringify(renderer.toJSON())).toContain('700');
  state.ready = false;
  await act(async () => renderer.root.findAllByType('button').find(button => button.findAllByType('span').some(span => span.props.children === 'Previous'))!.props.onClick());
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(spacerWidth()).toBeLessThan(120);
  state.ready = true;
  await act(async () => renderer.update(React.createElement(Page)));
  expect(spacerWidth()).toBeLessThan(120);
  expect(renderer.root.findByType('tbody').findAllByType('tr')).toHaveLength(25);
});

it.each([false, true])('fetches only student 26 and ignores stale results after a search change (%s)', async changeSearch => {
  state.ready = true;
  state.totalStudents = 26;
  responses.clear();
  requests.clear();
  state.query.mockReset();
  let finish!: (result: object) => void;
  state.query.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  vi.useFakeTimers();
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { innerWidth: 1400, addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout, clearTimeout });
  await act(async () => {
    renderer = create(React.createElement(Page), { createNodeMock: () => ({ getBoundingClientRect: () => ({ width: 1400 }), clientWidth: 1400 }) });
  });
  const button = renderer.root.findAllByType('button').find(button => React.Children.toArray(button.props.children).includes('Show More Students'))!;
  await act(async () => { void button.props.onClick(); void button.props.onClick(); });
  expect(state.query).toHaveBeenCalledTimes(1);
  expect(state.query.mock.calls[0][1]).toMatchObject({ studentOffset: 25, studentLimit: 25, offset: 90, latest: false });
  expect(renderer.root.findByType('tbody').findAllByType('tr')).toHaveLength(25);
  expect(JSON.stringify(renderer.toJSON())).toContain('Loading Students...');
  if (changeSearch) await act(async () => renderer.root.findByType('input').props.onChange({ target: { value: 'unmatched' } }));
  await act(async () => finish({ students: [{ id: 'last', firstName: 'Last', lastName: 'Student', email: 'last@test.com' }], records: [], totalStudents: 26 }));
  if (changeSearch) {
    expect(JSON.stringify(renderer.toJSON())).not.toContain('last@test.com');
  } else {
    expect(renderer.root.findByType('tbody').findAllByType('tr')).toHaveLength(26);
    expect(JSON.stringify(renderer.toJSON())).not.toContain('Show More Students');
    expect(requests.size).toBe(1); // No cumulative 50-student subscription after merging.
  }
});
