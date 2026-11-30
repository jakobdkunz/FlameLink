import { CONTACT } from './site-config';
export { CONTACT };

export function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={diagonal ? 'M6 18 18 6M6 6h12v12' : 'M4 12h15m-6-6 6 6-6 6'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="FlameLink home">
      <img src="/logo.svg" width="27" height="29" alt="" />
      <span>FlameLink</span>
    </a>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer shell">
      <div className="footer-top">
        <Brand />
        <nav aria-label="Footer navigation">
          <a href="/faq">FAQ</a>
          <a href="mailto:hello@flamelink.app">
            Contact <Arrow diagonal />
          </a>
          <a href="https://instructor.flamelink.app">
            Instructor login <Arrow diagonal />
          </a>
        </nav>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} FlameLink</span>
        <span>Canvas is a trademark of Instructure. FlameLink is an independent product.</span>
      </div>
    </footer>
  );
}

export function DemoCta() {
  return (
    <section className="closing shell">
      <h2>
        Bring FlameLink
        <br />
        <span>to your campus.</span>
      </h2>
      <a className="button" href={CONTACT}>
        Book a demo <Arrow diagonal />
      </a>
    </section>
  );
}
