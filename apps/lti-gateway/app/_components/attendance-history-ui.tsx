'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@flamelink/ui';
import { HiOutlineInformationCircle } from 'react-icons/hi2';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'EXCUSED' | 'NOT_JOINED' | 'BLANK';

export function formatDateMDY(dateStr: string) {
  const [year, month, day] = dateStr.split('-').map((part) => parseInt(part, 10));
  return `${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}/${year}`;
}

export function formatDateObjectMDY(date: Date) {
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
}

export function AttendanceStatusBadge({
  status,
  isManual,
}: {
  status: AttendanceStatus;
  isManual?: boolean;
}) {
  const marker = isManual ? '*' : '';
  switch (status) {
    case 'PRESENT':
      return <Badge tone="green">P{marker}</Badge>;
    case 'ABSENT':
      return <Badge tone="red">A{marker}</Badge>;
    case 'EXCUSED':
      return <Badge tone="yellow">E{marker}</Badge>;
    case 'NOT_JOINED':
      return <Badge tone="gray">NE{marker}</Badge>;
    default:
      return <span className="text-slate-400">-{marker}</span>;
  }
}

export function TooltipOverlay({
  visible,
  text,
  anchorX,
  anchorY,
}: {
  visible: boolean;
  text: string;
  anchorX: number;
  anchorY: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: anchorX, top: anchorY });

  useLayoutEffect(() => {
    if (!visible) return;
    const element = ref.current;
    if (!element) return;
    const margin = 8;
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const left = Math.min(window.innerWidth - margin - width, Math.max(margin, anchorX - width / 2));
    let top = anchorY - margin - height;
    if (top < margin) top = anchorY + margin;
    setPosition({ left, top });
  }, [visible, anchorX, anchorY]);

  if (!visible) return null;

  return createPortal(
    <div
      ref={ref}
      style={{ position: 'fixed', left: position.left, top: position.top, zIndex: 9999, maxWidth: 'calc(100vw - 16px)' }}
      className="pointer-events-none px-3 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg"
    >
      {text}
    </div>,
    document.body
  );
}

export function InfoTooltip({ text }: { text: string }) {
  const [tooltip, setTooltip] = useState({ visible: false, anchorX: 0, anchorY: 0 });

  function showTooltip(rect: DOMRect) {
    setTooltip({ visible: true, anchorX: rect.left + rect.width / 2, anchorY: rect.top });
  }

  function hideTooltip() {
    setTooltip((current) => ({ ...current, visible: false }));
  }

  return (
    <>
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-500 dark:hover:text-slate-200"
        aria-label={text}
        onMouseEnter={(event) => showTooltip(event.currentTarget.getBoundingClientRect())}
        onMouseLeave={hideTooltip}
        onFocus={(event) => showTooltip(event.currentTarget.getBoundingClientRect())}
        onBlur={hideTooltip}
        onTouchStart={(event) => showTooltip(event.currentTarget.getBoundingClientRect())}
        onTouchEnd={hideTooltip}
      >
        <HiOutlineInformationCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      <TooltipOverlay visible={tooltip.visible} text={text} anchorX={tooltip.anchorX} anchorY={tooltip.anchorY} />
    </>
  );
}
