import { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  AlertOctagon,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Code2,
  CornerDownRight,
  ExternalLink,
  GitCommitHorizontal,
  Info,
  Repeat,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { TraceHop, TraceResult } from '../engine/types';

export interface TraceWaterfallProps {
  trace: TraceResult;
  onJumpToLine: (line: number) => void;
}

type HopTone = 'emerald' | 'amber' | 'rose' | 'cyan' | 'indigo' | 'zinc';

function getHopTone(hop: TraceHop): HopTone {
  if (hop.kind === 'loop-detected' || hop.kind === 'max-hops') return 'rose';
  if (hop.kind === 'external') return 'cyan';
  if (hop.kind === 'rewrite' || hop.kind === 'passthrough') return 'emerald';
  if (hop.kind === 'status') {
    if (hop.statusCode >= 400) return 'rose';
    if (hop.statusCode >= 300) return 'amber';
    return 'emerald';
  }
  if (hop.kind === 'redirect' || (hop.statusCode >= 300 && hop.statusCode < 400)) {
    return 'amber';
  }
  return 'indigo';
}

function getStepLabel(hop: TraceHop, index: number, total: number): string {
  if (hop.kind === 'loop-detected') return 'LOOP';
  if (hop.kind === 'max-hops') return 'LIMIT';
  if (hop.kind === 'external') return 'EXTERNAL';
  if (index === total - 1 && (hop.kind === 'passthrough' || hop.kind === 'rewrite' || hop.kind === 'status')) {
    return 'FINAL';
  }
  return `HOP ${hop.step}`;
}

function getStatusLabel(hop: TraceHop): string {
  if (hop.kind === 'loop-detected') return `${hop.statusCode} LOOP`;
  if (hop.kind === 'max-hops') return `${hop.statusCode} MAX HOPS`;
  if (hop.kind === 'rewrite') return `${hop.statusCode} REWRITE`;
  if (hop.kind === 'passthrough') return `${hop.statusCode} ORIGIN`;
  if (hop.kind === 'external') return `${hop.statusCode} EXTERNAL`;
  if (hop.kind === 'status') return `${hop.statusCode} STATUS`;
  return String(hop.statusCode);
}

function extractHost(url: string): string | null {
  try {
    if (/^https?:\/\//i.test(url)) return new URL(url).host;
    if (url.startsWith('//')) return new URL(`https:${url}`).host;
  } catch {
    return null;
  }
  return null;
}

const TONE_DOT: Record<HopTone, string> = {
  emerald:
    'bg-emerald-500 ring-emerald-500/20 dark:bg-emerald-400 dark:ring-emerald-400/20 shadow-[0_0_12px_rgba(16,185,129,0.45)]',
  amber:
    'bg-amber-500 ring-amber-500/20 dark:bg-amber-400 dark:ring-amber-400/20 shadow-[0_0_12px_rgba(245,158,11,0.4)]',
  rose:
    'bg-rose-500 ring-rose-500/25 dark:bg-rose-500 dark:ring-rose-500/25 shadow-[0_0_14px_rgba(244,63,94,0.55)]',
  cyan:
    'bg-cyan-500 ring-cyan-500/20 dark:bg-cyan-400 dark:ring-cyan-400/20 shadow-[0_0_12px_rgba(6,182,212,0.4)]',
  indigo:
    'bg-indigo-500 ring-indigo-500/20 dark:bg-indigo-400 dark:ring-indigo-400/20 shadow-[0_0_12px_rgba(99,102,241,0.45)]',
  zinc: 'bg-zinc-400 ring-zinc-400/20 dark:bg-zinc-500 dark:ring-zinc-500/20',
};

const TONE_BADGE: Record<HopTone, string> = {
  emerald:
    'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30',
  amber:
    'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300 dark:border-amber-500/30',
  rose:
    'bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300 dark:border-rose-500/35',
  cyan:
    'bg-cyan-500/10 text-cyan-700 border-cyan-500/25 dark:text-cyan-300 dark:border-cyan-500/30',
  indigo:
    'bg-indigo-500/10 text-indigo-700 border-indigo-500/25 dark:text-indigo-300 dark:border-indigo-500/30',
  zinc:
    'bg-zinc-100 text-zinc-700 border-zinc-300 dark:bg-zinc-800/80 dark:text-zinc-300 dark:border-zinc-700',
};

const TONE_CARD_ACCENT: Record<HopTone, string> = {
  emerald: 'border-l-emerald-500/80 dark:border-l-emerald-400/80',
  amber: 'border-l-amber-500/80 dark:border-l-amber-400/80',
  rose: 'border-l-rose-500 dark:border-l-rose-500 border-rose-500/35 dark:border-rose-500/35',
  cyan: 'border-l-cyan-500/80 dark:border-l-cyan-400/80',
  indigo: 'border-l-indigo-500/80 dark:border-l-indigo-400/80',
  zinc: 'border-l-zinc-400 dark:border-l-zinc-600',
};

const TONE_NOTE: Record<HopTone, string> = {
  emerald:
    'bg-emerald-500/[0.06] border-emerald-500/20 text-emerald-800 dark:text-emerald-200',
  amber:
    'bg-amber-500/[0.06] border-amber-500/20 text-amber-800 dark:text-amber-200',
  rose:
    'bg-rose-500/[0.08] border-rose-500/25 text-rose-800 dark:text-rose-200',
  cyan:
    'bg-cyan-500/[0.06] border-cyan-500/20 text-cyan-800 dark:text-cyan-200',
  indigo:
    'bg-indigo-500/[0.06] border-indigo-500/20 text-indigo-800 dark:text-indigo-200',
  zinc:
    'bg-zinc-100/80 border-zinc-200 text-zinc-700 dark:bg-zinc-800/40 dark:border-zinc-700/60 dark:text-zinc-300',
};

const TONE_RAIL: Record<HopTone, string> = {
  emerald: 'from-emerald-500/60 to-zinc-300 dark:from-emerald-400/50 dark:to-[#27272A]',
  amber: 'from-amber-500/60 to-zinc-300 dark:from-amber-400/50 dark:to-[#27272A]',
  rose: 'from-rose-500/70 to-rose-500/20 dark:from-rose-500/60 dark:to-rose-500/15',
  cyan: 'from-cyan-500/60 to-zinc-300 dark:from-cyan-400/50 dark:to-[#27272A]',
  indigo: 'from-indigo-500/60 to-zinc-300 dark:from-indigo-400/50 dark:to-[#27272A]',
  zinc: 'from-zinc-300 to-zinc-200 dark:from-zinc-700 dark:to-[#27272A]',
};

export function TraceWaterfall({ trace, onJumpToLine }: TraceWaterfallProps) {
  const animationKey = useMemo(
    () =>
      `${trace.initialUrl}|${trace.outcome}|${trace.finalStatus}|${trace.hops
        .map((h) => `${h.step}:${h.statusCode}:${h.matchedRule?.line ?? 0}`)
        .join(',')}`,
    [trace],
  );

  const externalHost = useMemo(
    () => (trace.outcome === 'external-redirect' ? extractHost(trace.finalUrl) : null),
    [trace.outcome, trace.finalUrl],
  );

  const finalRewrite =
    trace.outcome === 'final-match' &&
    trace.finalStatus === 200 &&
    trace.hops.some((h) => h.kind === 'rewrite');

  return (
    <div className="flex flex-col gap-4">
      {/* Top Outcome Summary Banner */}
      <OutcomeBanner
        trace={trace}
        externalHost={externalHost}
        finalRewrite={finalRewrite}
        onJumpToLine={onJumpToLine}
      />

      {/* Waterfall Steps Timeline */}
      {trace.hops.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#e4e4e7] bg-white px-6 py-10 text-center dark:border-[#27272A] dark:bg-black">
          <GitCommitHorizontal className="mb-2 h-6 w-6 text-zinc-400 dark:text-zinc-500" />
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            No routing hops evaluated
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Enter a request URL above to trace it through your routing rules.
          </p>
        </div>
      ) : (
        <div key={animationKey} className="relative flex flex-col">
          {trace.hops.map((hop, index) => {
            const tone = getHopTone(hop);
            const isLast = index === trace.hops.length - 1;
            const stepLabel = getStepLabel(hop, index, trace.hops.length);
            const statusLabel = getStatusLabel(hop);
            const paramEntries = Object.entries(hop.params);
            const hopExternalHost =
              hop.kind === 'external' ? extractHost(hop.outputUrl) : null;
            const isSameUrl = hop.inputUrl === hop.outputUrl;

            return (
              <motion.div
                key={`${hop.step}-${hop.inputUrl}-${hop.statusCode}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.24,
                  delay: Math.min(index * 0.05, 0.3),
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="relative flex gap-3.5"
              >
                {/* Vertical connector rail + step dot */}
                <div className="relative flex w-5 shrink-0 flex-col items-center">
                  {/* Top connector segment */}
                  <div
                    className={`h-5 w-px ${
                      index === 0 ? 'bg-transparent' : 'bg-zinc-200 dark:bg-[#27272A]'
                    }`}
                  />
                  {/* Step dot */}
                  <div
                    className={`relative z-10 h-3 w-3 shrink-0 rounded-full ring-4 ${TONE_DOT[tone]} ${
                      hop.kind === 'loop-detected' ? 'animate-pulse' : ''
                    }`}
                  />
                  {/* Bottom connector segment */}
                  {!isLast && (
                    <div
                      className={`mt-1 w-px flex-1 bg-gradient-to-b ${TONE_RAIL[tone]}`}
                    />
                  )}
                </div>

                {/* Hop Card */}
                <div
                  className={`lg-panel group mb-3 flex-1 overflow-hidden rounded-2xl border border-l-[3px] p-3.5 transition-all hover:brightness-[1.03] ${TONE_CARD_ACCENT[tone]} ${
                    isLast ? 'mb-0' : ''
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Step badge */}
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase ${
                          hop.kind === 'loop-detected' || hop.kind === 'max-hops'
                            ? 'border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : stepLabel === 'FINAL'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-[#27272A] dark:bg-zinc-900 dark:text-zinc-400'
                        }`}
                      >
                        {hop.kind === 'loop-detected' && <Repeat className="h-2.5 w-2.5" />}
                        {hop.kind === 'external' && <ExternalLink className="h-2.5 w-2.5" />}
                        {hop.kind === 'rewrite' && <Sparkles className="h-2.5 w-2.5" />}
                        {stepLabel}
                      </span>

                      {/* Status code pill */}
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight ${TONE_BADGE[tone]}`}
                      >
                        {statusLabel}
                      </span>

                      {/* Force badge */}
                      {hop.matchedRule?.force && (
                        <span
                          title="Force flag overrides existing static files"
                          className="inline-flex items-center gap-0.5 rounded-md border border-indigo-500/25 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                        >
                          <Zap className="h-2.5 w-2.5" />
                          force
                        </span>
                      )}

                      {/* Query preserved badge */}
                      {hop.queryPreserved && (
                        <span className="inline-flex items-center rounded-md border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
                          ?query preserved
                        </span>
                      )}
                    </div>

                    {/* Clickable Line X button */}
                    {hop.matchedRule ? (
                      <button
                        type="button"
                        onClick={() => onJumpToLine(hop.matchedRule!.line)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 transition-all hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-[#27272A] dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-500/45 dark:hover:bg-[rgba(99,102,241,0.12)] dark:hover:text-indigo-300"
                        title={`Jump to line ${hop.matchedRule.line} in config editor`}
                      >
                        <Code2 className="h-3 w-3 opacity-70" />
                        <span>Line {hop.matchedRule.line}</span>
                        <ArrowUpRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </button>
                    ) : (
                      <span className="inline-flex items-center rounded-md border border-zinc-200/80 bg-zinc-50 px-2 py-0.5 font-mono text-[10px] text-zinc-500 dark:border-[#27272A] dark:bg-zinc-900/60 dark:text-zinc-500">
                        {hop.kind === 'passthrough' ? 'No rule matched' : 'System'}
                      </span>
                    )}
                  </div>

                  {/* URL Transition Row */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-[#e4e4e7] bg-white px-2.5 py-2 font-mono text-xs dark:border-[#27272A] dark:bg-black">
                    <span
                      className="break-all text-zinc-700 dark:text-zinc-200"
                      title={hop.inputUrl}
                    >
                      {hop.inputUrl}
                    </span>

                    {!isSameUrl && (
                      <>
                        <ArrowRight
                          className={`h-3.5 w-3.5 shrink-0 ${
                            tone === 'rose'
                              ? 'text-rose-500'
                              : tone === 'amber'
                                ? 'text-amber-500'
                                : tone === 'cyan'
                                  ? 'text-cyan-500'
                                  : 'text-emerald-500'
                          }`}
                        />
                        <span
                          className={`break-all font-medium ${
                            tone === 'rose'
                              ? 'text-rose-700 dark:text-rose-300'
                              : tone === 'amber'
                                ? 'text-amber-700 dark:text-amber-300'
                                : tone === 'cyan'
                                  ? 'text-cyan-700 dark:text-cyan-300'
                                  : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                          title={hop.outputUrl}
                        >
                          {hop.outputUrl}
                        </span>
                        {hopExternalHost && (
                          <span className="inline-flex items-center gap-1 rounded border border-cyan-500/25 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
                            <ExternalLink className="h-2.5 w-2.5" />
                            {hopExternalHost}
                          </span>
                        )}
                      </>
                    )}

                    {isSameUrl && hop.kind === 'passthrough' && (
                      <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        unchanged
                      </span>
                    )}
                  </div>

                  {/* Source Rule Snippet Preview */}
                  {hop.matchedRule && (() => {
                    const rawTrimmed = hop.matchedRule.raw?.trim() ?? '';
                    const isMultilineOrBrace =
                      !rawTrimmed || rawTrimmed.includes('\n') || rawTrimmed === '{' || rawTrimmed.startsWith('{');
                    const displaySnippet = isMultilineOrBrace
                      ? `${hop.matchedRule.source}  →  ${hop.matchedRule.destination}  (${hop.matchedRule.statusCode})`
                      : rawTrimmed;
                    return (
                      <div className="mt-2 flex items-start gap-2 text-[11px]">
                        <CornerDownRight className="mt-0.5 h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                        <code
                          className="block flex-1 overflow-x-auto whitespace-pre rounded-md border border-[#e4e4e7] bg-white px-2 py-1 font-mono text-[11px] leading-relaxed text-zinc-800 dark:border-[#27272A] dark:bg-black dark:text-zinc-200"
                          title={displaySnippet}
                        >
                          {displaySnippet}
                        </code>
                      </div>
                    );
                  })()}

                  {/* Captured URL Parameters */}
                  {paramEntries.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-500">
                        Params
                      </span>
                      {paramEntries.map(([key, value]) => (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-700 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300"
                        >
                          <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                            {key}
                          </span>
                          <span className="opacity-50">=</span>
                          <span className={value === '' ? 'italic opacity-60' : ''}>
                            {value === '' ? '(empty)' : value}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Optional Note Callout */}
                  {hop.note && (
                    <div
                      className={`mt-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-xs leading-relaxed ${TONE_NOTE[tone]}`}
                    >
                      {tone === 'rose' ? (
                        <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : tone === 'emerald' ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : tone === 'amber' ? (
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{hop.note}</span>
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface OutcomeBannerProps {
  trace: TraceResult;
  externalHost: string | null;
  finalRewrite: boolean;
  onJumpToLine: (line: number) => void;
}

function OutcomeBanner({
  trace,
  externalHost,
  finalRewrite,
  onJumpToLine,
}: OutcomeBannerProps) {
  if (trace.outcome === 'loop') {
    return (
      <div className="rounded-xl border border-rose-500/50 bg-white p-3.5 dark:border-rose-500/55 dark:bg-black">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-400">
              <AlertOctagon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-rose-900 dark:text-rose-200">
                  Infinite Redirect Loop
                </h3>
                <span className="rounded-md border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-800 dark:text-rose-300">
                  ERR_TOO_MANY_REDIRECTS
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-800 dark:text-zinc-300">
                Request cycles back to{' '}
                <code className="rounded bg-rose-500/12 px-1 py-0.5 font-mono text-[11px] font-medium text-rose-900 dark:text-rose-200">
                  {trace.loopStartStep === 0
                    ? 'initial URL'
                    : `hop ${trace.loopStartStep}`}
                </code>{' '}
                after {trace.totalRedirects}{' '}
                {trace.totalRedirects === 1 ? 'redirect' : 'redirects'}. Browsers will abort
                this request.
              </p>

              {trace.loopLines.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                    Loop lines:
                  </span>
                  {trace.loopLines.map((line) => (
                    <button
                      key={line}
                      type="button"
                      onClick={() => onJumpToLine(line)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-500/40 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-800 transition-colors hover:bg-rose-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 dark:bg-black dark:text-rose-300 dark:hover:bg-rose-500 dark:hover:text-white"
                    >
                      Line {line}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <span className="shrink-0 self-start whitespace-nowrap rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-900 dark:text-rose-200">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  if (trace.outcome === 'max-hops') {
    return (
      <div className="rounded-xl border border-rose-500/50 bg-white p-3.5 dark:border-rose-500/55 dark:bg-black">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-400">
              <AlertOctagon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-rose-900 dark:text-rose-200">
                  Max Redirect Hops Exceeded
                </h3>
                <span className="rounded-md border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-800 dark:text-rose-300">
                  ERR_TOO_MANY_REDIRECTS
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-800 dark:text-zinc-300">
                Trace stopped after {trace.totalRedirects} hops without reaching a terminal
                response.
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-900 dark:text-rose-200">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  if (trace.outcome === 'external-redirect') {
    return (
      <div className="rounded-xl border border-amber-500/45 bg-white p-3.5 dark:border-amber-500/45 dark:bg-black">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/12 text-cyan-800 dark:text-cyan-300">
              <ExternalLink className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-amber-900 dark:text-amber-200">
                  External Redirect
                </h3>
                <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                  HTTP {trace.finalStatus}
                </span>
                {externalHost && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-800 dark:text-cyan-300">
                    {externalHost}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-800 dark:text-zinc-300">
                Leaves the current origin after {trace.totalRedirects}{' '}
                {trace.totalRedirects === 1 ? 'hop' : 'hops'}. Tracing stops at the external
                boundary:{' '}
                <code className="break-all rounded bg-cyan-500/10 px-1 py-0.5 font-mono text-[11px] text-cyan-900 dark:text-cyan-200">
                  {trace.finalUrl}
                </code>
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-900 dark:text-amber-200">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  if (trace.outcome === 'final-match') {
    const isErrorStatus = trace.finalStatus >= 400;
    const isRedirectFinal = trace.finalStatus >= 300 && trace.finalStatus < 400;
    const bannerClass = isErrorStatus
      ? 'border-rose-500/50 bg-white dark:border-rose-500/55 dark:bg-black'
      : isRedirectFinal
        ? 'border-amber-500/45 bg-white dark:border-amber-500/45 dark:bg-black'
        : 'border-emerald-500/45 bg-white dark:border-emerald-500/45 dark:bg-black';
    const iconClass = isErrorStatus
      ? 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-400'
      : isRedirectFinal
        ? 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
        : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400';

    return (
      <div className={`rounded-xl border p-3.5 ${bannerClass}`}>
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${iconClass}`}
            >
              {isErrorStatus ? (
                <AlertOctagon className="h-4 w-4" />
              ) : finalRewrite ? (
                <Sparkles className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3
                  className={`text-sm font-semibold tracking-tight ${
                    isErrorStatus
                      ? 'text-rose-900 dark:text-rose-200'
                      : isRedirectFinal
                        ? 'text-amber-900 dark:text-amber-200'
                        : 'text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {finalRewrite
                    ? 'Resolved via 200 Rewrite'
                    : isErrorStatus
                      ? `Terminated with HTTP ${trace.finalStatus}`
                      : 'Clean Match'}
                </h3>
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    isErrorStatus
                      ? TONE_BADGE.rose
                      : isRedirectFinal
                        ? TONE_BADGE.amber
                        : TONE_BADGE.emerald
                  }`}
                >
                  {finalRewrite ? '200 REWRITE' : `HTTP ${trace.finalStatus}`}
                </span>
                {trace.totalRedirects > 0 && (
                  <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-900 dark:text-amber-300">
                    {trace.totalRedirects}{' '}
                    {trace.totalRedirects === 1 ? 'redirect' : 'redirects'}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-800 dark:text-zinc-300">
                Lands on{' '}
                <code className="break-all rounded border border-[#e4e4e7] bg-white px-1 py-0.5 font-mono text-[11px] font-medium text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-white">
                  {trace.finalUrl}
                </code>
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-md border border-[#e4e4e7] bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:border-[#27272a] dark:bg-black dark:text-zinc-300">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  // Passthrough
  return (
    <div className="rounded-xl border border-emerald-500/40 bg-white p-3.5 dark:border-[#1f1f23] dark:bg-black">
      <div className="flex flex-nowrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-white">
                Direct Origin Passthrough
              </h3>
              <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                200 OK
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-800 dark:text-zinc-300">
              No redirect or rewrite rules matched{' '}
              <code className="break-all rounded border border-[#e4e4e7] bg-white px-1 py-0.5 font-mono text-[11px] text-zinc-950 dark:border-[#27272a] dark:bg-black dark:text-white">
                {trace.initialUrl}
              </code>
              . Served directly from static assets or origin.
            </p>
          </div>
        </div>
        <span className="shrink-0 self-start whitespace-nowrap rounded-md border border-[#e4e4e7] bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:border-[#27272a] dark:bg-black dark:text-zinc-300">
          {trace.durationMs.toFixed(2)}ms
        </span>
      </div>
    </div>
  );
}
