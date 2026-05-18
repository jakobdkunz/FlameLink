import { redirect } from 'next/navigation';
import { courseRootHref } from '@flamelink/lti-core';
import { fetchCanvasCourseSnapshot } from '../../../../../_lib/course-data';
import { TeacherCanvasWordCloudLive } from './TeacherCanvasWordCloudLive';

function devPreviewHref(courseId: string) {
  return `/dev/session/teacher?courseId=${encodeURIComponent(courseId)}`;
}

export default async function WordCloudLivePage({
  params,
}: {
  params: { courseId: string; sessionId: string };
}) {
  const { courseId, sessionId } = params;
  const { session, snapshot } = await fetchCanvasCourseSnapshot(courseId);
  if (!session || session.role !== 'teacher') {
    if (process.env.NODE_ENV !== 'production') redirect(devPreviewHref(courseId));
    redirect(courseRootHref(courseId));
  }
  return (
    <TeacherCanvasWordCloudLive
      courseId={courseId}
      sessionId={sessionId}
      courseTitle={snapshot?.section.title || session.courseTitle || session.courseLabel || `Canvas course ${courseId}`}
      gradient={snapshot?.section.gradient ?? 'gradient-1'}
    />
  );
}
