import { afterEach, expect, it, vi } from 'vitest';
import { transitionAttendanceRoute } from '../src/route-transition';
vi.mock('react-dom', () => ({ flushSync: (update: () => void) => update() }));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['/my-attendance', '/my-attendance?course=one', 'forward'],
  ['/my-attendance?course=one', '/my-attendance', 'back'],
])('animates %s to %s', async (from, to, direction) => {
  const dataset: Record<string, string> = {};
  const update = vi.fn();
  const start = vi.fn((callback: () => void) => {
    callback();
    return { ready: Promise.resolve(), finished: Promise.resolve(), skipTransition: vi.fn() };
  });
  vi.stubGlobal('document', { documentElement: { dataset }, startViewTransition: start });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  transitionAttendanceRoute(from, to, update);
  expect(dataset.attendanceTransition).toBe(direction);
  expect(update).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(dataset.attendanceTransition).toBeUndefined());
});

it('updates immediately with Reduce Motion enabled', () => {
  const start = vi.fn();
  const update = vi.fn();
  vi.stubGlobal('document', { documentElement: { dataset: {} }, startViewTransition: start });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  transitionAttendanceRoute('/my-attendance', '/my-attendance?course=one', update);
  expect(start).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledOnce();
});
