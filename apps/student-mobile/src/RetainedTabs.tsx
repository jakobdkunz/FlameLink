import { useEffect, useState, type ReactNode } from 'react';

export function RetainedTabs({ active, pages }: {
  active: string;
  pages: { path: string; content: ReactNode }[];
}) {
  const [visited, setVisited] = useState(() => new Set([active]));
  useEffect(() => {
    setVisited((previous) => previous.has(active) ? previous : new Set([...previous, active]));
  }, [active]);

  return (
    <div className="relative z-0 min-h-0 flex-1">
      {pages.filter(({ path }) => path === active || visited.has(path)).map(({ path, content }) => (
        <main key={path} aria-hidden={path !== active || undefined}
          ref={(element) => { element?.toggleAttribute('inert', path !== active); }}
          className="mobile-safe-main absolute inset-0 overflow-y-auto overscroll-y-contain"
          // Keep dimensions stable so hidden attendance grids do not recalculate columns.
          style={{ visibility: path === active ? 'visible' : 'hidden' }}>
          <div className="mx-auto max-w-6xl px-4 pb-6 pt-6 sm:px-6 sm:pb-8 sm:pt-8">{content}</div>
        </main>
      ))}
    </div>
  );
}
