'use client';

import { useLayoutEffect, useRef } from 'react';

const storagePrefix = 'flamelink:scroll:';

export function saveScrollPosition(key: string) {
  try {
    window.sessionStorage.setItem(`${storagePrefix}${key}`, String(window.scrollY));
  } catch {
    // Scroll restoration is optional when browser storage is unavailable.
  }
}

export function hasSavedScrollPosition(key: string) {
  try {
    return window.sessionStorage.getItem(`${storagePrefix}${key}`) !== null;
  } catch {
    return false;
  }
}

export function useRestoreScrollPosition(key: string, ready = true) {
  const restoredRef = useRef(false);

  useLayoutEffect(() => {
    if (!ready || restoredRef.current) return;

    let storedPosition: string | null = null;
    try {
      storedPosition = window.sessionStorage.getItem(`${storagePrefix}${key}`);
    } catch {
      return;
    }
    if (storedPosition === null) return;

    const position = Number(storedPosition);
    if (!Number.isFinite(position) || position < 0) return;

    restoredRef.current = true;
    let frame = 0;
    let attempts = 0;
    const restore = () => {
      window.scrollTo({ top: position, behavior: 'auto' });
      attempts += 1;
      if (Math.abs(window.scrollY - position) > 1 && attempts < 8) {
        frame = window.requestAnimationFrame(restore);
        return;
      }
      try {
        window.sessionStorage.removeItem(`${storagePrefix}${key}`);
      } catch {
        // The position was restored even if cleanup is unavailable.
      }
    };

    restore();
    return () => window.cancelAnimationFrame(frame);
  }, [key, ready]);
}
