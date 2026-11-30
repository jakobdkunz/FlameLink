'use client';

import { useState } from 'react';
import { Arrow } from './site-chrome';

const views = [
  {
    label: 'Instructor',
    image: 'canvas-instructor.jpg',
    alt: 'Instructor attendance dashboard inside the themed Canvas course',
  },
  {
    label: 'Student',
    image: 'canvas-student.jpg',
    alt: 'Student check-in inside the themed Canvas course',
  },
  {
    label: 'Records',
    image: 'canvas-report.jpg',
    alt: 'Attendance records and CSV exports inside the Canvas course',
  },
];

export function ProductTour() {
  const [active, setActive] = useState(0);
  const view = views[active];
  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const next =
      event.key === 'ArrowRight'
        ? (active + 1) % views.length
        : event.key === 'ArrowLeft'
          ? (active + views.length - 1) % views.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? views.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    document.getElementById(`tour-tab-${next}`)?.focus();
  }
  return (
    <div className="product-tour" id="product-tour">
      <div
        className="tour-screen"
        id="tour-panel"
        role="tabpanel"
        aria-labelledby={`tour-tab-${active}`}
        tabIndex={0}
      >
        <img
          key={view.image}
          src={`/screenshots/${view.image}`}
          alt={view.alt}
          width="1440"
          height="1040"
          fetchPriority={active === 0 ? 'high' : 'auto'}
        />
      </div>
      <div className="tour-toolbar">
        <div className="tour-tabs" role="tablist" aria-label="Canvas product views">
          {views.map((item, index) => (
            <button
              key={item.label}
              id={`tour-tab-${index}`}
              role="tab"
              aria-selected={active === index}
              aria-controls="tour-panel"
              tabIndex={active === index ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onKeyDown}
            >
              <span className="tab-number">0{index + 1}</span>
              {item.label}
            </button>
          ))}
        </div>
        <a
          className="tour-full-view"
          href={`/screenshots/${view.image}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open full ${view.label.toLowerCase()} screenshot in a new tab`}
        >
          <Arrow diagonal />
        </a>
      </div>
    </div>
  );
}
