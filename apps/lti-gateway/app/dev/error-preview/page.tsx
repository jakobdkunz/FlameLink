import { notFound } from 'next/navigation';
import { FlameLinkErrorScreen } from '../../_components/flamelink-error-screen';

export default function ErrorPreviewPage() {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }

  return (
    <FlameLinkErrorScreen
      title="Something interrupted FlameLink"
      message="The integration could not finish loading this screen. Try again. If the problem continues, expand the technical details and send them to your FlameLink administrator."
      details={`Error: Example Canvas integration failure
    at loadAttendanceStatus (TeacherCanvasAttendance.tsx:40:5)
    at async refreshCourseSession (lti-convex-provider.tsx:112:9)

Reference: error-preview-development-only`}
      actions={(
        <a
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2 font-medium text-white shadow-soft transition-colors hover:bg-blue-700"
          href="/dev/error-preview"
        >
          Try again
        </a>
      )}
    />
  );
}
