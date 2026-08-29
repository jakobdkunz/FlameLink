import { describe, expect, it } from 'vitest';
import { escapeErrorHtml, formatErrorDetails, type ErrorWithDigest } from './error-details';

describe('LTI error details', () => {
  it('preserves the useful message, reference, and stack', () => {
    const error = new Error('Convex request failed') as ErrorWithDigest;
    error.digest = 'report-123';
    error.stack = 'Error: Convex request failed\n    at attendance.ts:40:5';

    expect(formatErrorDetails(error)).toContain('Convex request failed');
    expect(formatErrorDetails(error)).toContain('Error reference: report-123');
    expect(formatErrorDetails(error)).toContain('attendance.ts:40:5');
  });

  it('escapes details inserted into branded HTML responses', () => {
    expect(escapeErrorHtml('<script>alert("bad")</script>')).toBe(
      '&lt;script&gt;alert(&quot;bad&quot;)&lt;/script&gt;'
    );
  });
});
