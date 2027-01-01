import { useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  FileCode2,
  Repeat,
  Share2,
} from 'lucide-react';

interface ActSpec {
  id: string;
  roman: string;
  label: string;
  title: string;
  description: string;
}

const ACTS: ActSpec[] = [
  {
    id: 'act-1',
    roman: 'I',
    label: 'Act I',
    title: 'Paste your config',
    description:
      'Drop in your _redirects, vercel.json, next.config.ts, or nginx.conf. Instant static analysis lights up loops, shadows, and open redirects right in the gutter.',
  },
  {
    id: 'act-2',
    roman: 'II',
    label: 'Act II',
    title: 'Trace any URL',
    description:
      'Enter a path or full URL in the GET bar. RouteTrace evaluates every hop locally and animates the redirect chain or cycle before users hit ERR_TOO_MANY_REDIRECTS.',
  },
  {
    id: 'act-3',
    roman: 'III',
    label: 'Act III',
    title: 'Click to fix',
    description:
      'Select any diagnostic card or hop badge to jump straight to the exact offending line, with a clear flash highlight and plain-English fix guidance.',
  },
  {
    id: 'act-4',
    roman: 'IV',
    label: 'Act IV',
    title: 'Translate & share',
    description:
      'Convert fixed rules across all 4 hosting platforms with honest fidelity warnings, then copy a compressed #share= link for your PR review.',
  },
];

export interface IntroScrollytellingProps {
  onOpenWorkbench: () => void;
  scrollContainerRef?: RefObject<HTMLDivElement | null>;
}

