import type { Metadata } from 'next';
import { Arrow, CONTACT } from '../_components/site-chrome';
import { ProductTour } from '../_components/product-tour';
export const metadata: Metadata = { title: 'See FlameLink in Canvas' };
export default function DemoPage() {
  return (
    <section className="inner-page shell">
      <div className="inner-heading">
        <span className="eyebrow">THE PRODUCT</span>
        <h1>Inside Canvas.</h1>
        <p>Instructor, student, and reporting views from our local Canvas instance.</p>
      </div>
      <div className="demo-tour">
        <ProductTour />
      </div>
      <div className="demo-next">
        <a className="button" href={CONTACT}>
          Book a walkthrough <Arrow diagonal />
        </a>
      </div>
    </section>
  );
}
