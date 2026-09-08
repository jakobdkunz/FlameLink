import { flushSync } from 'react-dom';

let current: ViewTransition | undefined;
let revision = 0;

export function transitionAttendanceRoute(from: string, to: string, update: () => void) {
  const isHistory = (path: string) => path.split('?')[0] === '/my-attendance';
  const isCourse = (path: string) => new URLSearchParams(path.split('?')[1]).has('course');
  const animate = isHistory(from) && isHistory(to) && isCourse(from) !== isCourse(to);
  const request = ++revision;
  current?.skipTransition();
  if (!animate || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    delete document.documentElement.dataset.attendanceTransition;
    update();
    return;
  }
  document.documentElement.dataset.attendanceTransition = isCourse(to) ? 'forward' : 'back';
  const transition = document.startViewTransition(() => flushSync(update));
  current = transition;
  void transition.ready.catch(() => undefined);
  void transition.finished.catch(() => undefined).then(() => {
    if (request === revision) {
      delete document.documentElement.dataset.attendanceTransition;
      current = undefined;
    }
  });
}
