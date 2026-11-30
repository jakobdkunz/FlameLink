'use client';

import { useRef, useState } from 'react';
import { Arrow, Brand } from './site-chrome';
import { CONTACT } from './site-config';

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  return (
    <header
      className="site-header"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          menuButton.current?.focus();
        }
      }}
    >
      <div className="shell header-inner">
        <Brand />
        <nav className="desktop-nav" aria-label="Main navigation">
          <a href="/#product">Product</a>
          <a href="/#for-universities">For universities</a>
          <a href="/pricing">Pricing</a>
        </nav>
        <a className="button button-small header-cta" href={CONTACT}>
          Book a demo <Arrow diagonal />
        </a>
        <button
          ref={menuButton}
          className="menu-toggle"
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="mobile-navigation"
          aria-label={open ? 'Close navigation' : 'Open navigation'}
        >
          <span />
          <span />
        </button>
      </div>
      {open && (
        <nav
          className="mobile-nav shell"
          id="mobile-navigation"
          aria-label="Mobile navigation"
          onClick={() => setOpen(false)}
        >
          <a href="/#product">Product</a>
          <a href="/#for-universities">For universities</a>
          <a href="/pricing">Pricing</a>
          <a href="/faq">FAQ</a>
          <a href={CONTACT}>
            Book a demo <Arrow diagonal />
          </a>
        </nav>
      )}
    </header>
  );
}
