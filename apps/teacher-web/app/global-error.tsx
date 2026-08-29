'use client';

import { Button, FlameLinkErrorScreen, formatErrorDetails } from '@flamelink/ui';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <FlameLinkErrorScreen
          product="Instructor"
          title="FlameLink could not continue"
          message="The app stopped safely after an unexpected failure. Reload below, or expand the technical details for the original error."
          details={formatErrorDetails(error)}
          actions={<Button onClick={reset}>Reload FlameLink</Button>}
        />
      </body>
    </html>
  );
}
