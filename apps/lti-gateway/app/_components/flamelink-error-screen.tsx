import type { ReactNode } from 'react';
import { FlameLinkErrorScreen as SharedFlameLinkErrorScreen } from '@flamelink/ui';

export function FlameLinkErrorScreen({
  title,
  message,
  details,
  actions,
  fullPage = true,
}: {
  title: string;
  message: string;
  details?: string | null;
  actions?: ReactNode;
  fullPage?: boolean;
}) {
  return (
    <SharedFlameLinkErrorScreen
      product="Canvas"
      title={title}
      message={message}
      details={details}
      actions={actions}
      fullPage={fullPage}
    />
  );
}
