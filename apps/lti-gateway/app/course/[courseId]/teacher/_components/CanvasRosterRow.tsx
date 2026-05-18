'use client';

import type { CanvasCourseStudent } from '../../../../_lib/course-data';

export function CanvasRosterRow({ student }: { student: CanvasCourseStudent }) {
  const fullName = `${student.firstName} ${student.lastName}`.trim() || student.email;

  return (
    <div className="p-3 border rounded-lg bg-white/50 dark:bg-neutral-900/50 border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="flex-1 min-w-0">
        <div className="font-medium truncate">{fullName}</div>
        <div className="text-sm text-slate-500 dark:text-slate-400 truncate">{student.email}</div>
      </div>
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Canvas</div>
    </div>
  );
}
