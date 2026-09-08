import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';

type Insets = { top: number; bottom: number };
const chrome = registerPlugin<{
  setState(state: { visible: boolean; route: string; dark: boolean; blocked?: boolean }): Promise<Insets>;
  addListener(event: 'navigate', callback: (event: { path: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'insets', callback: (event: Insets) => void): Promise<PluginListenerHandle>;
}>('MobileChrome');

export function useNativeChrome(visible: boolean, route: string, navigate: (path: string) => void) {
  const [insets, setInsets] = useState<Insets | null>(null);
  const handler = useRef(navigate);
  useEffect(() => { handler.current = navigate; }, [navigate]);
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'ios' || !Capacitor.isPluginAvailable('MobileChrome')) return;
    let disposed = false;
    const listeners: PluginListenerHandle[] = [];
    async function attach() {
      const navigation = await chrome.addListener('navigate', ({ path }) => handler.current(path));
      if (disposed) { await navigation.remove(); return; }
      listeners.push(navigation);
      const sizes = await chrome.addListener('insets', (value) => { if (!disposed) setInsets(value); });
      if (disposed) await sizes.remove(); else listeners.push(sizes);
    }
    void attach().catch(error => console.warn('Native navigation listener failed', error));
    return () => {
      disposed = true;
      for (const listener of listeners) void listener.remove();
      void chrome.setState({ visible: false, route: '/dashboard', dark: document.documentElement.classList.contains('dark') })
        .catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'ios' || !Capacitor.isPluginAvailable('MobileChrome')) return;
    let disposed = false;
    let previousBlocked = false;
    async function publish() {
      if (disposed) return;
      try {
        previousBlocked = Boolean(document.querySelector('dialog[open], [aria-modal="true"]'));
        const value = await chrome.setState({ visible, route, dark: document.documentElement.classList.contains('dark'), blocked: previousBlocked });
        if (!disposed) setInsets(value);
      } catch (error) {
        console.warn('Native navigation unavailable', error);
        if (!disposed) setInsets(null);
      }
    }
    const observer = new MutationObserver(() => void publish());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const modals = new MutationObserver(() => {
      if (previousBlocked !== Boolean(document.querySelector('dialog[open], [aria-modal="true"]'))) void publish();
    });
    modals.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'aria-modal'] });
    void publish();
    return () => {
      disposed = true;
      observer.disconnect();
      modals.disconnect();
    };
  }, [visible, route]);
  return visible ? insets : null;
}
