import { CourseChrome } from '../../_components/course-chrome';
import { FlameLinkErrorScreen } from '../../_components/flamelink-error-screen';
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
  if (!session) {
    return (
      <FlameLinkErrorScreen
        title="Canvas session missing"
        message="This screen requires a valid launch from Canvas. Return to the course and open FlameLink Attendance again."
        details={`No signed FlameLink LTI gateway session was available for Canvas course context ${courseId}.`}
      />
    );
  }

  return (
    <LtiConvexProvider courseId={courseId}>
      <CourseChrome session={session}>{children}</CourseChrome>
    </LtiConvexProvider>
  );
}
