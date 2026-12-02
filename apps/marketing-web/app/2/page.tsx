import { DM_Sans, Playfair_Display } from 'next/font/google';
import Image from 'next/image';

const display = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-proposal-two-display',
  weight: ['600', '700', '800'],
});

const body = DM_Sans({
  subsets: ['latin'],
  variable: '--font-proposal-two-body',
  weight: ['400', '500', '700'],
});

function OrbitVisual() {
  const students = [
    { name: 'Ava', x: '12%', y: '22%', tone: 'bg-[#9fd6ff]' },
    { name: 'Luca', x: '68%', y: '16%', tone: 'bg-[#b6f0df]' },
    { name: 'Mina', x: '26%', y: '67%', tone: 'bg-[#ffd3bf]' },
    { name: 'Noah', x: '74%', y: '70%', tone: 'bg-[#d9e6ff]' },
  ];

  return (
    <div className="relative h-[360px] overflow-hidden rounded-[30px] border border-[#234062]/15 bg-[linear-gradient(170deg,#f5f9ff_0%,#ecfbf5_100%)] sm:h-[410px]">
      <div className="absolute left-1/2 top-1/2 h-[260px] w-[260px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#7ba3d3]/35" />
      <div className="absolute left-1/2 top-1/2 h-[176px] w-[176px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#7ba3d3]/35" />
      <div className="absolute left-1/2 top-1/2 h-[92px] w-[92px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_8px_20px_rgba(23,53,84,0.12)]" />
      <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-xs font-bold uppercase tracking-[0.2em] text-[#355783]">
        Live
        <span className="block text-[0.62rem] font-semibold tracking-[0.16em] text-[#50729a]">engagement</span>
      </p>

      {students.map((student, idx) => (
        <div
          key={student.name}
          className="absolute"
          style={{ left: student.x, top: student.y, animation: `flamelink-float ${5 + idx * 0.6}s ease-in-out infinite` }}
        >
          <div className={`rounded-full px-3 py-1 text-xs font-semibold text-[#183251] shadow ${student.tone}`}>{student.name}</div>
        </div>
      ))}

      <div className="absolute bottom-4 right-4 rounded-xl bg-white/90 px-3 py-2 text-xs font-semibold text-[#25476e] shadow">
        24/28 active this minute
      </div>
    </div>
  );
}

function AttendanceSwipeVisual() {
  const rows = [
    ['Row A', 'Present 9/10'],
    ['Row B', 'Present 8/10'],
    ['Row C', 'Present 10/10'],
  ] as const;

  return (
    <div className="relative h-[280px] overflow-hidden rounded-[24px] border border-[#20395b]/15 bg-[#f6f9ff] p-6">
      <div className="absolute -right-10 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border-[18px] border-[#89c0ff]/35" />
      <div className="space-y-3">
        {rows.map(([label, value], idx) => (
          <div
            key={label}
            className="flex items-center justify-between rounded-2xl border border-[#2a486e]/12 bg-white px-4 py-3"
            style={{ transform: `translateX(${idx === 1 ? 8 : 0}px)` }}
          >
            <p className="text-sm font-semibold text-[#233b5d]">{label}</p>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#3f618c]">{value}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#4b6b91]">Swipe once to finalize attendance</p>
    </div>
  );
}

function WaveTrackVisual() {
  return (
    <div className="relative h-[220px] overflow-hidden rounded-[22px] border border-[#203b5d]/15 bg-white">
      <svg viewBox="0 0 680 180" className="h-full w-full">
        <defs>
          <linearGradient id="waveFill" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#8ebeff" />
            <stop offset="55%" stopColor="#66d6b4" />
            <stop offset="100%" stopColor="#ffba95" />
          </linearGradient>
        </defs>
        <path
          d="M0,135 C65,100 120,95 170,120 C230,150 280,155 340,123 C392,95 450,92 515,117 C575,140 625,148 680,122 L680,180 L0,180 Z"
          fill="url(#waveFill)"
          opacity="0.72"
        />
        <path
          d="M0,116 C75,88 125,86 180,109 C246,136 291,138 346,111 C405,83 463,83 524,107 C592,134 632,136 680,110"
          fill="none"
          stroke="#2f5d93"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[#365784] shadow">
        Week-over-week momentum
      </div>
    </div>
  );
}

export default function ProposalTwoPage() {
  return (
    <div className={`${display.variable} ${body.variable} relative left-1/2 w-screen -translate-x-1/2 -mt-6 sm:-mt-10`}>
      <section className="relative overflow-hidden bg-[#f9f7f1] text-[#1a2436]">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(66% 95% at 9% 10%, rgba(255,131,84,0.33), transparent 64%), radial-gradient(56% 62% at 92% 24%, rgba(27,187,180,0.27), transparent 68%), linear-gradient(180deg, #f9f7f1 0%, #f2f7ff 68%, #eefaf5 100%)',
          }}
        />

        <div className="relative mx-auto max-w-[1312px] px-6 pb-32 pt-10 sm:px-10 sm:pb-36 lg:px-14">
          <nav className="flex flex-wrap items-center gap-4">
            <a href="/" className="flex items-center gap-2 text-2xl tracking-tight [font-family:var(--font-proposal-two-display)]">
              <Image src="/logo.svg" alt="" width={28} height={28} className="h-7 w-7 -translate-y-[1px]" />
              <span>FlameLink</span>
            </a>

            <div className="order-3 flex w-full flex-wrap items-center gap-x-7 gap-y-2 lg:order-2 lg:ml-16 lg:w-auto lg:gap-x-14 xl:ml-20">
              <a
                href="#features"
                className="text-sm font-semibold text-[#30415d] transition-colors hover:text-[#1a2436]"
              >
                Features
              </a>
              <a
                href="/demo"
                className="text-sm font-semibold text-[#30415d] transition-colors hover:text-[#1a2436]"
              >
                Demo
              </a>
              <a
                href="/faq"
                className="text-sm font-semibold text-[#30415d] transition-colors hover:text-[#1a2436]"
              >
                FAQ
              </a>
              <a
                href="/pricing"
                className="text-sm font-semibold text-[#30415d] transition-colors hover:text-[#1a2436]"
              >
                Pricing
              </a>
            </div>

            <div className="order-2 ml-auto flex items-center gap-2 sm:gap-3 lg:order-3">
              <a
                href="https://instructor.flamelink.app"
                className="rounded-full border border-[#1a2436]/75 bg-white/65 px-4 py-2 text-sm font-semibold text-[#1a2436] shadow-[0_8px_20px_rgba(26,36,54,0.06)] backdrop-blur transition-transform duration-300 hover:-translate-y-0.5 hover:bg-white sm:px-5"
              >
                Instructor Login
              </a>
              <a
                href="https://student.flamelink.app"
                className="rounded-full bg-[#1a2436] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_22px_rgba(26,36,54,0.2)] transition-transform duration-300 hover:-translate-y-0.5 hover:bg-[#111a2a] sm:px-5"
              >
                Student Login
              </a>
            </div>
          </nav>

          <div className="mt-16 grid items-center gap-14 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
            <div>
              <h1 className="mt-2 text-4xl leading-tight sm:text-5xl lg:text-6xl [font-family:var(--font-proposal-two-display)]">
                A brighter pulse for the modern classroom.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-7 text-[#30415d]">
                This direction keeps Proposal 1&apos;s premium softness, then shifts into open horizontal bands and more expressive visuals so each story beat feels distinct.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <a
                  href="https://instructor.flamelink.app"
                  className="rounded-full bg-[#1a2436] px-6 py-3 text-sm font-semibold text-white transition-transform duration-300 hover:-translate-y-0.5"
                >
                  Instructor Login
                </a>
              </div>
            </div>
            <OrbitVisual />
          </div>

          <div id="features" className="mt-28 border-t border-[#28486d]/15 pb-6 pt-20 sm:pb-8 sm:pt-24">
            <div className="grid items-center gap-12 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16">
              <div>
                <h2 className="text-3xl leading-tight [font-family:var(--font-proposal-two-display)]">Engage every student</h2>
                <p className="mt-4 max-w-lg text-base leading-7 text-[#344561]">
                  Reveal attention gaps instantly with a live class orbit so you can pull quiet students back into the flow while momentum is still high.
                </p>
              </div>
              <WaveTrackVisual />
            </div>
          </div>

          <div className="mt-28 border-t border-[#28486d]/15 pb-6 pt-20 sm:pb-8 sm:pt-24">
            <div className="grid items-center gap-12 lg:grid-cols-[1.02fr_0.98fr] lg:gap-16">
              <AttendanceSwipeVisual />
              <div>
                <h2 className="text-3xl leading-tight [font-family:var(--font-proposal-two-display)]">One-click attendance</h2>
                <p className="mt-4 max-w-lg text-base leading-7 text-[#344561]">
                  Use a single swipe interaction to confirm the room, sync records, and move straight into instruction without admin drag.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
