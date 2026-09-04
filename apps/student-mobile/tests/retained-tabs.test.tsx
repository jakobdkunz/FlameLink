import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { RetainedTabs } from '../src/RetainedTabs';

it.each(['/dashboard', '/my-attendance', '/settings'])('only mounts the initially selected tab: %s', (active) => {
  function UnvisitedPage() { throw new Error('Unvisited tabs must not mount or subscribe'); }
  const html = renderToStaticMarkup(<RetainedTabs active={active} pages={
    ['/dashboard', '/my-attendance', '/settings'].map((path) => ({
      path, content: path === active ? <p>Selected page</p> : <UnvisitedPage />,
    }))
  } />);
  expect(html).toContain('Selected page');
  expect(html.match(/<main/g)).toHaveLength(1);
  expect(html).not.toContain('aria-hidden="true"');
});
