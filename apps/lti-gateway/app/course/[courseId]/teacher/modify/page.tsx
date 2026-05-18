import { redirect } from 'next/navigation';
import { courseRootHref } from '@flamelink/lti-core';
import { Card, Skeleton } from '@flamelink/ui';
import { fetchCanvasCourseSnapshot } from '../../../../_lib/course-data';
import { SectionHeader } from '../_components/SectionHeader';
import { CanvasRosterRow } from '../_components/CanvasRosterRow';
import { CanvasRosterSync } from '../_components/CanvasRosterSync';

function devPreviewHref(courseId: string) {
  return `/dev/session/teacher?courseId=${encodeURIComponent(courseId)}`;
}

export default async function TeacherRosterPage({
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
  const gradient = snapshot?.section.gradient ?? 'gradient-1';
  const students = snapshot?.students ?? [];
  const loaded = Boolean(snapshot);

  return (
    <div className="space-y-6">
      <SectionHeader loaded={loaded} title={courseTitle} gradient={gradient} />

      <Card className="p-4 sm:p-6">
        <div className="mb-4 sm:mb-6 flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-lg">Roster</div>
            <div className="text-sm text-slate-500">{students.length} student{students.length === 1 ? '' : 's'}</div>
          </div>
        </div>

        <div className="mb-4 sm:mb-6 rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/80 dark:bg-neutral-900/60 p-3">
          <CanvasRosterSync
            courseId={courseId}
            syncedAt={snapshot?.section.canvasRosterSyncedAt}
            canSync={Boolean(session.contextMembershipsUrl || snapshot?.section.canvasContextMembershipsUrl)}
          />
        </div>

        <div className="space-y-3">
          {!loaded ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="p-3 border rounded-lg bg-white/50 dark:bg-neutral-900/50 border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <Skeleton className="h-4 w-40 mb-2" />
                    <Skeleton className="h-3 w-64" />
                  </div>
                  <div className="sm:ml-auto w-full sm:w-auto grid grid-cols-2 gap-2">
                    <Skeleton className="h-9" />
                    <Skeleton className="h-9" />
                  </div>
                </div>
              ))}
            </div>
          ) : students.length === 0 ? (
            <div className="text-sm text-slate-600 dark:text-slate-300 p-3 border rounded-lg bg-white/50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700">No students yet. Add one below.</div>
          ) : (
            students.map((student) => <CanvasRosterRow key={student.id} student={student} />)
          )}
        </div>

      </Card>
    </div>
  );
}
