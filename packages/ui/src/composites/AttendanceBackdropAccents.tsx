export function AttendanceBackdropAccents() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <style>{`
        @keyframes attendance-drift-a {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); }
          50% { transform: translate3d(-22px, 18px, 0) rotate(5deg); }
        }
        @keyframes attendance-drift-b {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          50% { transform: translate3d(26px, -18px, 0) scale(1.06); }
        }
        @keyframes attendance-drift-c {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(18deg); }
          50% { transform: translate3d(14px, 24px, 0) rotate(24deg); }
        }
        @keyframes attendance-drift-d {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(45deg); }
          50% { transform: translate3d(18px, -14px, 0) rotate(51deg); }
        }
        @keyframes attendance-page-enter {
          from { opacity: 0; transform: translate3d(0, 14px, 0) scale(0.992); }
          to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes attendance-page-exit {
          from { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
          to { opacity: 0; transform: translate3d(0, 10px, 0) scale(0.994); }
        }
        .attendance-page-content {
          animation: attendance-page-enter 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .attendance-page-content.attendance-page-exit {
          animation: attendance-page-exit 260ms cubic-bezier(0.4, 0, 1, 1) both;
        }
        @media (prefers-reduced-motion: reduce) {
          .attendance-backdrop-shape,
          .attendance-page-content { animation: none !important; }
        }
      `}</style>
      <div
        className="attendance-backdrop-shape absolute -right-24 top-[12%] h-80 w-80 rounded-full border-[42px] border-white/10 dark:border-white/5"
        style={{ animation: 'attendance-drift-a 32s ease-in-out infinite' }}
      />
      <div
        className="attendance-backdrop-shape absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-white/15 blur-3xl dark:bg-white/5"
        style={{ animation: 'attendance-drift-b 38s ease-in-out infinite' }}
      />
      <div
        className="attendance-backdrop-shape absolute left-[8%] top-[18%] h-20 w-20 rounded-[1.6rem] border border-white/15 bg-white/5 dark:border-white/10 dark:bg-white/[0.03]"
        style={{ animation: 'attendance-drift-d 29s ease-in-out -9s infinite' }}
      />
      <div
        className="attendance-backdrop-shape absolute bottom-[18%] right-[10%] h-36 w-64 rounded-[2.5rem] border border-white/15 bg-white/5 dark:border-white/10 dark:bg-white/[0.03]"
        style={{ animation: 'attendance-drift-c 35s ease-in-out -14s infinite' }}
      />
      <div
        className="attendance-backdrop-shape absolute left-[28%] top-[42%] h-44 w-44 rounded-full bg-white/10 blur-3xl dark:bg-white/5"
        style={{ animation: 'attendance-drift-a 41s ease-in-out -21s infinite' }}
      />
      <div
        className="attendance-backdrop-shape absolute bottom-[14%] left-[10%] h-16 w-36 rounded-full border border-white/15 bg-white/5 dark:border-white/10 dark:bg-white/[0.03]"
        style={{ animation: 'attendance-drift-c 37s ease-in-out -18s infinite' }}
      />
    </div>
  );
}
