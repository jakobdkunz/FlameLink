'use client';

import * as React from 'react';

type ActiveDialog = {
  element: HTMLElement;
  onClose: () => void;
  returnFocus: HTMLElement | null;
};

const dialogs: ActiveDialog[] = [];
const originalInert = new Map<HTMLElement, boolean>();
let bodyObserver: MutationObserver | null = null;

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableChildren(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => element.tabIndex >= 0 &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden' &&
      !element.closest('[inert]')
  );
}

function focusInside(dialog: HTMLElement, last = false) {
  const elements = focusableChildren(dialog);
  (last ? elements[elements.length - 1] : elements[0])?.focus({ preventScroll: true });
  if (elements.length === 0) dialog.focus({ preventScroll: true });
}

function updateBackground() {
  const top = dialogs[dialogs.length - 1];
  let dialogRoot = top?.element;
  while (dialogRoot?.parentElement && dialogRoot.parentElement !== document.body) {
    dialogRoot = dialogRoot.parentElement;
  }
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (!originalInert.has(child)) originalInert.set(child, child.inert);
    child.inert = Boolean(top && child !== dialogRoot) || originalInert.get(child)!;
  }
  if (!top) {
    for (const [element, inert] of originalInert) element.inert = inert;
    originalInert.clear();
  }
}

function onKeyDown(event: KeyboardEvent) {
  const top = dialogs[dialogs.length - 1];
  if (!top) return;

  if (event.key === 'Escape' && !event.isComposing) {
    if (event.target instanceof Element && event.target.closest('[data-keyboard-tooltip-open="true"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    top.onClose();
    return;
  }
  if (event.key !== 'Tab') return;

  const elements = focusableChildren(top.element);
  const first = elements[0];
  const last = elements[elements.length - 1];
  const active = document.activeElement;
  if (!first) {
    event.preventDefault();
    top.element.focus({ preventScroll: true });
  } else if (!top.element.contains(active) || active === top.element) {
    event.preventDefault();
    focusInside(top.element, event.shiftKey);
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
  }
}

function onFocusIn(event: FocusEvent) {
  const top = dialogs[dialogs.length - 1];
  if (top && !top.element.contains(event.target as Node)) focusInside(top.element);
}

function restoreFocus(previous: HTMLElement | null) {
  const top = dialogs[dialogs.length - 1];
  if (top) {
    if (previous?.isConnected && top.element.contains(previous)) previous.focus({ preventScroll: true });
    else focusInside(top.element);
    return;
  }
  if (!previous?.isConnected) return;
  if (!previous.closest('[inert]') && previous.getClientRects().length > 0) {
    previous.focus({ preventScroll: true });
    return;
  }
  // A dialog can open from a menu item that becomes inert when the menu closes.
  let parent = previous.parentElement;
  while (parent) {
    const trigger = parent.querySelector<HTMLElement>('button[aria-expanded], [aria-haspopup]');
    if (trigger && !trigger.closest('[inert]') && trigger.getClientRects().length > 0) {
      trigger.focus({ preventScroll: true });
      return;
    }
    parent = parent.parentElement;
  }
}

export function useDialogFocus(
  open: boolean,
  dialogRef: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  returnFocusRef?: React.RefObject<HTMLElement | null>
) {
  const onCloseRef = React.useRef(onClose);
  React.useLayoutEffect(() => { onCloseRef.current = onClose; });

  React.useLayoutEffect(() => {
    const element = dialogRef.current;
    if (!open || !element) return;

    const entry: ActiveDialog = {
      element,
      onClose: () => onCloseRef.current(),
      returnFocus: returnFocusRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    };
    dialogs.push(entry);
    if (dialogs.length === 1) {
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('focusin', onFocusIn, true);
      bodyObserver = new MutationObserver(updateBackground);
      bodyObserver.observe(document.body, { childList: true });
    }
    updateBackground();
    focusInside(element);

    return () => {
      const index = dialogs.indexOf(entry);
      if (index !== -1) dialogs.splice(index, 1);
      if (dialogs.length === 0) {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('focusin', onFocusIn, true);
        bodyObserver?.disconnect();
        bodyObserver = null;
      }
      updateBackground();
      queueMicrotask(() => restoreFocus(entry.returnFocus));
    };
  }, [open, dialogRef, returnFocusRef]);
}
