'use client';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from './useDialogFocus';

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  ariaLabel: string;
  returnFocusId?: string;
};

export const Modal: React.FC<ModalProps> = ({ open, onClose, children, ariaLabel, returnFocusId }) => {
  const [mounted, setMounted] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const [portalEl, setPortalEl] = React.useState<HTMLElement | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const returnFocusRef = React.useRef<HTMLElement | null>(null);

  useDialogFocus(mounted && Boolean(portalEl), containerRef, onClose, returnFocusRef);

  React.useEffect(() => {
    setPortalEl(document.body);
  }, []);

  React.useLayoutEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    let exitTimeoutId = 0 as unknown as number;
    if (open) {
      if (!containerRef.current) returnFocusRef.current = (returnFocusId ? document.getElementById(returnFocusId) : null) ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setMounted(true);
      if (!portalEl) {
        // Wait until the portal target exists before starting the enter animation.
        return () => {};
      }
      setVisible(false);
      raf1 = window.requestAnimationFrame(() => {
        // Force layout so the initial hidden styles apply before switching to visible
        void containerRef.current?.offsetHeight;
        void contentRef.current?.offsetHeight;
        raf2 = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => { if (raf1) cancelAnimationFrame(raf1); if (raf2) cancelAnimationFrame(raf2); };
    }
    setVisible(false);
    // Unmount after the CSS duration has elapsed (Safari can prematurely fire transitionend)
    exitTimeoutId = window.setTimeout(() => setMounted(false), 220);
    return () => {
      if (exitTimeoutId) window.clearTimeout(exitTimeoutId);
    };
  }, [open, portalEl, returnFocusId]);

  if (!mounted || !portalEl) return null;

  return createPortal(
    <div
      ref={containerRef}
      className={`fixed inset-0 z-[1000] flex items-center justify-center ${visible ? 'opacity-100' : 'opacity-0'} transition-opacity duration-150 ease-out`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      tabIndex={-1}
      style={{ willChange: 'opacity', paddingBottom: 'env(safe-area-inset-bottom)', paddingTop: 'env(safe-area-inset-top)' }}
    >
      {/* Oversized overlay to cover iOS toolbars */}
      <div className="absolute left-0 right-0 bg-black/50" style={{ top: '-60vh', bottom: '-60vh' }} />
      <div
        ref={contentRef}
        className={`${visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-1.5'} relative z-10 transition-all duration-150 ease-out`}
        onClick={(e) => e.stopPropagation()}
        style={{ willChange: 'transform, opacity' }}
      >
        {children}
      </div>
    </div>,
    portalEl
  );
};
