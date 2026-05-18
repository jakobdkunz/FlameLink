import Link from 'next/link';
import { Badge, Card } from '@flamelink/ui';

const buttonClass =
  'inline-flex items-center justify-center rounded-xl border border-transparent bg-blue-600 px-4 py-2 font-medium text-white shadow-soft transition-colors hover:bg-blue-700';
const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 font-medium text-slate-900 shadow-soft transition-colors hover:bg-white';

export default function DevGatewayPage() {
  if (process.env.NODE_ENV === 'production') {
    return null;
  }

  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="gray">Local gateway</Badge>
          <Badge tone="green">Preview sessions</Badge>
        </div>

        <div>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Canvas gateway previews</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
            Use these local-only links to preview the iframe experience without creating a second
            Canvas login. Each link creates a short gateway session for the current Canvas-backed
            course.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="border-white/10 bg-white/95 p-5">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              Student
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-950">Student view</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Opens the course as a Canvas-authenticated student, scoped to the active course.
            </p>
            <Link href="/dev/session/student" className={`${buttonClass} mt-5`}>
              Open student preview
            </Link>
          </Card>

          <Card className="border-white/10 bg-white/95 p-5">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              Instructor
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-950">Instructor view</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Recreates the instructor gateway shell without going through Canvas again.
            </p>
            <Link href="/dev/session/teacher" className={`${secondaryButtonClass} mt-5`}>
              Open instructor preview
            </Link>
          </Card>
        </div>
      </div>
    </main>
  );
}
