export default function HomePage() {
  return (
    <main className="min-h-dvh px-6 py-12 sm:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
        <section className="rounded-3xl border border-slate-200 bg-white/85 p-8 shadow-soft backdrop-blur">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-slate-500">
            FlameLink / LTI Gateway
          </p>
          <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
            Canvas-facing entry point for the course-specific app.
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-700">
            This app will own the LTI launch, the Canvas-authenticated session, and the
            role/course-specific iframe experience. The standalone website apps keep their own
            auth model.
          </p>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          {[
            {
              title: 'Launch validation',
              body: 'Verify the Canvas OIDC response, establish a short-lived gateway session, and record the course context.',
            },
            {
              title: 'Role routing',
              body: 'Branch into teacher or student UI based on the Canvas role claims, not the website auth state.',
            },
            {
              title: 'Shared logic',
              body: 'Keep Canvas/LTI parsing in shared packages so teacher-web, student-web, and the gateway can reuse it.',
            },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
              <h2 className="text-lg font-bold text-slate-950">{card.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{card.body}</p>
            </div>
          ))}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-slate-950 px-8 py-7 text-white shadow-soft">
          <h2 className="text-xl font-bold">Recommended shape</h2>
          <ul className="mt-4 space-y-2 text-sm leading-6 text-slate-200">
            <li>• `apps/lti-gateway` for Canvas launch + iframe sessions</li>
            <li>• `apps/teacher-web` and `apps/student-web` stay for standalone website auth</li>
            <li>• shared LTI/course helpers move into a new package when they stabilize</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
