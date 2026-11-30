import type { Metadata } from 'next';
import { DemoCta } from '../_components/site-chrome';

export const metadata: Metadata = { title: 'Your questions, answered' };
const items = [
  {
    question: 'Does attendance really happen inside Canvas?',
    answer:
      'Yes. Instructors start attendance and students check in from their Canvas course. No separate account or download.',
  },
  {
    question: 'How does location verification work?',
    answer:
      'FlameLink verifies classroom location at check-in. It does not track students in the background.',
  },
  {
    question: 'How does FlameLink connect to our Canvas instance?',
    answer:
      'Your administrator installs FlameLink through LTI 1.3. Canvas identities and course rosters are connected.',
  },
  {
    question: 'Can instructors correct an attendance record?',
    answer: 'Yes. Review by date, change a status, and export a CSV from your course.',
  },
  {
    question: 'What about classroom engagement?',
    answer:
      'Polls and word clouds are included. Faculty launch them and students respond inside Canvas.',
  },
  {
    question: 'Can we start with one department?',
    answer: 'Yes. Start with a department and expand when you’re ready.',
  },
];

export default function FaqPage() {
  return (
    <>
      <section className="inner-page shell">
        <div className="inner-heading">
          <span className="eyebrow">FAQ</span>
          <h1>Questions?</h1>
        </div>
        <div className="faq-list">
          {items.map((item) => (
            <details key={item.question} suppressHydrationWarning>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
      <DemoCta />
    </>
  );
}
