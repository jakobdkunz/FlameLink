import type { ReactNode } from 'react';

export function FlameLinkErrorScreen({
  product,
  title,
  message,
  details,
  actions,
  fullPage = true,
}: {
  product: string;
  title: string;
  message: string;
  details?: string | null;
  actions?: ReactNode;
  fullPage?: boolean;
}) {
  return (
    <main className={`${fullPage ? 'min-h-dvh' : 'min-h-[55vh]'} bg-slate-50 px-5 py-10 text-slate-950 dark:bg-neutral-950 dark:text-white sm:px-8 sm:py-12`}>
      <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft dark:border-neutral-800 dark:bg-neutral-900">
        <div className="h-1.5 bg-gradient-to-r from-orange-500 via-red-500 to-amber-400" />
        <div className="p-6 sm:p-8">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <span aria-hidden="true">🔥</span>
            <span>FlameLink</span>
            <span className="font-medium text-green-600 dark:text-green-400">{product}</span>
          </div>

          <h1 className="mt-8 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-300 sm:text-base">{message}</p>

          {actions ? <div className="mt-6 flex flex-wrap gap-3">{actions}</div> : null}

          {details ? (
            <details className="mt-8 rounded-xl border border-slate-200 bg-slate-50 dark:border-neutral-700 dark:bg-neutral-950/60">
              <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                Technical details
              </summary>
              <div className="border-t border-slate-200 p-4 dark:border-neutral-700">
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-5 text-slate-700 dark:text-slate-300">{details}</pre>
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </main>
  );
}
