'use client';

import { useEffect } from 'react';
import { Button, FlameLinkErrorScreen, formatErrorDetails } from '@flamelink/ui';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('FlameLink Instructor route error', error);
  }, [error]);

  return (
    <FlameLinkErrorScreen
      product="Instructor"
      title="This page could not be loaded"
      message="FlameLink stopped safely rather than showing incomplete or unreliable information. Try the page again, or expand the technical details below."
      details={formatErrorDetails(error)}
      actions={<Button onClick={reset}>Try again</Button>}
      fullPage={false}
    />
  );
}
