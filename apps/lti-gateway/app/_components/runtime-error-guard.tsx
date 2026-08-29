'use client';

import type { ReactNode } from 'react';
import { RuntimeErrorGuard as SharedRuntimeErrorGuard } from '@flamelink/ui';

export function RuntimeErrorGuard({ children }: { children: ReactNode }) {
  return <SharedRuntimeErrorGuard product="Canvas">{children}</SharedRuntimeErrorGuard>;
}
