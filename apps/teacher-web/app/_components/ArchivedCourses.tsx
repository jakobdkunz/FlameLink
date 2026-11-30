"use client";
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { useRouter } from 'next/navigation';
import { api, type Id } from '@flamelink/convex-client';
import type { Doc } from '../../../../convex/_generated/dataModel';
import { Button, Card, Modal, Skeleton } from '@flamelink/ui';
import { HiOutlineArchiveBox, HiOutlineArrowUturnLeft, HiOutlineDocumentChartBar, HiOutlineUserGroup, HiOutlineXMark } from 'react-icons/hi2';

export function ArchivedCourses({ demoUserEmail }: { demoUserEmail?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
      onClick={() => setOpen(true)}><HiOutlineArchiveBox className="h-4 w-4" />Archived Courses</button>
    <Modal open={open} onClose={() => setOpen(false)} ariaLabel="Archived courses">
      {open && <ArchiveList demoUserEmail={demoUserEmail} onClose={() => setOpen(false)} />}
    </Modal>
  </>;
}

function ArchiveList({ demoUserEmail, onClose }: { demoUserEmail?: string; onClose: () => void }) {
  const router = useRouter();
  const user = useQuery(api.functions.auth.getCurrentUser, { demoUserEmail });
  const courses = useQuery(api.functions.sections.getByTeacher,
    user?.role === 'TEACHER' ? { teacherId: user._id, archived: true, demoUserEmail } : 'skip');
  const setArchived = useMutation(api.functions.sections.setArchived);
  const [restoring, setRestoring] = useState<Id<'sections'> | null>(null);
  const [error, setError] = useState<string | null>(null);
  function navigate(path: `/modify/${string}` | `/history/${string}`) {
    onClose();
    router.push(path);
  }
  return <section aria-label="Archived Courses" className="flex max-h-[85dvh] w-[94vw] max-w-5xl flex-col overflow-hidden rounded-2xl bg-slate-50 text-slate-900 shadow-xl dark:bg-neutral-950 dark:text-slate-100">
    <div className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-neutral-800">
      <h2 className="text-xl font-semibold">Archived Courses</h2>
      <button aria-label="Close archived courses" onClick={onClose}><HiOutlineXMark className="h-6 w-6" /></button>
    </div>
    <div className="overflow-y-auto p-5">
      {error && <p role="alert" className="mb-4 text-red-700 dark:text-red-300">{error}</p>}
      {!courses ? <Skeleton className="h-64 w-full" /> : !courses.length ? <p className="py-12 text-center text-slate-500">No archived courses.</p> :
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{courses.map((course: Doc<'sections'>) =>
          <Card key={course._id} className="flex flex-col p-4">
            <div className={`relative mb-4 grid aspect-[3/2] place-items-center overflow-hidden rounded-lg text-white ${course.gradient || 'gradient-1'}`}>
              <div className="absolute inset-0 bg-black/10" />
              <div className="relative px-3 text-center text-lg font-bold">{course.title}</div>
              <div className="absolute left-2 top-2 h-3 w-3 rounded-full bg-white/20" />
              <div className="absolute bottom-2 right-2 h-2 w-2 rounded-full bg-white/30" />
            </div>
            <div className="mb-3 truncate font-medium" title={course.title}>{course.title}</div>
            <div className="mt-auto space-y-2">
              <div className="flex gap-2">
                <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={() => navigate(`/modify/${course._id}`)}><HiOutlineUserGroup className="h-5 w-5" />Roster</Button>
                <Button variant="ghost" className="flex-1 inline-flex items-center justify-center gap-2" onClick={() => navigate(`/history/${course._id}`)}><HiOutlineDocumentChartBar className="h-5 w-5" />View Report</Button>
              </div>
              <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={restoring !== null} className="flex-1 inline-flex items-center justify-center gap-2" onClick={async () => {
                setRestoring(course._id); setError(null);
                try { await setArchived({ id: course._id, archived: false, demoUserEmail }); }
                catch (e) { setError(e instanceof Error ? e.message : 'Could not restore course.'); }
                finally { setRestoring(null); }
              }}><HiOutlineArrowUturnLeft className="h-5 w-5" />{restoring === course._id ? 'Restoring...' : 'Restore Course'}</Button>
              </div>
            </div>
          </Card>
        )}</div>}
    </div>
  </section>;
}
