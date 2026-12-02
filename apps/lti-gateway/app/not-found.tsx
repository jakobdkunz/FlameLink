import { FlameLinkErrorScreen } from './_components/flamelink-error-screen';

export default function NotFound() {
  return (
    <FlameLinkErrorScreen
      title="This integration screen does not exist"
      message="The Canvas link may be outdated or incomplete. Return to your Canvas course and open FlameLink Attendance again."
      details="HTTP 404: No FlameLink integration route matched this address."
      actions={(
        <a className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-900 shadow-soft transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800" href="/">
          Integration home
        </a>
      )}
    />
  );
}
