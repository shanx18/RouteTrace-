import { useRef, useState } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  Activity,
  AlertOctagon,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  FileCode2,
  GitBranch,
  Globe,
  Lock,
  Moon,
  Play,
  Share2,
  ShieldCheck,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { IntroScrollytelling } from './IntroScrollytelling';

export interface IntroPageProps {
  onOpenWorkbench: () => void;
  onTrySample: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="15"
        strokeWidth="1.5"
        className="fill-[#09090b] stroke-[#27272a] dark:fill-white dark:stroke-[#e4e4e7]"
      />
      <g opacity="0.42">
        <path
          d="M24 42.5H45.5"
          strokeWidth="4.2"
          strokeLinecap="round"
          className="stroke-white dark:stroke-[#09090b]"
        />
        <circle
          cx="46"
          cy="42.5"
          r="3.6"
          className="fill-white dark:fill-[#09090b]"
        />
      </g>
      <path
        d="M17.5 42.5H22.5C28.2 42.5 31.2 38.4 31.8 32.5C32.4 26.6 35.4 22.5 41.1 22.5H45.8"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-white dark:stroke-[#09090b]"
      />
      <path
        d="M40.8 17L46.8 22.5L40.8 28"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-white dark:stroke-[#09090b]"
      />
      <circle
        cx="17.5"
        cy="42.5"
        r="4.4"
        className="fill-white dark:fill-[#09090b]"
      />
    </svg>
  );
}

const PROBLEM_PILLS = [
  'Infinite loops',
  'Shadowed rules',
  'Proxy path drops',
  'Broken regex',
  '301 vs 308',
  'Catch-all masking',
  'Stale share links',
];

const PLATFORMS = [
  { name: 'Netlify / CF', file: '_redirects' },
  { name: 'Vercel', file: 'vercel.json' },
  { name: 'Next.js', file: 'next.config.ts' },
  { name: 'Nginx', file: 'nginx.conf' },
];

const OUTPUTS = [
  { label: 'Trace Graph', icon: GitBranch },
  { label: 'Diagnostics', icon: AlertOctagon },
  { label: 'Translator', icon: ArrowLeftRight },
  { label: 'Share Link', icon: Share2 },
];

const FEATURES = [
  {
    icon: Zap,
    title: 'Zero-latency local engine',
    description:
      'Every parser, regex matcher, and cycle check runs synchronously in your browser in under a millisecond—zero backend round-trips.',
  },
  {
    icon: AlertOctagon,
    title: 'Loop & shadow detection',
    description:
      'Spot self-loops, multi-hop cycles, catch-all shadowing, duplicate rules, and open redirect risks with exact line numbers.',
  },
  {
    icon: ArrowLeftRight,
    title: '4-way config translator',
    description:
      'Migrate rules across Netlify/Cloudflare, Vercel, Next.js, and Nginx with honest fidelity notes for 308/307 and beforeFiles.',
  },
  {
    icon: Share2,
    title: 'Instant #share= links',
    description:
      'Encode your config, platform, URL, active tab, and translator target inside a compressed URL fragment for fast PR reviews.',
  },
];

const FAQS = [
  {
    q: 'Does RouteTrace ever upload my config to a server?',
    a: 'No. Parsing, URL simulation, conflict detection, translation, and #share= compression all execute 100% client-side in your browser. Your configs never leave your device.',
  },
  {
    q: 'Which hosting platforms and formats are supported?',
    a: 'RouteTrace supports Netlify / Cloudflare Pages (_redirects), Vercel (vercel.json redirects, rewrites, and legacy routes), Next.js (next.config.ts including beforeFiles/afterFiles/fallback), and Nginx (location, rewrite, return, proxy_pass, try_files).',
  },
  {
    q: 'How is this different from curling a live URL?',
    a: 'Live requests only show what happens after deployment. RouteTrace simulates your raw config locally before shipping—catching shadowed rules, dead redirects, open redirects, and multi-hop loops before users hit them.',
  },
  {
    q: 'How do #share= links work without a database?',
    a: 'When you click Share, RouteTrace compresses your platform, config, test URL, active Inspector tab, and translator target using LZ-String into the URL #share= hash. Opening a #share= link automatically skips this intro page and opens the Workbench directly.',
  },
];

const SMOOTH_EASE = [0.22, 1, 0.36, 1] as const;

export function IntroPage({
  onOpenWorkbench,
  onTrySample,
  theme,
  onToggleTheme,
}: IntroPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLElement | null>(null);

  const { scrollYProgress: pageProgress } = useScroll({ container: scrollRef });
  const smoothPageProgress = useSpring(pageProgress, {
    stiffness: 180,
    damping: 32,
    restDelta: 0.001,
  });

  const { scrollYProgress: previewProgress } = useScroll({
    target: previewRef,
    container: scrollRef,
    offset: ['start end', 'center center'],
  });
  const previewY = useTransform(previewProgress, [0, 1], [28, 0]);
  const previewScale = useTransform(previewProgress, [0, 1], [0.975, 1]);

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={scrollRef}
        className="rt-smooth-scroll h-full w-full overflow-y-auto overflow-x-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      >
        {/* Section 1a: Sticky Top Navbar + Scroll Progress Hairline */}
        <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3.5 sm:gap-3 sm:px-6">
            <button
              type="button"
              onClick={() => scrollTo('top')}
              className="flex min-w-0 shrink-0 cursor-pointer items-center gap-2 text-left transition-opacity hover:opacity-80 sm:gap-2.5"
            >
              <BrandMark size={26} />
              <span className="truncate text-[15px] font-bold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[15.5px]">
                RouteTrace
              </span>
            </button>

            <nav
              aria-label="Landing page sections"
              className="hidden items-center gap-6 text-[13.5px] font-medium text-[var(--text-secondary)] md:flex"
            >
              <button
                type="button"
                onClick={() => scrollTo('how-it-works')}
                className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
              >
                How it works
              </button>
              <button
                type="button"
                onClick={() => scrollTo('platforms')}
                className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
              >
                Platforms
              </button>
              <button
                type="button"
                onClick={() => scrollTo('features')}
                className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
              >
                Features
              </button>
              <button
                type="button"
                onClick={() => scrollTo('faq')}
                className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
              >
                FAQ
              </button>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="rt-btn-secondary inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full md:h-9 md:w-9"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={onOpenWorkbench}
                className="rt-btn-primary inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12.5px] font-semibold sm:px-4 sm:text-[13px] md:h-9"
              >
                <span>Open Workbench</span>
                <ArrowRight className="hidden h-3.5 w-3.5 sm:block" />
              </button>
            </div>
          </div>
          <motion.div
            aria-hidden="true"
            style={{ scaleX: smoothPageProgress, transformOrigin: 'left' }}
            className="h-[2px] w-full bg-[#EA580C]"
          />
        </header>

        <main id="top" className="w-full overflow-x-clip">
          {/* Section 1b: Inset Rounded Warm Orange Hero Card (Option A) */}
          <div className="px-3 pt-3 sm:px-4 sm:pt-4">
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.55, ease: SMOOTH_EASE }}
              className="rt-hero-gradient relative mx-auto max-w-[1360px] overflow-hidden rounded-[28px] px-5 pb-24 pt-12 text-center text-white sm:px-10 sm:pb-32 sm:pt-20 md:pt-24"
            >
              <div className="mx-auto max-w-3xl">
                <motion.button
                  type="button"
                  onClick={onTrySample}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.06, ease: SMOOTH_EASE }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3.5 py-1.5 text-[12px] font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25 active:scale-[0.98]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>New · Multi-platform redirect debugger</span>
                  <ArrowRight className="h-3 w-3" />
                </motion.button>

                <motion.h1
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.12, ease: SMOOTH_EASE }}
                  className="mt-6 text-[36px] font-bold leading-[1.05] tracking-[-0.03em] text-white sm:text-[54px] lg:text-[66px]"
                >
                  The redirect debugger that catches every{' '}
                  <span className="rt-serif-accent text-[1.08em]">loop.</span>
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.2, ease: SMOOTH_EASE }}
                  className="mx-auto mt-5 max-w-2xl text-[15px] leading-[1.6] text-white/90 sm:text-[17.5px]"
                >
                  Paste your broken Netlify, Vercel, Next.js, or Nginx rules. Trace every hop, spot
                  shadowed rules, and translate configs—100% locally in your browser.
                </motion.p>

                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.28, ease: SMOOTH_EASE }}
                  className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center"
                >
                  <button
                    type="button"
                    onClick={onOpenWorkbench}
                    className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-6 text-[14px] font-semibold text-[#09090B] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.28)] transition-all hover:bg-white/95 active:scale-[0.98]"
                  >
                    <span>Open Workbench</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTo('how-it-works')}
                    className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/35 bg-white/15 px-6 text-[14px] font-semibold text-white backdrop-blur-sm transition-all hover:bg-white/25 active:scale-[0.98]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>See how it works</span>
                  </button>
                </motion.div>

                {/* Trust Micro-Row */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.5, delay: 0.36, ease: SMOOTH_EASE }}
                  className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-[12.5px] font-medium text-white/90"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    100% local in browser
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="h-4 w-4" />
                    Zero data sent
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="h-4 w-4" />
                    4 hosting platforms
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="h-4 w-4" />
                    No sign-up required
                  </span>
                </motion.div>
              </div>
            </motion.div>
          </div>

          {/* Section 2: Overlapping Live Workbench Preview with scroll parallax */}
          <section
            ref={previewRef}
            aria-label="Workbench preview"
            className="relative z-10 mx-auto -mt-14 max-w-5xl px-4 sm:-mt-22 sm:px-6"
          >
            <motion.div
              style={{ y: previewY, scale: previewScale }}
              className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-[0_30px_80px_-34px_rgba(9,9,11,0.28)] will-change-transform dark:shadow-none"
            >
            {/* Browser bar */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2.5 sm:px-4">
              <div className="hidden items-center gap-1.5 sm:flex">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="min-w-0 truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                routetrace.cloud.run
              </div>
              <button
                type="button"
                onClick={onTrySample}
                className="shrink-0 cursor-pointer whitespace-nowrap font-mono text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Try sample →
              </button>
            </div>

            {/* Split preview snapshot */}
            <div className="grid grid-cols-1 md:grid-cols-[42%_minmax(0,1fr)]">
              <div className="min-w-0 border-b border-[var(--border-hairline)] p-4 md:border-b-0 md:border-r">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono font-medium text-[var(--text-primary)]">
                    <FileCode2 className="h-3 w-3" /> _redirects
                  </span>
                  <span className="font-mono text-[var(--status-err)]">1 loop · 1 shadow</span>
                </div>
                <div className="mt-3 overflow-x-auto font-mono text-[11.5px] leading-[1.7] text-[var(--text-primary)]">
                  <div className="whitespace-pre text-[var(--text-muted)] italic"># redirect chain</div>
                  <div className="whitespace-pre">/blog/old  /news/old   301</div>
                  <div className="whitespace-pre rounded bg-[var(--status-err-bg)] px-1.5 text-[var(--status-err)]">
                    /docs/*    /learn/:splat 301
                  </div>
                  <div className="whitespace-pre rounded bg-[var(--status-err-bg)] px-1.5 text-[var(--status-err)]">
                    /learn/*   /docs/:splat  301
                  </div>
                  <div className="whitespace-pre rounded bg-[var(--status-warn-bg)] px-1.5 text-[var(--status-warn)]">
                    /*         /index.html   200
                  </div>
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 font-mono text-[11.5px]">
                  <span className="min-w-0 truncate text-[var(--text-primary)]">
                    GET https://myapp.com/docs/intro
                  </span>
                  <span className="shrink-0 rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-err)]">
                    LOOP
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { tag: 'ENTRY', val: '/docs/intro' },
                    { tag: '301', val: '/learn/intro' },
                    { tag: 'LOOP', val: '/docs/intro' },
                  ].map((n, i) => (
                    <div
                      key={i}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 sm:block sm:px-2.5 ${
                        n.tag === 'LOOP'
                          ? 'border-[var(--status-err)]/40 bg-[var(--status-err-bg)]/50'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <div className="shrink-0 font-mono text-[9.5px] font-semibold text-[var(--text-muted)]">
                        {n.tag}
                      </div>
                      <div className="truncate font-mono text-[11px] font-medium text-[var(--text-primary)] sm:mt-1">
                        {n.val}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1 text-[11.5px] text-[var(--text-secondary)] sm:flex-row sm:items-center sm:justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
                    Evaluated locally in 0.14ms
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">Trace · Diagnostics · Translator</span>
                </div>
              </div>
            </div>
            </motion.div>
          </section>

        {/* Section 3a: Problem Marquee */}
        <section aria-label="Common routing bugs" className="pt-20 sm:pt-28">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5, ease: SMOOTH_EASE }}
            className="mx-auto max-w-2xl px-4 text-center"
          >
            <h2 className="text-[28px] font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text-primary)] sm:text-[40px]">
              Everything you are debugging{' '}
              <span className="rt-serif-accent">today.</span>
            </h2>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.6, delay: 0.1, ease: SMOOTH_EASE }}
            className="rt-marquee-wrapper relative mt-8 overflow-hidden py-2"
          >
            <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-[var(--bg-canvas)] to-transparent sm:w-24" />
            <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-[var(--bg-canvas)] to-transparent sm:w-24" />
            <div className="rt-marquee-track gap-3 px-3">
              {[...PROBLEM_PILLS, ...PROBLEM_PILLS].map((pill, idx) => (
                <span
                  key={`${pill}-${idx}`}
                  className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-5 text-[13px] font-medium text-[var(--text-primary)]"
                >
                  {pill}
                </span>
              ))}
            </div>
          </motion.div>
        </section>

        {/* Section 3b: 4-Platform Convergence Diagram */}
        <section id="platforms" aria-label="Supported platforms" className="mx-auto max-w-5xl scroll-mt-16 px-4 pt-20 sm:px-6 sm:pt-28">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55, ease: SMOOTH_EASE }}
            className="mx-auto max-w-2xl text-center"
          >
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)]">
              One debugger instead of four docs
            </span>
            <h2 className="mt-4 text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text-primary)] sm:text-[44px]">
              Four platforms in.{' '}
              <span className="rt-serif-accent">One</span> RouteTrace out.
            </h2>
          </motion.div>

          <div className="mt-12 grid grid-cols-1 items-center gap-6 md:grid-cols-[1fr_92px_auto_92px_1fr] md:gap-0">
            {/* Left: 4 Platforms */}
            <div className="grid grid-cols-2 gap-2.5 md:flex md:flex-col md:gap-3">
              {PLATFORMS.map((p, i) => (
                <motion.div
                  key={p.name}
                  initial={{ opacity: 0, x: -16 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.45, delay: i * 0.06, ease: SMOOTH_EASE }}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-3 transition-transform duration-200 hover:-translate-y-0.5 sm:px-4"
                >
                  <span className="truncate text-[13px] font-semibold text-[var(--text-primary)] sm:text-[13.5px]">
                    {p.name}
                  </span>
                  <code className="hidden shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] sm:inline">
                    {p.file}
                  </code>
                </motion.div>
              ))}
            </div>

            {/* Curved SVG connectors left -> center (draw on scroll) */}
            <svg
              viewBox="0 0 92 240"
              fill="none"
              aria-hidden="true"
              className="hidden h-[240px] w-[92px] md:block"
            >
              {[24, 88, 152, 216].map((y, i) => (
                <motion.path
                  key={y}
                  d={`M 0 ${y} C 46 ${y}, 46 120, 92 120`}
                  stroke="var(--border-strong)"
                  strokeWidth="1.5"
                  initial={{ pathLength: 0, opacity: 0.25 }}
                  whileInView={{ pathLength: 1, opacity: 1 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.7, delay: 0.1 + i * 0.06, ease: SMOOTH_EASE }}
                />
              ))}
            </svg>

            {/* Center Emblem */}
            <motion.div
              initial={{ opacity: 0, scale: 0.88 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.5, delay: 0.18, ease: SMOOTH_EASE }}
              className="mx-auto flex flex-col items-center gap-2"
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-[0_14px_34px_-16px_rgba(9,9,11,0.2)] dark:shadow-none">
                <BrandMark size={44} />
              </div>
              <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
                RouteTrace Engine
              </span>
            </motion.div>

            {/* Curved SVG connectors center -> right (draw on scroll) */}
            <svg
              viewBox="0 0 92 240"
              fill="none"
              aria-hidden="true"
              className="hidden h-[240px] w-[92px] md:block"
            >
              {[24, 88, 152, 216].map((y, i) => (
                <motion.path
                  key={y}
                  d={`M 0 120 C 46 120, 46 ${y}, 92 ${y}`}
                  stroke="var(--border-strong)"
                  strokeWidth="1.5"
                  initial={{ pathLength: 0, opacity: 0.25 }}
                  whileInView={{ pathLength: 1, opacity: 1 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.7, delay: 0.24 + i * 0.06, ease: SMOOTH_EASE }}
                />
              ))}
            </svg>

            {/* Right: 4 Outputs */}
            <div className="grid grid-cols-2 gap-2.5 md:flex md:flex-col md:gap-3">
              {OUTPUTS.map((out, i) => {
                const Icon = out.icon;
                return (
                  <motion.div
                    key={out.label}
                    initial={{ opacity: 0, x: 16 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    transition={{ duration: 0.45, delay: 0.16 + i * 0.06, ease: SMOOTH_EASE }}
                    className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-3 text-[13px] font-semibold text-[var(--text-primary)] transition-transform duration-200 hover:-translate-y-0.5 sm:gap-2.5 sm:px-4 sm:text-[13.5px]"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    <span className="truncate">{out.label}</span>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Sticky Act I–IV Scrollytelling */}
        <IntroScrollytelling onOpenWorkbench={onOpenWorkbench} scrollContainerRef={scrollRef} />

        {/* Section 5a: 4-Column Feature Grid */}
        <section id="features" aria-label="Key features" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5, ease: SMOOTH_EASE }}
            className="mx-auto max-w-2xl text-center"
          >
            <h2 className="text-[28px] font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text-primary)] sm:text-[42px]">
              Built for fast,{' '}
              <span className="rt-serif-accent">honest</span> debugging.
            </h2>
          </motion.div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 22 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.48, delay: i * 0.07, ease: SMOOTH_EASE }}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)]"
                >
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <h3 className="text-[14.5px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
                    {f.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
                    {f.description}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Section 5b: 2-Column FAQ Accordion */}
        <section id="faq" aria-label="Frequently asked questions" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 md:py-24">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[36%_minmax(0,1fr)]">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.5, ease: SMOOTH_EASE }}
            >
              <h2 className="text-[28px] font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text-primary)] sm:text-[38px]">
                Frequently asked{' '}
                <span className="rt-serif-accent">questions.</span>
              </h2>
              <p className="mt-3 text-[14.5px] leading-[1.6] text-[var(--text-secondary)]">
                Clear answers about privacy, supported rule formats, and shareable debug links.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, delay: 0.08, ease: SMOOTH_EASE }}
              className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
            >
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left text-[14.5px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                          className="overflow-hidden"
                        >
                          <p className="px-5 pb-4 text-[13.5px] leading-[1.65] text-[var(--text-secondary)]">
                            {item.a}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </motion.div>
          </div>
        </section>

        {/* Section 5c: Bottom Rounded CTA Card */}
        <section className="px-3 pb-12 sm:px-4 sm:pb-16">
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.55, ease: SMOOTH_EASE }}
            className="rt-hero-gradient mx-auto max-w-[1360px] rounded-[28px] px-6 py-16 text-center text-white sm:px-10 sm:py-20"
          >
            <h2 className="mx-auto max-w-2xl text-[32px] font-bold leading-[1.08] tracking-[-0.03em] text-white sm:text-[50px]">
              Debug your redirects the{' '}
              <span className="rt-serif-accent text-[1.08em]">calm</span> way.
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-[15px] leading-[1.6] text-white/90">
              Start with a clean empty editor—or load a broken sample to see RouteTrace in action.
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={onOpenWorkbench}
                className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-6 text-[14px] font-semibold text-[#09090B] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.28)] transition-all hover:bg-white/95 active:scale-[0.98]"
              >
                <span>Open Workbench</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onTrySample}
                className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/35 bg-white/15 px-6 text-[14px] font-semibold text-white backdrop-blur-sm transition-all hover:bg-white/25 active:scale-[0.98]"
              >
                <span>Try Sample Config</span>
              </button>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Clean Footer */}
      <motion.footer
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: 0.45, ease: SMOOTH_EASE }}
        className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
      >
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-[12.5px] text-[var(--text-muted)] sm:flex-row sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size={22} />
            <span className="font-semibold text-[var(--text-primary)]">RouteTrace</span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">100% client-side — configs never leave your browser</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5">
            <button
              type="button"
              onClick={() => scrollTo('how-it-works')}
              className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => scrollTo('platforms')}
              className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
            >
              Platforms
            </button>
            <button
              type="button"
              onClick={onOpenWorkbench}
              className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
            >
              Workbench
            </button>
            <a
              href="https://github.com/shanx18/RouteTrace-"
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-[var(--text-primary)]"
            >
              GitHub
            </a>
          </div>
        </div>
      </motion.footer>
      </div>
    </MotionConfig>
  );
}
