import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import SettingsPage from '../src/SettingsPage';

const { query, signOut } = vi.hoisted(() => ({ query: vi.fn(), signOut: vi.fn() }));
vi.mock('convex/react', () => ({ useQuery: query }));
vi.mock('@flamelink/convex-client', () => ({ api: { functions: { auth: { getCurrentUser: 'profile' } } } }));
vi.mock('../src/adapters/workos-next', () => ({ useAuth: () => ({ signOut }) }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('renders profile details, the saved theme, and logout confirmation without signing out', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'dark' });
  query.mockReturnValue({ firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com', _id: 'student-id' });
  const html = renderToStaticMarkup(<SettingsPage />);
  expect(html).toContain('Jane');
  expect(html).toContain('jane@example.com');
  expect(html).toContain('value="dark" selected=""');
  expect(html).toContain('aria-labelledby="logout-heading"');
  expect(html).toContain('Cancel');
  expect(html).not.toContain('<dialog open');
  expect(signOut).not.toHaveBeenCalled();
});

it('shows profile loading placeholders and defaults to Device for invalid preferences', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'invalid' });
  query.mockReturnValue(undefined);
  const html = renderToStaticMarkup(<SettingsPage />);
  expect(html).toContain('aria-label="Loading"');
  expect(html).toContain('value="device" selected=""');
  expect(html).not.toContain('Not provided');
});
