export default function HomePage() {
  return (
    <main className="min-h-dvh bg-white px-6 py-10 text-slate-900">
      <div className="max-w-2xl">
        <h1 className="text-xl font-semibold">FlameLink Canvas LTI Gateway</h1>
        <p className="mt-4 leading-7">
          This service is the Canvas launch endpoint for FlameLink. It is not a standalone
          website and does not have a useful homepage.
        </p>
        <p className="mt-4 leading-7">
          If you reached this page directly, nothing is broken. Open FlameLink from a Canvas
          course to start a Canvas-authenticated session.
        </p>
      </div>
    </main>
  );
}
