import { Arrow, CONTACT } from './_components/site-chrome';
import { ProductTour } from './_components/product-tour';

export default function LandingPage() {
  return (
    <>
      <section className="hero" id="product">
        <div className="hero-grid shell">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="signal" /> BUILT FOR CANVAS UNIVERSITIES
            </span>
            <h1>
              Attendance.
              <br />
              <span>In Canvas.</span>
            </h1>
            <p>
              Location-verified attendance.
              <br />
              Without leaving your course.
            </p>
            <a className="button" href={CONTACT}>
              Book a demo <Arrow diagonal />
            </a>
            <div className="hero-specs">
              <span>LTI 1.3</span>
              <span>Canvas roster sync</span>
            </div>
          </div>
          <div className="hero-product">
            <ProductTour />
          </div>
        </div>
      </section>

      <section className="feature-pair shell" id="features" aria-label="Included with FlameLink">
        <article className="verified-feature">
          <div className="feature-heading">
            <span className="section-index">LOCATION VERIFICATION</span>
            <h2>
              Location-
              <br />
              verified.
            </h2>
            <p>
              Confirm students are
              <br />
              in the classroom.
            </p>
          </div>
          <div className="checkin-visual">
            <div className="checkin-crop">
              <img
                src="/screenshots/canvas-student.jpg"
                width="1440"
                height="1040"
                loading="lazy"
                alt="Student attendance code entry inside the local Canvas course"
              />
            </div>
            <span className="location-stamp">
              <svg width="18" height="20" viewBox="0 0 20 22" fill="none" aria-hidden="true">
                <path
                  d="m10 1 8 3v6c0 5-8 10-8 10S2 15 2 10V4l8-3Z"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
                <path d="m6 10 3 3 5-6" stroke="currentColor" strokeWidth="1.4" />
              </svg>{' '}
              Location verified
            </span>
          </div>
        </article>
        <article className="engagement-feature">
          <div className="feature-heading">
            <span className="section-index">CLASSROOM ENGAGEMENT</span>
            <h2>
              Polls.
              <br />
              Word clouds.
            </h2>
            <p>Included. In the same course.</p>
          </div>
          <div className="activities-crop">
            <img
              src="/screenshots/canvas-activities.jpg"
              width="1440"
              height="1040"
              loading="lazy"
              alt="Live poll and word cloud options in the Canvas course tools"
            />
          </div>
          <a
            className="feature-link"
            href="/demo"
            aria-label="Explore classroom engagement in Canvas"
          >
            <Arrow diagonal />
          </a>
        </article>
      </section>

      <section className="campus-section shell" id="for-universities">
        <h2>
          Keep your Canvas.
          <br />
          <span>Upgrade attendance.</span>
        </h2>
        <div>
          <p>
            Replacing iClicker or Top Hat?
          </p>
          <a className="text-link" href={CONTACT}>
            Talk about your campus <Arrow diagonal />
          </a>
        </div>
      </section>
    </>
  );
}
