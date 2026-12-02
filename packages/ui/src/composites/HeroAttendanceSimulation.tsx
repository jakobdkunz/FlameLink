"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/*
 * Marketing hero animation: a student types the attendance code on their phone,
 * and the instructor's projector view updates the moment they check in.
 *
 * The scene is laid out on a fixed 500×390 stage and scaled to fit its container,
 * so the composition stays identical from phone widths up to desktop.
 */

// useLayoutEffect warns during server rendering; fall back to useEffect there.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const STAGE_WIDTH = 500;
const STAGE_HEIGHT = 390;

const CODE = "8760";
const TOTAL_STUDENTS = 22;
const INITIAL_COUNT = 17;

type Student = { name: string; initials: string; color: string };

const EARLIER_CHECK_INS: Student[] = [
  { name: "Sofia M.", initials: "SM", color: "bg-amber-400 text-amber-950" },
  { name: "Noah B.", initials: "NB", color: "bg-sky-400 text-sky-950" },
  { name: "Ava L.", initials: "AL", color: "bg-rose-400 text-rose-950" },
];

const PHONE_STUDENT: Student = { name: "Maya R.", initials: "MR", color: "bg-violet-500 text-white" };

const LATER_CHECK_INS: Student[] = [
  { name: "Jordan P.", initials: "JP", color: "bg-emerald-400 text-emerald-950" },
  { name: "Priya S.", initials: "PS", color: "bg-fuchsia-400 text-fuchsia-950" },
  { name: "Ethan K.", initials: "EK", color: "bg-orange-400 text-orange-950" },
  { name: "Liam O.", initials: "LO", color: "bg-teal-400 text-teal-950" },
];

const KEYPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];

type PhonePhase = "entry" | "verifying" | "success";

type SceneState = {
  typed: number;
  pressedKey: string | null;
  phase: PhonePhase;
  count: number;
  recent: Student[];
  latest: Student | null;
  allIn: boolean;
};

const INITIAL_STATE: SceneState = {
  typed: 0,
  pressedKey: null,
  phase: "entry",
  count: INITIAL_COUNT,
  recent: EARLIER_CHECK_INS,
  latest: null,
  allIn: false,
};

const FINAL_STATE: SceneState = {
  typed: CODE.length,
  pressedKey: null,
  phase: "success",
  count: TOTAL_STUDENTS,
  recent: [...LATER_CHECK_INS].reverse().concat(PHONE_STUDENT, EARLIER_CHECK_INS),
  latest: LATER_CHECK_INS[LATER_CHECK_INS.length - 1],
  allIn: true,
};

const KEYFRAMES = `
@keyframes fl-hero-rise { from { opacity: 0; transform: translateY(28px); } to { opacity: 1; transform: translateY(0); } }
@keyframes fl-hero-roll { from { opacity: 0; transform: translateY(55%); } to { opacity: 1; transform: translateY(0); } }
@keyframes fl-hero-pop { 0% { opacity: 0; transform: scale(0.4); } 60% { opacity: 1; transform: scale(1.12); } 100% { transform: scale(1); } }
@keyframes fl-hero-ring { 0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55); } 100% { box-shadow: 0 0 0 10px rgba(37, 99, 235, 0); } }
@keyframes fl-hero-caret { 0%, 45% { opacity: 1; } 55%, 100% { opacity: 0; } }
@keyframes fl-hero-live { 0% { transform: scale(1); opacity: 0.7; } 100% { transform: scale(2.6); opacity: 0; } }
@keyframes fl-hero-fade-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@keyframes fl-hero-check-circle { 0% { opacity: 0; transform: scale(0.5); } 70% { opacity: 1; transform: scale(1.06); } 100% { transform: scale(1); } }
@keyframes fl-hero-check-draw { from { stroke-dashoffset: 24; } to { stroke-dashoffset: 0; } }
@keyframes fl-hero-spin { to { transform: rotate(360deg); } }
@keyframes fl-hero-digit { 0% { opacity: 0; transform: translateY(6px) scale(0.85); } 100% { opacity: 1; transform: translateY(0) scale(1); } }
`;

function UserGroupIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z"
      />
    </svg>
  );
}

function Avatar({ student, animate }: { student: Student; animate: boolean }) {
  return (
    <span
      className={`relative -ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ring-[2.5px] ring-white first:ml-0 dark:ring-neutral-900 ${student.color}`}
      style={animate ? { animation: "fl-hero-pop 420ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both, fl-hero-ring 900ms ease-out 120ms" } : undefined}
    >
      {student.initials}
    </span>
  );
}

function BoardView({ state, animated }: { state: SceneState; animated: boolean }) {
  const percent = Math.round((state.count / TOTAL_STUDENTS) * 100);
  const visibleAvatars = state.recent.slice(0, 4);
  const hiddenCount = Math.max(0, state.count - visibleAvatars.length);

  return (
    <div className="absolute left-0 top-3 w-[372px] rounded-[22px] border border-neutral-200/90 bg-white p-6 pr-[70px] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-12px_rgba(15,23,42,0.18)] dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)]">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
          <UserGroupIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-neutral-900 dark:text-neutral-100">Attendance</span>
            {state.allIn ? (
              <span
                key="all-in"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                style={animated ? { animation: "fl-hero-fade-in 300ms ease-out both" } : undefined}
              >
                <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
                  <path d="M2.5 6.5l2.2 2L9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Everyone&apos;s here
              </span>
            ) : (
              <span key="live" className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-red-600 dark:bg-red-500/15 dark:text-red-300">
                <span className="relative flex h-1.5 w-1.5">
                  {animated && (
                    <span className="absolute inset-0 rounded-full bg-red-500" style={{ animation: "fl-hero-live 1.4s ease-out infinite" }} />
                  )}
                  <span className="relative h-1.5 w-1.5 rounded-full bg-red-500" />
                </span>
                Live
              </span>
            )}
          </div>
          <div className="text-[12px] text-neutral-500 dark:text-neutral-400">BIO 101 · Mon 9:00 AM</div>
        </div>
      </div>

      <div className="mt-5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-neutral-400 dark:text-neutral-500">
        Enter this code
      </div>
      <div className="mt-2 flex gap-2.5">
        {CODE.split("").map((digit, index) => (
          <span
            key={index}
            className="inline-flex h-[62px] w-[52px] items-center justify-center rounded-2xl border border-blue-100 bg-blue-50/70 text-[34px] font-bold tabular-nums text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200"
          >
            {digit}
          </span>
        ))}
      </div>

      <div className="mt-5 flex items-end justify-between">
        <div className="flex items-baseline gap-1.5">
          <span className="relative inline-flex h-[40px] overflow-hidden text-[38px] font-bold leading-[40px] tabular-nums text-neutral-900 dark:text-neutral-50">
            <span key={state.count} style={animated ? { animation: "fl-hero-roll 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both" } : undefined}>
              {state.count}
            </span>
          </span>
          <span className="text-[17px] font-medium text-neutral-400 dark:text-neutral-500">/ {TOTAL_STUDENTS}</span>
        </div>
        <span className="pb-1 text-[12px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{percent}%</span>
      </div>
      <div className="text-[12.5px] text-neutral-500 dark:text-neutral-400">students checked in</div>
      <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
            state.allIn ? "bg-emerald-500" : "bg-blue-600 dark:bg-blue-400"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="mt-4 flex items-center gap-3">
        <div className="flex items-center">
          {visibleAvatars.map((student, index) => (
            <Avatar key={student.name} student={student} animate={animated && index === 0 && state.latest?.name === student.name} />
          ))}
          {hiddenCount > 0 && (
            <span className="relative -ml-1.5 inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-neutral-100 px-1.5 text-[11px] font-semibold tabular-nums text-neutral-600 ring-[2.5px] ring-white dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-900">
              +{hiddenCount}
            </span>
          )}
        </div>
        <div className="min-w-0 truncate text-[11.5px] text-neutral-500 dark:text-neutral-400">
          {state.latest ? (
            <span key={state.latest.name} style={animated ? { animation: "fl-hero-fade-in 260ms ease-out both" } : undefined}>
              <span className="font-medium text-neutral-800 dark:text-neutral-200">{state.latest.name}</span> checked in
            </span>
          ) : (
            <span>Waiting for students…</span>
          )}
        </div>
      </div>
    </div>
  );
}

