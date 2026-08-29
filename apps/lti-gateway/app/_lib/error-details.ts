export type ErrorWithDigest = Error & { digest?: string };

export function formatErrorDetails(error: ErrorWithDigest) {
  const parts: string[] = [];
  if (error.message) parts.push(error.message);
  if (error.digest) parts.push(`Error reference: ${error.digest}`);
  if (error.stack && !error.stack.startsWith(`${error.name}: ${error.message}`)) {
    parts.push(error.stack);
  } else if (error.stack) {
    const stackLines = error.stack.split('\n').slice(1).join('\n').trim();
    if (stackLines) parts.push(stackLines);
  }
  return parts.join('\n\n') || 'No additional technical details were provided.';
}

export function escapeErrorHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
