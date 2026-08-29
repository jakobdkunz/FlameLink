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
        .attendance-stage {
          min-height: max(34rem, calc(100vh - 9.5rem));
          min-height: max(34rem, calc(100dvh - 9.5rem));
        }
        .attendance-layout {
          min-height: inherit;
          gap: clamp(0.75rem, 2vh, 1.5rem);
        }
        .attendance-toolbar {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: center;
          gap: 0.75rem;
        }
        .attendance-title {
          max-width: min(48vw, 40rem);
        }
        .attendance-code-region {
          display: flex;
          min-height: 0;
          flex: 1 1 auto;
          align-items: center;
          justify-content: center;
        }
        .attendance-code-panel {
          width: min(100%, 58rem);
          padding: clamp(1rem, 3vh, 2.5rem) clamp(0.75rem, 3vw, 2.5rem);
        }
        .attendance-state-notice {
          padding: clamp(0.75rem, 2vh, 1rem) clamp(0.75rem, 2.5vw, 1.25rem);
        }
        .attendance-code-row {
          margin-top: clamp(0.75rem, 2vh, 1rem);
        }
        .attendance-code-icon {
          width: clamp(3rem, 9vw, 6rem);
          height: clamp(3rem, 9vw, 6rem);
          margin-right: clamp(0.5rem, 3vw, 2rem);
        }
        .attendance-code-digits,
        .attendance-code-skeleton {
          gap: clamp(0.4rem, 1.5vw, 1rem);
        }
        .attendance-code-digit,
        .attendance-code-skeleton > * {
          width: clamp(2.55rem, 12vw, 5.5rem);
          height: clamp(4rem, 16vw, 7.5rem);
          border-radius: clamp(0.75rem, 2vw, 1rem);
        }
        .attendance-code-digit {
          font-size: clamp(2.5rem, 9vw, 5rem);
        }
        .attendance-code-directions {
          margin-top: clamp(0.75rem, 2.5vh, 1.5rem);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 0.5rem clamp(0.75rem, 3vw, 1.5rem);
          font-size: clamp(0.8rem, 2vw, 1rem);
        }
        .attendance-progress-region {
          display: flex;
          flex: 0 0 auto;
          justify-content: center;
        }
        .attendance-progress-panel {
          width: 100%;
          max-width: 48rem;
          padding: clamp(0.875rem, 2.5vh, 1.5rem);
        }
        .attendance-progress-summary {
          margin-bottom: clamp(0.5rem, 1.5vh, 1rem);
        }
        .attendance-actions {
          position: sticky;
          bottom: max(0.75rem, env(safe-area-inset-bottom));
          z-index: 20;
          display: flex;
          flex: 0 0 auto;
          flex-wrap: wrap;
          justify-content: center;
          gap: 0.75rem;
          padding-inline: 0.25rem;
        }
        @media (max-width: 700px) {
          .attendance-toolbar {
            grid-template-columns: auto minmax(0, 1fr) auto;
          }
          .attendance-title {
            max-width: none;
          }
          .attendance-join-label,
          .attendance-fullscreen-label {
            display: none;
          }
        }
        @media (max-width: 420px) {
          .attendance-stage {
            min-height: max(32rem, calc(100vh - 8rem));
            min-height: max(32rem, calc(100dvh - 8rem));
          }
          .attendance-toolbar {
            gap: 0.5rem;
          }
          .attendance-back-label {
            position: absolute;
            width: 1px;
            height: 1px;
            padding: 0;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border: 0;
          }
          .attendance-code-icon {
            width: 2.5rem;
            height: 2.5rem;
          }
          .attendance-code-digit,
          .attendance-code-skeleton > * {
            width: clamp(2.25rem, 12vw, 3rem);
            height: clamp(3.5rem, 18vw, 4.5rem);
          }
          .attendance-code-digit {
            font-size: clamp(2.25rem, 11vw, 3rem);
          }
          .attendance-actions > button {
            flex: 1 1 11rem;
          }
        }
        @media (max-height: 760px) {
          .attendance-stage {
            min-height: calc(100vh - 7rem);
            min-height: calc(100dvh - 7rem);
          }
          .attendance-layout {
            gap: 0.625rem;
          }
          .attendance-code-region {
            flex: 0 0 auto;
          }
          .attendance-code-panel {
            padding-block: 0.875rem;
          }
          .attendance-state-notice {
            padding-block: 0.625rem;
          }
          .attendance-code-icon {
            width: 3.5rem;
            height: 3.5rem;
          }
          .attendance-code-digit,
          .attendance-code-skeleton > * {
            width: clamp(2.75rem, 8vw, 3.75rem);
            height: clamp(4rem, 12vh, 5rem);
          }
          .attendance-code-digit {
            font-size: clamp(2.75rem, 9vh, 3.5rem);
          }
          .attendance-code-directions {
            margin-top: 0.625rem;
          }
          .attendance-progress-panel {
            padding-block: 0.75rem;
          }
          .attendance-progress-summary {
            margin-bottom: 0.375rem;
          }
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
