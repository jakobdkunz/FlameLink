'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const PANEL_STATE_KEY = '__flamelinkWorkspacePanel';

export function useHistoryBackedPanel(panelId: string) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const handlePopState = () => {
      if (!openRef.current) return;
      openRef.current = false;
      setOpen(false);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openPanel = useCallback(() => {
    if (openRef.current) return;

    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};

    window.history.pushState(
      { ...currentState, [PANEL_STATE_KEY]: panelId },
      '',
      window.location.href
    );
    openRef.current = true;
    setOpen(true);
  }, [panelId]);

  const closePanel = useCallback(() => {
    if (!openRef.current) return;

    openRef.current = false;
    setOpen(false);

    if (window.history.state?.[PANEL_STATE_KEY] === panelId) {
      window.history.back();
    }
  }, [panelId]);

  return { open, openPanel, closePanel };
}
