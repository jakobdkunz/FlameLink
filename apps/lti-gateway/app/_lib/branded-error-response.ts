import { NextResponse } from 'next/server';
import { escapeErrorHtml } from './error-details';

export function brandedLtiErrorResponse({
  status,
  title,
  message,
  details,
}: {
  status: number;
  title: string;
  message: string;
  details?: string | null;
}) {
  const safeTitle = escapeErrorHtml(title);
  const safeMessage = escapeErrorHtml(message);
  const safeDetails = details ? escapeErrorHtml(details) : '';
  const detailsBlock = safeDetails
    ? `<details><summary>Technical details</summary><pre>${safeDetails}</pre></details>`
    : '';

  return new NextResponse(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle} | FlameLink Canvas</title>
  <style>
    :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; background: #f8fafc; color: #0f172a; }
    main { min-height: 100vh; padding: 48px 20px; }
    .card { max-width: 672px; margin: 0 auto; overflow: hidden; border: 1px solid #e2e8f0; border-radius: 16px; background: #fff; box-shadow: 0 12px 32px rgba(15, 23, 42, .08); }
    .accent { height: 6px; background: linear-gradient(90deg, #f97316, #ef4444, #f59e0b); }
    .content { padding: 32px; }
    .brand { display: flex; align-items: center; gap: 8px; font-size: 18px; font-weight: 700; }
    .brand img { width: 24px; height: 24px; }
    .brand span:last-child { color: #16a34a; font-weight: 600; }
    h1 { margin: 32px 0 0; font-size: 28px; line-height: 1.2; }
    p { max-width: 560px; margin: 12px 0 0; color: #475569; font-size: 15px; line-height: 1.65; }
    details { margin-top: 32px; border: 1px solid #e2e8f0; border-radius: 12px; background: #f8fafc; }
    summary { cursor: pointer; padding: 12px 16px; font-size: 14px; font-weight: 600; }
    pre { max-height: 288px; margin: 0; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; border-top: 1px solid #e2e8f0; padding: 16px; color: #334155; font-size: 12px; line-height: 1.6; }
    @media (prefers-color-scheme: dark) {
      body { background: #0a0a0a; color: #f8fafc; }
      .card { border-color: #262626; background: #171717; }
      p { color: #cbd5e1; }
      details { border-color: #404040; background: #0a0a0a; }
      pre { border-color: #404040; color: #cbd5e1; }
      .brand span:last-child { color: #4ade80; }
    }
  </style>
</head>
<body>
  <main>
    <section class="card">
      <div class="accent"></div>
      <div class="content">
        <div class="brand"><img src="/logo.svg" alt=""><span>FlameLink</span><span>Canvas</span></div>
        <h1>${safeTitle}</h1>
        <p>${safeMessage}</p>
        ${detailsBlock}
      </div>
    </section>
  </main>
</body>
</html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
