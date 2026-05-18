import { redirect } from 'next/navigation';
import { courseRootHref } from '@flamelink/lti-core';
import { fetchCanvasCourseSnapshot } from '../../../_lib/course-data';
import { StudentCanvasCourse } from './StudentCanvasCourse';

function devPreviewHref(courseId: string) {
  return `/dev/session/student?courseId=${encodeURIComponent(courseId)}`;
}

export default async function StudentCoursePage({
  params,
}: {
  params: { courseId: string };
}) {
  const { courseId } = params;
  const { session, snapshot } = await fetchCanvasCourseSnapshot(courseId);
  if (!session || session.role !== 'student') {
    if (process.env.NODE_ENV !== 'production') {
      redirect(devPreviewHref(courseId));
    }
    redirect(courseRootHref(courseId));
  }

  const courseTitle = snapshot?.section.title || session.courseTitle || session.courseLabel || `Canvas course ${courseId}`;

  return (
    <StudentCanvasCourse
      courseId={courseId}
      studentName={session.name ?? 'student'}
      courseTitle={courseTitle}
      activeGradient={snapshot?.section.gradient}
    />
  );
}
