import { useId, useRef } from 'react';

export function StatusTooltip({ label, text, className }: { label: string; text: string; className: string }) {
  const id = useId();
  const tooltip = useRef<HTMLDivElement>(null);
  return <>
    <button className={`${className} history-status-trigger`} aria-describedby={id} onClick={(event) => {
      const element = tooltip.current;
      if (!element) return;
      if (element.matches(':popover-open')) { element.hidePopover(); return; }
      const rect = event.currentTarget.getBoundingClientRect();
      element.showPopover();
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      element.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width))}px`;
      element.style.top = `${Math.max(8, rect.top - height - 8)}px`;
    }}>{label}</button>
    <div ref={tooltip} id={id} popover="auto" role="tooltip" className="history-status-tooltip">{text}</div>
  </>;
}