function ActMockup({ actIndex }: { actIndex: number }) {
  if (actIndex === 0) {
    const lines = [
      { n: 1, text: '# Broken SaaS _redirects', cls: 'text-[var(--text-muted)] italic', dot: null },
      { n: 2, text: '/docs/guide   /learn/guide   301', cls: 'text-[var(--text-primary)]', dot: 'err' as const },
      { n: 3, text: '/learn/guide  /docs/guide    301', cls: 'text-[var(--text-primary)]', dot: 'err' as const },
      { n: 4, text: '/blog/:slug   /articles/:slug 302', cls: 'text-[var(--text-primary)]', dot: null },
      { n: 5, text: '/*            /index.html    200', cls: 'text-[var(--text-primary)]', dot: 'warn' as const },
      { n: 6, text: '/pricing      /plans         301', cls: 'text-[var(--text-muted)]', dot: 'warn' as const },
    ];
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)]">
            <FileCode2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            _redirects
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-err)]/25 bg-[var(--status-err-bg)] px-2 py-0.5 text-[var(--status-err)]">
              <AlertOctagon className="h-3 w-3 shrink-0" /> 1 loop
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] px-2 py-0.5 text-[var(--status-warn)]">
              <AlertTriangle className="h-3 w-3 shrink-0" /> 1 shadowed
            </span>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 font-mono text-[12px] leading-[1.7] sm:text-[12.5px]">
          {lines.map((line, i) => (
            <motion.div
              key={line.n}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04, duration: 0.22 }}
              className={`flex min-w-max items-center px-3 ${
                line.dot === 'err'
                  ? 'bg-[var(--status-err-bg)]'
                  : line.dot === 'warn'
                    ? 'bg-[var(--status-warn-bg)]/60'
                    : ''
              }`}
            >
              <span className="flex w-4 shrink-0 items-center justify-center">
                {line.dot === 'err' && <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-err)]" />}
                {line.dot === 'warn' && <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-warn)]" />}
              </span>
              <span className="w-6 shrink-0 select-none pr-2 text-right text-[11px] text-[var(--text-muted)]">
                {line.n}
              </span>
              <span className={`whitespace-pre ${line.cls}`}>{line.text}</span>
            </motion.div>
          ))}
        </div>
        <p className="text-[12px] text-[var(--text-secondary)]">
          Static conflict scanner flags both participating loop lines and the unreachable rule below <code className="font-mono text-[11px] text-[var(--text-primary)]">/*</code> automatically.
        </p>
      </div>
    );
  }

  if (actIndex === 1) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[12px]">
          <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
            GET
          </span>
          <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
            https://myapp.com/docs/guide
          </span>
          <span className="shrink-0 rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-err)]">
            LOOP
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          {[
            { role: 'ENTRY', path: '/docs/guide', status: 'REQ', tone: 'neutral' },
            { role: 'HOP 1', path: '/learn/guide', status: '301', tone: 'warn' },
            { role: 'LOOP', path: '/docs/guide', status: '301', tone: 'err' },
          ].map((node, i) => (
            <motion.div
              key={`${node.role}-${i}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08, duration: 0.24 }}
              className={`rounded-xl border p-3 ${
                node.tone === 'err'
                  ? 'border-[var(--status-err)]/45 bg-[var(--status-err-bg)]/50'
                  : node.tone === 'warn'
                    ? 'border-[var(--status-warn)]/40 bg-[var(--status-warn-bg)]/40'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between font-mono text-[10px] font-semibold">
                <span className="text-[var(--text-secondary)]">{node.role}</span>
                <span
                  className={
                    node.tone === 'err'
                      ? 'text-[var(--status-err)]'
                      : node.tone === 'warn'
                        ? 'text-[var(--status-warn)]'
                        : 'text-[var(--text-muted)]'
                  }
                >
                  {node.status}
                </span>
              </div>
              <div className="mt-2 truncate font-mono text-[12px] font-medium text-[var(--text-primary)]">
                {node.path}
              </div>
            </motion.div>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-3 py-2 text-[12px] text-[var(--status-err)]">
          <Repeat className="h-4 w-4 shrink-0" />
          <span>Infinite redirect cycle detected — 2 redirects = 2 steps · lines 2, 3</span>
        </div>
      </div>
    );
  }

  if (actIndex === 2) {
    return (
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border border-[var(--border-hairline)] border-l-[3px] border-l-[var(--status-err)] bg-[var(--bg-canvas)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-err)]/25 bg-[var(--status-err-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-err)]">
              <AlertOctagon className="h-3 w-3 shrink-0" /> Infinite Loop (2 rules)
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
              Line 2 <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
          <p className="mt-2 text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
            Cycle: <code className="font-mono text-[11.5px] text-[var(--text-primary)]">/docs/guide → /learn/guide → /docs/guide</code>. Point line 2 directly to the final destination.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 font-mono text-[12px] leading-[1.7]">
          <div className="flex min-w-max items-center px-3 text-[var(--text-muted)]">
            <span className="w-6 shrink-0 pr-2 text-right text-[11px]">1</span>
            <span># Docs migration rules</span>
          </div>
          <motion.div
            initial={{ backgroundColor: 'rgba(249, 115, 22, 0.24)' }}
            animate={{ backgroundColor: 'rgba(249, 115, 22, 0.08)' }}
            transition={{ duration: 0.9 }}
            className="flex min-w-max items-center border-l-2 border-l-[#EA580C] px-3 text-[var(--text-primary)]"
          >
            <span className="w-6 shrink-0 pr-2 text-right text-[11px] font-semibold">2</span>
            <span className="whitespace-pre">/docs/guide   /learn/v2/guide  301</span>
          </motion.div>
          <div className="flex min-w-max items-center px-3 text-[var(--status-ok)]">
            <span className="w-6 shrink-0 pr-2 text-right text-[11px]">3</span>
            <span className="whitespace-pre">/learn/guide  /learn/v2/guide  301</span>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--status-ok)]">
          <CheckCircle2 className="h-3.5 w-3.5" /> 0 loops remaining — line jump flashes target rule in place
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
        <div className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-[var(--text-secondary)]">
          <span>_redirects</span>
          <ArrowRight className="h-3 w-3" />
          <span className="font-semibold text-[var(--text-primary)]">vercel.json</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--status-warn)]">
          1 conversion note
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11.5px] leading-[1.6] text-[var(--text-primary)]">
        <pre className="m-0">{`{
  "redirects": [
    { "source": "/docs/guide", "destination": "/learn/v2/guide", "statusCode": 301 }
  ],
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}`}</pre>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--text-secondary)]">
          routetrace.cloud.run/#share=N4IgDg...
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]">
          <Copy className="h-3 w-3" /> Share link
        </span>
      </div>
    </div>
  );
}

const SMOOTH_EASE = [0.22, 1, 0.36, 1] as const;

export function IntroScrollytelling({
  onOpenWorkbench,
  scrollContainerRef,
}: IntroScrollytellingProps) {
  const [activeAct, setActiveAct] = useState(0);
  const actRefs = useRef<Array<HTMLDivElement | null>>([]);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const { scrollYProgress: railProgress } = useScroll({
    target: timelineRef,
    container: scrollContainerRef,
    offset: ['start 72%', 'end 52%'],
  });
  const smoothRailScale = useSpring(railProgress, {
    stiffness: 160,
    damping: 30,
    restDelta: 0.001,
  });

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;

    const rootEl = scrollContainerRef?.current ?? null;
    const stepObs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0) {
          const idx = Number(visible[0].target.getAttribute('data-act-index'));
          if (Number.isFinite(idx)) setActiveAct(idx);
        }
      },
      { root: rootEl, rootMargin: '-28% 0px -38% 0px', threshold: [0.15, 0.45, 0.75] },
    );

    actRefs.current.forEach((el) => {
      if (el) stepObs.observe(el);
    });

    return () => {
      stepObs.disconnect();
    };
  }, [scrollContainerRef]);

  const currentAct = ACTS[activeAct] ?? ACTS[0];

  const handleSelectAct = (idx: number) => {
    setActiveAct(idx);
    const target = actRefs.current[idx];
    if (target && window.innerWidth >= 1024) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <section
      id="how-it-works"
      aria-label="How RouteTrace works"
      className="relative mx-auto w-full max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6 md:py-28"
    >
      {/* Section Header */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.3 }}
        transition={{ duration: 0.55, ease: SMOOTH_EASE }}
        className="mx-auto max-w-2xl text-center"
      >
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)]">
          How it works
        </span>
        <h2 className="mt-4 text-[30px] font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text-primary)] sm:text-[42px]">
          From broken rule to fix in{' '}
          <span className="rt-serif-accent">four</span> acts.
        </h2>
        <p className="mt-3 text-[15px] leading-[1.6] text-[var(--text-secondary)] sm:text-[16px]">
          Scroll through a real redirect debugging session—or skip straight into the empty Workbench.
        </p>
      </motion.div>

      {/* Mobile / Tablet compact Act Switcher */}
      <div className="mt-8 flex items-center gap-1 overflow-x-auto rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
        {ACTS.map((act, idx) => {
          const isActive = activeAct === idx;
          return (
            <button
              key={act.id}
              type="button"
              onClick={() => setActiveAct(idx)}
              className={`relative min-h-[40px] flex-1 shrink-0 cursor-pointer whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                isActive
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-act-pill"
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="lg-active-lens absolute inset-0 rounded-full"
                />
              )}
              <span className="relative z-10">{act.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile active narrative card */}
      <div className="mt-4 lg:hidden">
        <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentAct.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: SMOOTH_EASE }}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  {currentAct.label}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {activeAct + 1} / {ACTS.length}
                </span>
              </div>
              <h3 className="mt-3 text-[18px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                {currentAct.title}
              </h3>
              <p className="mt-1.5 text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                {currentAct.description}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Two-Column Desktop Sticky Scrollytelling (35% left narrative / 65% sticky mockup) */}
      <div className="mt-6 grid grid-cols-1 gap-8 lg:mt-14 lg:grid-cols-[35%_minmax(0,1fr)] lg:gap-12">
        {/* Left Narrative Column (Desktop) */}
        <div ref={timelineRef} className="relative hidden lg:flex lg:flex-col">
          {/* Continuous scroll-linked vertical progress rail */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-12 left-[15px] top-12 w-[2px] overflow-hidden rounded-full bg-[var(--border-hairline)]"
          >
            <motion.div
              style={{ scaleY: smoothRailScale, transformOrigin: 'top' }}
              className="h-full w-full bg-[var(--brand-primary)]"
            />
          </div>

          {ACTS.map((act, idx) => {
            const isActive = activeAct === idx;
            return (
              <motion.div
                key={act.id}
                ref={(el) => {
                  actRefs.current[idx] = el;
                }}
                data-act-index={idx}
                onClick={() => handleSelectAct(idx)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectAct(idx);
                  }
                }}
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.48, delay: idx * 0.05, ease: SMOOTH_EASE }}
                className="group relative flex min-h-[250px] cursor-pointer items-center gap-5 py-8 text-left"
              >
                {/* Step Node */}
                <div className="relative z-10 flex shrink-0 flex-col items-center">
                  <motion.div
                    animate={{
                      scale: isActive ? 1.08 : 1,
                    }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold transition-colors duration-200 ${
                      isActive
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-canvas)] shadow-[0_0_0_4px_var(--bg-canvas)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {act.roman}
                  </motion.div>
                </div>

                {/* Narrative Copy */}
                <div
                  className={`transition-all duration-300 ${
                    isActive
                      ? 'translate-x-1 opacity-100'
                      : 'translate-x-0 opacity-45 group-hover:opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                      {act.label}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {idx + 1} / {ACTS.length}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                    {act.title}
                  </h3>
                  <p className="mt-2 text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                    {act.description}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Right Sticky Live Browser Mockup */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.55, ease: SMOOTH_EASE }}
          className="lg:sticky lg:top-24 lg:self-start"
        >
          <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-[0_24px_64px_-32px_rgba(9,9,11,0.18)] dark:shadow-none">
            {/* Browser Chrome */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2.5 sm:px-4">
              <div className="hidden items-center gap-1.5 sm:flex">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="min-w-0 truncate rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                routetrace.cloud.run · {currentAct.label}
              </div>
              <div className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                <Share2 className="hidden h-3 w-3 sm:block" /> {activeAct + 1}/{ACTS.length}
              </div>
            </div>

            {/* Animated Act Body */}
            <div className="min-h-[300px] p-4 sm:min-h-[340px] sm:p-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentAct.id}
                  initial={{ opacity: 0, y: 14, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.985 }}
                  transition={{ duration: 0.3, ease: SMOOTH_EASE }}
                >
                  <ActMockup actIndex={activeAct} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Section-scoped Skip Demo pill — unobstructed below the mockup on mobile/tablet, floating sticky inside #how-it-works on desktop */}
      <div className="pointer-events-none static z-30 mt-4 flex justify-end lg:sticky lg:bottom-6 lg:mt-6">
        <button
          type="button"
          onClick={onOpenWorkbench}
          aria-label="Skip demo and open Workbench"
          className="rt-btn-primary pointer-events-auto inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold shadow-[0_12px_32px_-12px_rgba(9,9,11,0.35)] sm:h-11 sm:text-[13px]"
        >
          <span>Skip demo</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </section>
  );
}
