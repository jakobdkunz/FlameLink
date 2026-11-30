import type { Metadata } from 'next';
import { Arrow, CONTACT } from '../_components/site-chrome';
export const metadata: Metadata = { title: 'Campus pricing' };
const included = [
  'Attendance inside Canvas',
  'Location verification',
  'Canvas roster sync',
  'Reports & CSV exports',
  'Polls & word clouds',
  'Institutional onboarding',
];
export default function PricingPage() {
  return (
    <section className="inner-page shell">
      <div className="inner-heading">
        <span className="eyebrow">FOR UNIVERSITIES & DEPARTMENTS</span>
        <h1>Campus pricing.</h1>
      </div>
      <div className="pricing-layout">
        <article className="campus-plan">
          <h2>
            One department.
            <br />
            Or your whole campus.
          </h2>
          <p>Tell us your enrollment and rollout plans. We’ll send a quote.</p>
          <a className="button" href={CONTACT}>
            Get a quote <Arrow diagonal />
          </a>
        </article>
        <div>
          <ul className="plan-inclusions">
            {included.map((feature) => (
              <li key={feature}>
                <span aria-hidden="true">✓</span>
                {feature}
              </li>
            ))}
          </ul>
          <p className="pricing-note">
            <a href="/demo">Explore FlameLink in Canvas ↗</a>
          </p>
        </div>
      </div>
    </section>
  );
}
