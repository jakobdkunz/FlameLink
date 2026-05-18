import { redirect } from 'next/navigation';
import { courseRootHref } from '@flamelink/lti-core';
import { fetchCanvasCourseSnapshot } from '../../../../_lib/course-data';
import { TeacherCanvasAttendance } from './TeacherCanvasAttendance';

function devPreviewHref(courseId: string) {
  return `/dev/session/teacher?courseId=${encodeURIComponent(courseId)}`;
}

export default async function TeacherAttendancePage({
  params,
}: {
  params: { courseId: string };
}) {
  const { courseId } = params;
  const { session, snapshot } = await fetchCanvasCourseSnapshot(courseId);
  if (!session || session.role !== 'teacher') {
    if (process.env.NODE_ENV !== 'production') {
      redirect(devPreviewHref(courseId));
    }
    redirect(courseRootHref(courseId));
  }

  const courseTitle = snapshot?.section.title || session.courseTitle || session.courseLabel || `Canvas course ${courseId}`;

  return (
    <TeacherCanvasAttendance
      courseId={courseId}
      courseTitle={courseTitle}
      gradient={snapshot?.section.gradient ?? 'gradient-1'}
    />
  );
}
