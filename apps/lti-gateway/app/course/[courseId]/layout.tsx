import { redirect } from 'next/navigation';
import { courseRootHref } from '@flamelink/lti-core';
import { CourseChrome } from '../../_components/course-chrome';
import { LtiConvexProvider } from '../../_components/lti-convex-provider';
import { requireGatewaySession } from '../../_lib/session';
import type { ReactNode } from 'react';

export default async function CourseLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: { courseId: string };
}) {
  const { courseId } = params;
  const session = await requireGatewaySession(courseId);
  if (!session) redirect(courseRootHref(courseId));

  return (
    <LtiConvexProvider courseId={courseId}>
      <CourseChrome session={session}>{children}</CourseChrome>
    </LtiConvexProvider>
  );
}
