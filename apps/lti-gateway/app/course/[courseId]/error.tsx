'use client';

import { useEffect } from 'react';
import { Button } from '@flamelink/ui';
import { FlameLinkErrorScreen } from '../../_components/flamelink-error-screen';
import { formatErrorDetails, type ErrorWithDigest } from '../../_lib/error-details';

export default function CourseError({
  error,
  reset,
}: {
  error: ErrorWithDigest;
  reset: () => void;
}) {
  useEffect(() => {
    console.error('FlameLink Canvas course error', error);
  }, [error]);

  return (
    <FlameLinkErrorScreen
      fullPage={false}
      title="This course screen could not load"
      message="FlameLink stopped this screen rather than showing incomplete course data. Retry below, and use the technical details if the failure continues."
      details={formatErrorDetails(error)}
      actions={<Button onClick={reset}>Try again</Button>}
    />
  );
}
