import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { courseShellHref, parseGatewaySessionToken } from '@flamelink/lti-core';
import { SESSION_COOKIE } from '../../_lib/session';
import { FlameLinkErrorScreen } from '../../_components/flamelink-error-screen';

export default async function CourseEntryPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const cookieStore = await cookies();
  const rawSession = cookieStore.get(SESSION_COOKIE)?.value;

  const sessionSecret = process.env.LTI_GATEWAY_SESSION_SECRET;
  if (!sessionSecret || !rawSession) {
    return (
      <FlameLinkErrorScreen
        title="Canvas session missing"
        message="This screen requires a launch from Canvas. Return to the course and open FlameLink Attendance again."
        details="No signed FlameLink LTI gateway session was available for this course entry."
      />
    );
  }

  const session = parseGatewaySessionToken(rawSession, sessionSecret);
  if (!session || session.courseId !== courseId) {
    return (
      <FlameLinkErrorScreen
        title="Canvas course session mismatch"
        message="The active Canvas launch belongs to a different course. Return to this course and open FlameLink Attendance again."
        details={`The signed launch session did not match Canvas course context ${courseId}.`}
      />
    );
  }

  redirect(courseShellHref(session));
}
