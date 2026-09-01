'use client';

import { createContext, useContext, type ReactNode } from 'react';

const EmbeddedHistoryContext = createContext(false);

export function EmbeddedHistoryProvider({ children }: { children: ReactNode }) {
  return <EmbeddedHistoryContext.Provider value>{children}</EmbeddedHistoryContext.Provider>;
}

export function useEmbeddedHistory() {
  return useContext(EmbeddedHistoryContext);
}
