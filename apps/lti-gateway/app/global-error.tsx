'use client';

import { useEffect } from 'react';
import { formatErrorDetails, type ErrorWithDigest } from './_lib/error-details';

export default function GlobalError({
  error,
  reset,
}: {
  error: ErrorWithDigest;
  reset: () => void;
}) {
  useEffect(() => {
    console.error('FlameLink root error', error);
  }, [error]);

  const details = formatErrorDetails(error);

  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#f8fafc', color: '#0f172a', fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
        <main style={{ minHeight: '100vh', padding: '48px 20px', boxSizing: 'border-box' }}>
          <div style={{ maxWidth: 672, margin: '0 auto', overflow: 'hidden', border: '1px solid #e2e8f0', borderRadius: 16, background: '#ffffff', boxShadow: '0 12px 32px rgba(15, 23, 42, 0.08)' }}>
            <div style={{ height: 6, background: 'linear-gradient(90deg, #f97316, #ef4444, #f59e0b)' }} />
            <div style={{ padding: 32 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18, fontWeight: 700 }}>
                <span aria-hidden="true" style={{ display: 'grid', width: 24, height: 24, placeItems: 'center', borderRadius: 8, background: 'linear-gradient(145deg, #f97316, #ef4444)', color: '#ffffff', fontSize: 14, fontWeight: 800 }}>F</span>
                <span>FlameLink</span>
                <span style={{ color: '#16a34a', fontWeight: 600 }}>Canvas</span>
              </div>
              <h1 style={{ margin: '32px 0 0', fontSize: 28, lineHeight: 1.2 }}>FlameLink could not start</h1>
              <p style={{ margin: '12px 0 0', maxWidth: 560, color: '#475569', fontSize: 15, lineHeight: 1.65 }}>
                A startup error prevented the integration from loading safely. Retry below, and expand the technical details if the problem continues.
              </p>
              <button type="button" onClick={reset} style={{ marginTop: 24, border: 0, borderRadius: 12, background: '#2563eb', color: '#ffffff', padding: '10px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                Try again
              </button>
              <details style={{ marginTop: 32, border: '1px solid #e2e8f0', borderRadius: 12, background: '#f8fafc' }}>
                <summary style={{ cursor: 'pointer', padding: '12px 16px', fontSize: 14, fontWeight: 600 }}>Technical details</summary>
                <pre style={{ maxHeight: 288, margin: 0, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', borderTop: '1px solid #e2e8f0', padding: 16, color: '#334155', fontSize: 12, lineHeight: 1.6 }}>{details}</pre>
              </details>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