function PhoneView({ state, animated }: { state: SceneState; animated: boolean }) {
  const success = state.phase === "success";

  return (
    <div
      className="absolute left-[322px] top-[34px] h-[344px] w-[174px] rounded-[36px] bg-neutral-900 p-[6px] shadow-[0_2px_4px_rgba(15,23,42,0.12),0_28px_48px_-16px_rgba(15,23,42,0.45)] ring-1 ring-neutral-950/10 dark:bg-neutral-800 dark:ring-white/15"
    >
      <div className="relative flex h-full flex-col overflow-hidden rounded-[30px] bg-neutral-50 dark:bg-neutral-950">
        {/* Status bar + dynamic island */}
        <div className="relative flex h-[30px] shrink-0 items-center justify-between px-5 text-[10px] font-semibold text-neutral-900 dark:text-neutral-100">
          <span>9:02</span>
          <span className="absolute left-1/2 top-[7px] h-[16px] w-[50px] -translate-x-1/2 rounded-full bg-neutral-900 dark:bg-black" />
          <span className="flex items-center gap-[3px]">
            <span className="flex items-end gap-[1.5px]">
              {[3, 5, 7, 9].map((h) => (
                <span key={h} className="w-[2px] rounded-sm bg-current" style={{ height: h }} />
              ))}
            </span>
            <span className="ml-0.5 inline-block h-[8px] w-[15px] rounded-[2.5px] border border-current p-[1px]">
              <span className="block h-full w-3/4 rounded-[1px] bg-current" />
            </span>
          </span>
        </div>

        {/* App header */}
        <div className="flex shrink-0 items-center gap-1 px-3.5 pb-2 pt-1 text-[11px] font-semibold text-neutral-900 dark:text-neutral-100">
          <span aria-hidden="true">🔥</span>
          <span>FlameLink</span>
          <span className="font-semibold text-green-600 dark:text-green-400">Student</span>
        </div>

        <div className="relative flex-1">
          {/* Code entry */}
          <div
            className={`absolute inset-0 flex flex-col px-2.5 transition-all duration-300 ease-out ${
              success ? "pointer-events-none -translate-y-2 opacity-0" : "translate-y-0 opacity-100"
            }`}
          >
            <div className="rounded-2xl border border-neutral-200/80 bg-white px-2 pb-3 pt-2.5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.05)] dark:border-neutral-800 dark:bg-neutral-900">
              <div className="text-[11.5px] font-semibold text-neutral-900 dark:text-neutral-100">Attendance</div>
              <div className="mt-0.5 text-[9px] leading-tight text-neutral-500 dark:text-neutral-400">Enter the code you see on the board</div>
              <div className="mt-2.5 flex items-center justify-center gap-1.5">
                {CODE.split("").map((digit, index) => {
                  const filled = index < state.typed;
                  const active = state.phase === "entry" && index === state.typed;
                  const verifying = state.phase === "verifying";
                  return (
                    <span
                      key={index}
                      className={`relative inline-flex h-[34px] w-[26px] items-center justify-center rounded-lg border text-[16px] font-semibold tabular-nums text-neutral-900 transition-colors duration-200 dark:text-neutral-100 ${
                        verifying
                          ? "border-blue-400 bg-blue-50/60 dark:border-blue-400/60 dark:bg-blue-500/10"
                          : active
                            ? "border-blue-500 ring-2 ring-blue-500/20 dark:border-blue-400"
                            : "border-neutral-200 dark:border-neutral-700"
                      }`}
                    >
                      {filled ? (
                        <span key={`${index}-${digit}`} style={animated ? { animation: "fl-hero-digit 180ms ease-out both" } : undefined}>
                          {digit}
                        </span>
                      ) : active && animated ? (
                        <span className="h-[15px] w-[1.5px] rounded-full bg-blue-500" style={{ animation: "fl-hero-caret 1s steps(1) infinite" }} />
                      ) : null}
                    </span>
                  );
                })}
              </div>
              <div className="mt-2 flex h-[12px] items-center justify-center gap-1 text-[9px] font-medium text-blue-600 dark:text-blue-300">
                {state.phase === "verifying" && (
                  <>
                    <span
                      className="h-2 w-2 rounded-full border-[1.5px] border-blue-600/30 border-t-blue-600 dark:border-blue-300/30 dark:border-t-blue-300"
                      style={{ animation: "fl-hero-spin 600ms linear infinite" }}
                    />
                    Checking in…
                  </>
                )}
              </div>
            </div>

            {/* Number pad */}
            <div className="mt-auto grid grid-cols-3 gap-[4px] pb-2 pt-2">
              {KEYPAD.map((key, index) => {
                const pressed = key !== "" && state.pressedKey === key;
                return (
                  <span
                    key={index}
                    className={`flex h-[26px] items-center justify-center rounded-lg text-[13px] font-medium transition-[background-color,transform] duration-100 ${
                      key === ""
                        ? ""
                        : pressed
                          ? "scale-95 bg-neutral-300 text-neutral-900 dark:bg-neutral-600 dark:text-white"
                          : "bg-white text-neutral-800 shadow-[0_1px_0_rgba(15,23,42,0.08)] dark:bg-neutral-800 dark:text-neutral-100 dark:shadow-none"
                    }`}
                  >
                    {key}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Success */}
          {success && (
            <div className="absolute inset-0 flex flex-col items-center px-3 pt-8 text-center">
              <span
                className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 shadow-[0_10px_24px_-8px_rgba(16,185,129,0.65)]"
                style={animated ? { animation: "fl-hero-check-circle 420ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both" } : undefined}
              >
                <svg viewBox="0 0 24 24" className="h-8 w-8" aria-hidden="true">
                  <path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="24"
                    style={animated ? { animation: "fl-hero-check-draw 360ms ease-out 200ms both" } : undefined}
                  />
                </svg>
              </span>
              <div
                className="mt-4 text-[14px] font-semibold text-neutral-900 dark:text-neutral-50"
                style={animated ? { animation: "fl-hero-fade-in 300ms ease-out 260ms both" } : undefined}
              >
                You&apos;re checked in
              </div>
              <div
                className="mt-1 text-[10px] text-neutral-500 dark:text-neutral-400"
                style={animated ? { animation: "fl-hero-fade-in 300ms ease-out 340ms both" } : undefined}
              >
                BIO 101 · 9:02 AM
              </div>
              <div
                className="mt-5 w-full rounded-xl border border-emerald-200/80 bg-emerald-50 px-2.5 py-2 text-left dark:border-emerald-500/25 dark:bg-emerald-500/10"
                style={animated ? { animation: "fl-hero-fade-in 300ms ease-out 420ms both" } : undefined}
              >
                <div className="text-[9px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Present</div>
                <div className="mt-0.5 text-[10px] text-emerald-900/80 dark:text-emerald-100/80">Your instructor can see you&apos;re here.</div>
              </div>
            </div>
          )}
        </div>

        {/* Home indicator */}
        <div className="flex h-[16px] shrink-0 items-center justify-center">
          <span className="h-[4px] w-[56px] rounded-full bg-neutral-900/80 dark:bg-neutral-100/70" />
        </div>
      </div>
    </div>
  );
}

export function HeroAttendanceSimulation() {
  const containerRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<number[]>([]);
  const [scale, setScale] = useState<number | null>(null);
  const [state, setState] = useState<SceneState>(INITIAL_STATE);
  const [sceneVisible, setSceneVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);

  // Fit the fixed-size stage to the available width.
  useIsomorphicLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / STAGE_WIDTH));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const at = useCallback((delayMs: number, fn: () => void) => {
    timersRef.current.push(window.setTimeout(fn, delayMs));
  }, []);

  const runCycle = useCallback(() => {
    clearTimers();
    setState(INITIAL_STATE);
    setSceneVisible(true);

    const KEY_INTERVAL = 360;
    const FIRST_KEY = 900;

    CODE.split("").forEach((digit, index) => {
      const t = FIRST_KEY + index * KEY_INTERVAL;
      at(t, () => setState((s) => ({ ...s, pressedKey: digit })));
      at(t + 70, () => setState((s) => ({ ...s, typed: index + 1 })));
      at(t + 170, () => setState((s) => ({ ...s, pressedKey: null })));
    });

    const typedAt = FIRST_KEY + (CODE.length - 1) * KEY_INTERVAL + 170;
    const successAt = typedAt + 650;
    at(typedAt + 120, () => setState((s) => ({ ...s, phase: "verifying" })));
    at(successAt, () => setState((s) => ({ ...s, phase: "success" })));

    // The board updates as the student's phone confirms.
    const boardAt = successAt + 200;
    const checkIn = (t: number, student: Student) =>
      at(t, () =>
        setState((s) => ({
          ...s,
          count: Math.min(TOTAL_STUDENTS, s.count + 1),
          recent: [student, ...s.recent],
          latest: student,
        })),
      );

    checkIn(boardAt, PHONE_STUDENT);
    // The rest of the class follows within a couple of seconds.
    const trickle = [900, 1250, 1500, 1820];
    LATER_CHECK_INS.forEach((student, index) => checkIn(boardAt + trickle[index], student));
    const allInAt = boardAt + trickle[trickle.length - 1] + 350;
    at(allInAt, () => setState((s) => ({ ...s, allIn: true })));

    // Hold the finished state, fade out, and loop.
    const fadeAt = allInAt + 3200;
    at(fadeAt, () => setSceneVisible(false));
    at(fadeAt + 450, () => runCycle());
  }, [at, clearTimers]);

  // Only animate while the scene is on screen; restart from the top when it returns.
  useEffect(() => {
    if (reducedMotion) {
      clearTimers();
      setState(FINAL_STATE);
      setSceneVisible(true);
      setHasEntered(true);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setHasEntered(true);
          runCycle();
        } else {
          clearTimers();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimers();
    };
  }, [clearTimers, reducedMotion, runCycle]);

  const animated = !reducedMotion;
  const effectiveScale = scale ?? 1;

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`A student enters attendance code ${CODE} on their phone and the instructor's live count updates instantly, until all ${TOTAL_STUDENTS} students are checked in.`}
      className="relative mx-auto w-full max-w-[500px] xl:mx-0"
      style={{ height: STAGE_HEIGHT * effectiveScale }}
    >
      <style>{KEYFRAMES}</style>
      <div
        aria-hidden="true"
        className="absolute left-0 top-0 origin-top-left select-none"
        style={{
          width: STAGE_WIDTH,
          height: STAGE_HEIGHT,
          transform: `scale(${effectiveScale})`,
          visibility: scale === null ? "hidden" : "visible",
        }}
      >
        <div
          className="absolute inset-0 transition-opacity duration-[450ms] ease-out"
          style={{ opacity: sceneVisible ? 1 : 0 }}
        >
          <BoardView state={state} animated={animated} />
          <div
            className="absolute inset-0"
            style={
              animated && hasEntered
                ? { animation: "fl-hero-rise 800ms cubic-bezier(0.2, 0.8, 0.2, 1) both" }
                : animated
                  ? { opacity: 0 }
                  : undefined
            }
          >
            <PhoneView state={state} animated={animated} />
          </div>
        </div>
      </div>
    </div>
  );
}
