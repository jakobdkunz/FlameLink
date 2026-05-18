import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { courseShellHref, parseGatewaySessionToken } from '@flamelink/lti-core';
import { SESSION_COOKIE } from '../../_lib/session';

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
      <main className="min-h-dvh px-6 py-10 sm:px-8">
        <div className="mx-auto max-w-3xl rounded-3xl border border-amber-200 bg-amber-50 p-8 text-amber-950 shadow-soft">
          <h1 className="text-2xl font-bold">LTI session missing</h1>
          <p className="mt-3 text-sm leading-6">
            This course entry expects a Canvas launch session. Use the Canvas launch flow rather
            than opening this route directly.
          </p>
        </div>
      </main>
    );
  }

  const session = parseGatewaySessionToken(rawSession, sessionSecret);
  if (!session || session.courseId !== courseId) {
    return (
      <main className="min-h-dvh px-6 py-10 sm:px-8">
        <div className="mx-auto max-w-3xl rounded-3xl border border-amber-200 bg-amber-50 p-8 text-amber-950 shadow-soft">
          <h1 className="text-2xl font-bold">LTI session mismatch</h1>
          <p className="mt-3 text-sm leading-6">
            The launch session does not match this course. Launch again from Canvas.
          </p>
        </div>
      </main>
    );
  }

  redirect(courseShellHref(session));
}
