import type { GatewaySession } from '@flamelink/lti-core';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { LtiHeaderRight } from './lti-header-right';

type CourseChromeProps = {
  session: GatewaySession;
  children: ReactNode;
};

function roleLabel(role: GatewaySession['role']) {
  return role === 'teacher' ? 'Instructor' : 'Student';
}

export function CourseChrome({ session, children }: CourseChromeProps) {
  const href = `/course/${encodeURIComponent(session.courseId)}/${session.role}`;

  return (
    <div className="lti-course-chrome min-h-dvh bg-transparent dark:bg-transparent">
      <header className="lti-course-header sticky top-0 z-50 border-b border-slate-200 dark:border-neutral-800 bg-white/80 dark:bg-neutral-950/80 backdrop-blur">
        <div className="lti-course-header-inner mx-auto grid w-full max-w-screen-2xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-4 sm:px-6 py-3 sm:py-4">
          <div className="min-w-0 overflow-hidden">
            <a href={href} className="relative flex max-w-full items-center gap-0.5 whitespace-nowrap overflow-hidden hover:opacity-80 transition" aria-label="FlameLink home">
              <span className="inline-flex items-center gap-0.5">
                <Image src="/logo.svg" alt="" width={20} height={20} className="h-5 w-5 -translate-y-[3px]" />
                <span className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">FlameLink</span>
              </span>
              <span className="text-lg font-medium text-green-600 dark:text-neutral-300 ml-1">{roleLabel(session.role)}</span>
            </a>
          </div>
          <div className="justify-self-center" data-header-switcher />
          <div className="justify-self-end">
            <LtiHeaderRight name={session.name} />
          </div>
        </div>
      </header>
      <main className="lti-course-main relative z-0 mx-auto max-w-screen-2xl px-4 sm:px-6 pt-6 sm:pt-8 pb-6 sm:pb-8">{children}</main>
    </div>
  );
}
