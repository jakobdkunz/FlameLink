'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';

type FocusHelpTooltipProps = {
  text: string;
  className: string;
};

export function FocusHelpTooltip({ text, className }: FocusHelpTooltipProps) {
  const [position, setPosition] = React.useState<{ left: number; top: number; above: boolean } | null>(null);
  const pointerFocus = React.useRef(false);

  function showOnKeyboardFocus(element: HTMLElement) {
    if (pointerFocus.current || !element.matches(':focus-visible')) {
      pointerFocus.current = false;
      return;
    }
    const rect = element.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - 120), Math.max(8, window.innerWidth - 248));
    const above = rect.top >= 80;
    const top = above ? rect.top - 8 : rect.bottom + 8;
    setPosition({ left, top, above });
  }

  return (
    <>
      <span
        role="note"
        tabIndex={0}
        data-keyboard-tooltip-open={position ? 'true' : undefined}
        aria-label={text}
        title={text}
        className={`${className} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500`}
        onFocus={(event) => showOnKeyboardFocus(event.currentTarget)}
        onBlur={() => { pointerFocus.current = false; setPosition(null); }}
        onPointerDown={() => { pointerFocus.current = true; setPosition(null); }}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setPosition(null); } }}
      >
        ?
      </span>
      {position && createPortal(
        <span
          aria-hidden="true"
          className="pointer-events-none fixed z-[1100] w-60 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: position.left, top: position.top, transform: position.above ? 'translateY(-100%)' : undefined }}
        >
          {text}
        </span>,
        document.body
      )}
    </>
  );
}
