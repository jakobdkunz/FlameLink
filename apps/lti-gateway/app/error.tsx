'use client';

import { useEffect } from 'react';
import { Button } from '@flamelink/ui';
import { FlameLinkErrorScreen } from './_components/flamelink-error-screen';
import { formatErrorDetails, type ErrorWithDigest } from './_lib/error-details';

export default function AppError({
  error,
  reset,
}: {
  error: ErrorWithDigest;
  reset: () => void;
}) {
  useEffect(() => {
    console.error('FlameLink application error', error);
  }, [error]);

  return (
    <FlameLinkErrorScreen
      title="FlameLink could not load this screen"
      message="The integration stopped safely before displaying incomplete or unreliable information. Retry below, and expand the technical details if the problem continues."
      details={formatErrorDetails(error)}
      actions={<Button onClick={reset}>Try again</Button>}
    />
  );
}
