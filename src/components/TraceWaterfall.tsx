import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertOctagon,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  CornerDownRight,
  ExternalLink,
  GitCommitHorizontal,
  Info,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { buildReplaySteps, type ReplayStep } from '../engine/replay';
import type {
  NearMatchEntry,
  NearMatchReason,
  TraceHop,
  TraceResult,
  TraceResultType,
} from '../engine/types';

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
  emerald: 'bg-[var(--status-ok)] ring-[var(--status-ok-bg)]',
  amber: 'bg-[var(--status-warn)] ring-[var(--status-warn-bg)]',
  rose: 'bg-[var(--status-err)] ring-[var(--status-err-bg)]',
  cyan: 'bg-[var(--status-info)] ring-[var(--status-info-bg)]',
  indigo: 'bg-[var(--brand-primary)] ring-[var(--brand-primary-tint)]',
  zinc: 'bg-[var(--text-muted)] ring-[var(--bg-subtle)]',
};

const TONE_BADGE: Record<HopTone, string> = {
  emerald: 'bg-[var(--status-ok-bg)] text-[var(--status-ok)] border-[var(--status-ok)]/25',
  amber: 'bg-[var(--status-warn-bg)] text-[var(--status-warn)] border-[var(--status-warn)]/25',
  rose: 'bg-[var(--status-err-bg)] text-[var(--status-err)] border-[var(--status-err)]/25',
  cyan: 'bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]/25',
  indigo: 'bg-[var(--brand-primary-tint)] text-[var(--text-primary)] border-[var(--border-hairline)]',
  zinc: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]',
};

const TONE_CARD_ACCENT: Record<HopTone, string> = {
  emerald: 'border-l-[var(--status-ok)]',
  amber: 'border-l-[var(--status-warn)]',
  rose: 'border-l-[var(--status-err)] border-[var(--status-err)]/35',
  cyan: 'border-l-[var(--status-info)]',
  indigo: 'border-l-[var(--brand-primary)]',
  zinc: 'border-l-[var(--border-strong)]',
};

const TONE_NOTE: Record<HopTone, string> = {
  emerald: 'bg-[var(--status-ok-bg)] border-[var(--status-ok)]/20 text-[var(--text-primary)]',
  amber: 'bg-[var(--status-warn-bg)] border-[var(--status-warn)]/20 text-[var(--text-primary)]',
  rose: 'bg-[var(--status-err-bg)] border-[var(--status-err)]/20 text-[var(--text-primary)]',
  cyan: 'bg-[var(--status-info-bg)] border-[var(--status-info)]/20 text-[var(--text-primary)]',
  indigo: 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)]',
  zinc: 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]',
};

const TONE_RAIL: Record<HopTone, string> = {
  emerald: 'from-[var(--border-strong)] to-[var(--border-hairline)]',
  amber: 'from-[var(--border-strong)] to-[var(--border-hairline)]',
  rose: 'from-[var(--status-err)]/60 to-[var(--status-err)]/20',
  cyan: 'from-[var(--border-strong)] to-[var(--border-hairline)]',
  indigo: 'from-[var(--border-strong)] to-[var(--border-hairline)]',
  zinc: 'from-[var(--border-strong)] to-[var(--border-hairline)]',
};

export function TraceWaterfall({ trace, onJumpToLine }: TraceWaterfallProps) {
  const animationKey = useMemo(
    () =>
      `${trace.initialUrl}|${trace.outcome}|${trace.finalStatus}|${trace.hops
        .map((h) => `${h.step}:${h.statusCode}:${h.matchedRule?.line ?? 0}`)
        .join(',')}`,
    [trace],
  );

  const replaySteps = useMemo(() => buildReplaySteps(trace), [trace]);
  const [replayOpen, setReplayOpen] = useState(true);
  const [replayIndex, setReplayIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStepped, setHasStepped] = useState(false);

  // Reset replay cleanly whenever the trace changes (new URL or config)
  useEffect(() => {
    setReplayIndex(0);
    setIsPlaying(false);
    setHasStepped(false);
  }, [animationKey]);

  // Auto-advance playback with guaranteed interval cleanup & pause at final step
  useEffect(() => {
    if (!isPlaying) return;
    if (replaySteps.length <= 1 || replayIndex >= replaySteps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const next = Math.min(replayIndex + 1, replaySteps.length - 1);
      setReplayIndex(next);
      if (next >= replaySteps.length - 1) {
        setIsPlaying(false);
      }
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [isPlaying, replayIndex, replaySteps.length]);

  const handleTogglePlay = () => {
    if (replaySteps.length === 0) return;
    setReplayOpen(true);
    setHasStepped(true);
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (replayIndex >= replaySteps.length - 1) {
      setReplayIndex(0);
    }
    if (replaySteps.length > 1) {
      setIsPlaying(true);
    }
  };

  const handlePrevStep = () => {
    setIsPlaying(false);
    setReplayOpen(true);
    setHasStepped(true);
    setReplayIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNextStep = () => {
    setIsPlaying(false);
    setReplayOpen(true);
    setHasStepped(true);
    setReplayIndex((prev) => Math.min(replaySteps.length - 1, prev + 1));
  };

  const handleResetReplay = () => {
    setIsPlaying(false);
    setHasStepped(false);
    setReplayIndex(0);
  };

  const externalHost = useMemo(
    () => (trace.outcome === 'external-redirect' ? extractHost(trace.finalUrl) : null),
    [trace.outcome, trace.finalUrl],
  );

  const finalRewrite =
    trace.outcome === 'final-match' &&
    trace.finalStatus === 200 &&
    trace.hops.some((h) => h.kind === 'rewrite');

  const activeHighlightIndex = hasStepped || isPlaying ? replayIndex : -1;

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4">
      {/* Top Outcome Summary Banner */}
      <OutcomeBanner
        trace={trace}
        externalHost={externalHost}
        finalRewrite={finalRewrite}
        onJumpToLine={onJumpToLine}
      />

      {/* Input Warnings (scheme-less URL normalized / #hash fragment ignored) */}
      {trace.warnings.length > 0 && (
        <div className="flex min-w-0 max-w-full flex-col gap-1.5 rounded-xl border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-warn)]">
          {trace.warnings.map((w, idx) => (
            <div key={idx} className="flex min-w-0 items-start gap-2">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible Redirect Replay Playback Strip */}
      {replaySteps.length > 0 && (
        <RedirectReplayStrip
          steps={replaySteps}
          activeIndex={replayIndex}
          isOpen={replayOpen}
          isPlaying={isPlaying}
          onToggleOpen={() => setReplayOpen((prev) => !prev)}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrevStep}
          onNext={handleNextStep}
          onReset={handleResetReplay}
          onJumpToLine={onJumpToLine}
        />
      )}

      {/* Waterfall Steps Timeline */}
      {trace.hops.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-10 text-center">
          <GitCommitHorizontal className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No routing hops evaluated
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Enter a request URL above to trace it through your routing rules.
          </p>
        </div>
      ) : (
        <div key={animationKey} className="relative flex flex-col">
          {trace.hops.map((hop, index) => {
            const tone = getHopTone(hop);
            const isLast = index === trace.hops.length - 1;
            const isReplayActive = activeHighlightIndex === index;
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
                      index === 0 ? 'bg-transparent' : 'bg-[var(--border-hairline)]'
                    }`}
                  />
                  {/* Step dot */}
                  <div
                    className={`relative z-10 h-3 w-3 shrink-0 rounded-full ring-4 ${TONE_DOT[tone]} ${
                      hop.kind === 'loop-detected' ? 'animate-pulse' : ''
                    } ${isReplayActive ? 'scale-110' : ''}`}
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
                  data-replay-active={isReplayActive ? 'true' : undefined}
                  className={`group mb-3 min-w-0 flex-1 overflow-hidden rounded-2xl border border-l-[3px] bg-[var(--bg-canvas)] p-3.5 transition-all duration-150 ${
                    isReplayActive
                      ? 'border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/35'
                      : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  } ${TONE_CARD_ACCENT[tone]} ${isLast ? 'mb-0' : ''}`}
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Step badge */}
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase ${
                          hop.kind === 'loop-detected' || hop.kind === 'max-hops'
                            ? 'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]'
                            : stepLabel === 'FINAL'
                              ? 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {hop.kind === 'loop-detected' && <Repeat className="h-2.5 w-2.5" />}
                        {hop.kind === 'external' && <ExternalLink className="h-2.5 w-2.5" />}
                        {hop.kind === 'rewrite' && <Sparkles className="h-2.5 w-2.5" />}
                        {stepLabel}
                      </span>

                      {/* Status code pill */}
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight ${TONE_BADGE[tone]}`}
                      >
                        {statusLabel}
                      </span>

                      {/* Force badge */}
                      {hop.matchedRule?.force && (
                        <span
                          title="Force flag overrides existing static files"
                          className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-primary)]"
                        >
                          <Zap className="h-2.5 w-2.5" />
                          force
                        </span>
                      )}

                      {/* Query preserved badge */}
                      {hop.queryPreserved && (
                        <span className="inline-flex items-center rounded-full border border-[var(--status-info)]/25 bg-[var(--status-info-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--status-info)]">
                          ?query preserved
                        </span>
                      )}
                    </div>

                    {/* Clickable Line X button */}
                    {hop.matchedRule ? (
                      <button
                        type="button"
                        onClick={() => onJumpToLine(hop.matchedRule!.line)}
                        className="rt-btn-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] font-medium tabular-nums"
                        title={`Jump to line ${hop.matchedRule.line} in config editor`}
                      >
                        <Code2 className="h-3 w-3 opacity-70" />
                        <span>Line {hop.matchedRule.line}</span>
                        <ArrowUpRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </button>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {hop.kind === 'passthrough' ? 'No rule matched' : 'System'}
                      </span>
                    )}
                  </div>

                  {/* URL Transition Row */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-xs">
                    <span
                      className="break-all text-[var(--text-primary)]"
                      title={hop.inputUrl}
                    >
                      {hop.inputUrl}
                    </span>

                    {!isSameUrl && (
                      <>
                        <ArrowRight
                          className={`h-3.5 w-3.5 shrink-0 ${
                            tone === 'rose'
                              ? 'text-[var(--status-err)]'
                              : tone === 'amber'
                                ? 'text-[var(--status-warn)]'
                                : tone === 'cyan'
                                  ? 'text-[var(--status-info)]'
                                  : 'text-[var(--status-ok)]'
                          }`}
                        />
                        <span
                          className={`break-all font-medium ${
                            tone === 'rose'
                              ? 'text-[var(--status-err)]'
                              : tone === 'amber'
                                ? 'text-[var(--status-warn)]'
                                : tone === 'cyan'
                                  ? 'text-[var(--status-info)]'
                                  : 'text-[var(--status-ok)]'
                          }`}
                          title={hop.outputUrl}
                        >
                          {hop.outputUrl}
                        </span>
                        {hopExternalHost && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-info)]/25 bg-[var(--status-info-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--status-info)]">
                            <ExternalLink className="h-2.5 w-2.5" />
                            {hopExternalHost}
                          </span>
                        )}
                      </>
                    )}

                    {isSameUrl && hop.kind === 'passthrough' && (
                      <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-[var(--status-ok)]">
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
                        <CornerDownRight className="mt-0.5 h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        <code
                          className="block flex-1 overflow-x-auto whitespace-pre rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]"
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
                      <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Params
                      </span>
                      {paramEntries.map(([key, value]) => (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--status-info)]/25 bg-[var(--status-info-bg)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--status-info)]"
                        >
                          <span className="font-semibold">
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
                      className={`mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${TONE_NOTE[tone]}`}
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

      {/* Collapsible "Why this URL went here" section */}
      <WhyWentHereSection
        trace={trace}
        traceKey={animationKey}
        onJumpToLine={onJumpToLine}
      />
    </div>
  );
}

function formatHopBreakdown(
  trace: Pick<TraceResult, 'totalRedirects' | 'totalRewrites' | 'totalSteps'>,
): string {
  const redirectLabel = trace.totalRedirects === 1 ? 'redirect' : 'redirects';
  const rewriteLabel = trace.totalRewrites === 1 ? 'rewrite' : 'rewrites';
  const stepLabel = trace.totalSteps === 1 ? 'step' : 'steps';
  return `${trace.totalRedirects} ${redirectLabel} + ${trace.totalRewrites} ${rewriteLabel} = ${trace.totalSteps} ${stepLabel}`;
}

const HOP_BREAKDOWN_PILL_CLASS =
  'min-w-0 max-w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium leading-snug text-[var(--text-secondary)] [overflow-wrap:anywhere]';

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
      <div className="min-w-0 max-w-full rounded-2xl border border-[var(--status-err)]/40 bg-[var(--bg-canvas)] p-3.5">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]">
              <AlertOctagon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-[var(--status-err)]">
                  Infinite Redirect Loop
                </h3>
                <span className="rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-err)]">
                  ERR_TOO_MANY_REDIRECTS
                </span>
                <span data-hop-breakdown className={HOP_BREAKDOWN_PILL_CLASS}>
                  {formatHopBreakdown(trace)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Request cycles back to{' '}
                <code className="rounded-md bg-[var(--status-err-bg)] px-1 py-0.5 font-mono text-[11px] font-medium text-[var(--status-err)]">
                  {trace.loopStartStep === 0
                    ? 'initial URL'
                    : `hop ${trace.loopStartStep}`}
                </code>{' '}
                after {trace.totalSteps}{' '}
                {trace.totalSteps === 1 ? 'step' : 'steps'}. Browsers will abort
                this request.
              </p>

              {trace.loopLines.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--status-err)]">
                    Loop lines:
                  </span>
                  {trace.loopLines.map((line) => (
                    <button
                      key={line}
                      type="button"
                      onClick={() => onJumpToLine(line)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-[var(--status-err)]/35 bg-[var(--bg-canvas)] px-2.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--status-err)] transition-all duration-150 hover:bg-[var(--status-err)] hover:text-white active:scale-[0.98]"
                    >
                      Line {line}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <span className="shrink-0 self-start whitespace-nowrap rounded-full border border-[var(--status-err)]/25 bg-[var(--status-err-bg)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--status-err)]">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  if (trace.outcome === 'max-hops') {
    return (
      <div className="min-w-0 max-w-full rounded-2xl border border-[var(--status-err)]/40 bg-[var(--bg-canvas)] p-3.5">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]">
              <AlertOctagon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-[var(--status-err)]">
                  Max Redirect Hops Exceeded
                </h3>
                <span className="rounded-full border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-err)]">
                  ERR_TOO_MANY_REDIRECTS
                </span>
                <span data-hop-breakdown className={HOP_BREAKDOWN_PILL_CLASS}>
                  {formatHopBreakdown(trace)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Trace stopped after {trace.totalSteps}{' '}
                {trace.totalSteps === 1 ? 'step' : 'steps'} without reaching a terminal
                response.
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-full border border-[var(--status-err)]/25 bg-[var(--status-err-bg)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--status-err)]">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  if (trace.outcome === 'external-redirect') {
    return (
      <div className="min-w-0 max-w-full rounded-2xl border border-[var(--status-warn)]/40 bg-[var(--bg-canvas)] p-3.5">
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--status-info)]/30 bg-[var(--status-info-bg)] text-[var(--status-info)]">
              <ExternalLink className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-[var(--status-warn)]">
                  External Redirect
                </h3>
                <span className="rounded-full border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-warn)]">
                  HTTP {trace.finalStatus}
                </span>
                {externalHost && (
                  <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-[var(--status-info)]/30 bg-[var(--status-info-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--status-info)] [overflow-wrap:anywhere]">
                    {externalHost}
                  </span>
                )}
                <span data-hop-breakdown className={HOP_BREAKDOWN_PILL_CLASS}>
                  {formatHopBreakdown(trace)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Leaves the current origin after {trace.totalSteps}{' '}
                {trace.totalSteps === 1 ? 'step' : 'steps'}. Tracing stops at the external
                boundary:{' '}
                <code className="break-all rounded-md bg-[var(--status-info-bg)] px-1 py-0.5 font-mono text-[11px] text-[var(--status-info)]">
                  {trace.finalUrl}
                </code>
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-full border border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--status-warn)]">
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
      ? 'border-[var(--status-err)]/40 bg-[var(--bg-canvas)]'
      : isRedirectFinal
        ? 'border-[var(--status-warn)]/40 bg-[var(--bg-canvas)]'
        : 'border-[var(--status-ok)]/35 bg-[var(--bg-canvas)]';
    const iconClass = isErrorStatus
      ? 'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]'
      : isRedirectFinal
        ? 'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
        : 'border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]';

    return (
      <div className={`min-w-0 max-w-full rounded-2xl border p-3.5 ${bannerClass}`}>
        <div className="flex flex-nowrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${iconClass}`}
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
                      ? 'text-[var(--status-err)]'
                      : isRedirectFinal
                        ? 'text-[var(--status-warn)]'
                        : 'text-[var(--status-ok)]'
                  }`}
                >
                  {trace.isCatchAllMatch
                    ? 'Catch-all only'
                    : finalRewrite
                      ? 'Resolved via 200 Rewrite'
                      : isErrorStatus
                        ? `Terminated with HTTP ${trace.finalStatus}`
                        : 'Clean Match'}
                </h3>
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    isErrorStatus
                      ? TONE_BADGE.rose
                      : isRedirectFinal
                        ? TONE_BADGE.amber
                        : TONE_BADGE.emerald
                  }`}
                >
                  {finalRewrite ? '200 REWRITE' : `HTTP ${trace.finalStatus}`}
                </span>
                {trace.isCatchAllMatch && (
                  <span className="rounded-full border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-warn)]">
                    Catch-all only
                  </span>
                )}
                <span data-hop-breakdown className={HOP_BREAKDOWN_PILL_CLASS}>
                  {formatHopBreakdown(trace)}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Lands on{' '}
                <code className="break-all rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                  {trace.finalUrl}
                </code>
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
            {trace.durationMs.toFixed(2)}ms
          </span>
        </div>
      </div>
    );
  }

  // Passthrough
  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
      <div className="flex flex-nowrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Direct Origin Passthrough
              </h3>
              <span className="rounded-full border border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-ok)]">
                200 OK
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              No redirect or rewrite rules matched{' '}
              <code className="break-all rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                {trace.initialUrl}
              </code>
              . Served directly from static assets or origin.
            </p>
          </div>
        </div>
        <span className="shrink-0 self-start whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
          {trace.durationMs.toFixed(2)}ms
        </span>
      </div>
    </div>
  );
}

const RESULT_TYPE_META: Record<TraceResultType, { label: string; badgeClass: string }> = {
  redirect: {
    label: 'Redirect',
    badgeClass: TONE_BADGE.amber,
  },
  rewrite: {
    label: 'Rewrite',
    badgeClass: TONE_BADGE.emerald,
  },
  proxy: {
    label: 'Proxy',
    badgeClass: TONE_BADGE.cyan,
  },
  passthrough: {
    label: 'Passthrough',
    badgeClass: TONE_BADGE.zinc,
  },
  loop: {
    label: 'Loop',
    badgeClass: TONE_BADGE.rose,
  },
  'catch-all': {
    label: 'Catch-all',
    badgeClass: TONE_BADGE.amber,
  },
};

function getNearMatchBadgeClass(reason: NearMatchReason): string {
  if (reason === 'shadowed-by-earlier-rule' || reason === 'catch-all-only') {
    return TONE_BADGE.amber;
  }
  return TONE_BADGE.cyan;
}

function toSingleLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim();
}

interface WhyWentHereSectionProps {
  trace: TraceResult;
  traceKey: string;
  onJumpToLine: (line: number) => void;
}

function WhyWentHereSection({ trace, traceKey, onJumpToLine }: WhyWentHereSectionProps) {
  const nearMatches = trace.nearMatches ?? [];
  const hasContent = trace.hops.length > 0 || nearMatches.length > 0;
  const [isOpen, setIsOpen] = useState(hasContent);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setIsOpen(hasContent);
  }, [hasContent]);

  useEffect(() => {
    setExpandedRows({});
  }, [traceKey]);

  const resultMeta = RESULT_TYPE_META[trace.resultType] ?? RESULT_TYPE_META.passthrough;
  const matched = trace.matchedRule;

  const toggleRow = (rowKey: string) => {
    setExpandedRows((prev) => ({
      ...prev,
      [rowKey]: !prev[rowKey],
    }));
  };

  return (
    <section
      data-why-section
      className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
    >
      <button
        type="button"
        data-why-toggle
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex min-h-[44px] w-full min-w-0 cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-subtle)] active:scale-[0.995]"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
            Why this URL went here
          </span>
          <span
            data-result-type-pill
            className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-tight ${resultMeta.badgeClass}`}
          >
            {resultMeta.label}
          </span>
          {nearMatches.length > 0 && (
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
              {nearMatches.length} almost matched
            </span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="why-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[var(--border-hairline)]"
          >
            <div className="flex min-w-0 flex-col gap-3 p-3.5">
              {/* Matched Rule Block */}
              {matched ? (
                <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Matched rule
                      </span>
                      <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                        HTTP {matched.statusCode} · {matched.kind}
                      </span>
                      {matched.isCatchAll && (
                        <span className="inline-flex items-center rounded-full border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-warn)]">
                          catch-all
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      data-why-matched-line
                      onClick={() => onJumpToLine(matched.line)}
                      className="rt-btn-secondary inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] font-medium tabular-nums sm:h-7"
                      title={`Jump to line ${matched.line} in config editor`}
                    >
                      <Code2 className="h-3 w-3 opacity-70" />
                      <span>Line {matched.line}</span>
                      <ArrowUpRight className="h-3 w-3 opacity-60" />
                    </button>
                  </div>
                  <code className="block min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    {toSingleLine(matched.summary)}
                  </code>
                </div>
              ) : (
                <div className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    No rule matched this tested URL.
                    {nearMatches.length > 0
                      ? ' Inspect the almost-matched rules below to see why.'
                      : ''}
                  </span>
                </div>
              )}

              {/* Almost Matched Rules */}
              <div data-near-matches className="flex min-w-0 flex-col gap-2">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Almost matched
                  </span>
                  {nearMatches.length > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {nearMatches.length}
                    </span>
                  )}
                </div>

                {nearMatches.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No almost-matched rules for this URL.
                  </p>
                ) : (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    {nearMatches.map((entry, idx) => {
                      const rowKey = `${entry.line}-${entry.reason}-${entry.shadowedByLine ?? ''}-${idx}`;
                      return (
                        <NearMatchRow
                          key={rowKey}
                          entry={entry}
                          isExpanded={Boolean(expandedRows[rowKey])}
                          onToggle={() => toggleRow(rowKey)}
                          onJumpToLine={onJumpToLine}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

interface NearMatchRowProps {
  entry: NearMatchEntry;
  isExpanded: boolean;
  onToggle: () => void;
  onJumpToLine: (line: number) => void;
}

function NearMatchRow({ entry, isExpanded, onToggle, onJumpToLine }: NearMatchRowProps) {
  const badgeClass = getNearMatchBadgeClass(entry.reason);

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] transition-colors hover:border-[var(--border-strong)]">
      <div className="flex min-w-0 items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          data-near-match-row
          aria-expanded={isExpanded}
          onClick={onToggle}
          className="flex min-h-[32px] min-w-0 flex-1 cursor-pointer flex-nowrap items-center gap-1.5 text-left"
        >
          <span
            className={`inline-flex min-w-0 max-w-full items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold leading-tight [overflow-wrap:anywhere] ${badgeClass}`}
          >
            {entry.label}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onJumpToLine(entry.line);
          }}
          className="rt-btn-secondary inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] font-medium tabular-nums"
          title={`Jump to line ${entry.line} in config editor`}
        >
          <span>Line {entry.line}</span>
          <ArrowUpRight className="h-3 w-3 opacity-60" />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="near-match-detail"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[var(--border-hairline)]"
          >
            <div className="flex min-w-0 flex-col gap-2 bg-[var(--bg-subtle)] px-3 py-2.5">
              <code className="block min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] [overflow-wrap:anywhere]">
                {toSingleLine(entry.summary)}
              </code>
              <p className="min-w-0 text-xs leading-relaxed text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                {entry.detail}
              </p>
              {typeof entry.shadowedByLine === 'number' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onJumpToLine(entry.shadowedByLine!)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-[var(--status-warn)]/35 bg-[var(--bg-canvas)] px-2.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--status-warn)] transition-all duration-150 hover:bg-[var(--status-warn-bg)] active:scale-[0.98]"
                  >
                    <span>Jump to line {entry.shadowedByLine}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface RedirectReplayStripProps {
  steps: ReplayStep[];
  activeIndex: number;
  isOpen: boolean;
  isPlaying: boolean;
  onToggleOpen: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReset: () => void;
  onJumpToLine: (line: number) => void;
}

function getReplayBadgeClass(badge: string): string {
  const lower = badge.toLowerCase();
  if (lower === 'loop' || lower === 'max hops') return TONE_BADGE.rose;
  if (lower === 'catch-all' || lower === 'hash ignored' || lower === 'scheme normalized') {
    return TONE_BADGE.amber;
  }
  if (lower === 'query preserved' || lower === 'external' || lower === 'proxy') {
    return TONE_BADGE.cyan;
  }
  if (lower === 'passthrough') return TONE_BADGE.emerald;
  return TONE_BADGE.zinc;
}

function RedirectReplayStrip({
  steps,
  activeIndex,
  isOpen,
  isPlaying,
  onToggleOpen,
  onTogglePlay,
  onPrev,
  onNext,
  onReset,
  onJumpToLine,
}: RedirectReplayStripProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), steps.length - 1);
  const current = steps[safeIndex];
  const atStart = safeIndex === 0;
  const atEnd = safeIndex >= steps.length - 1;

  return (
    <section
      data-replay-section
      className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
    >
      <button
        type="button"
        data-replay-toggle
        aria-expanded={isOpen}
        onClick={onToggleOpen}
        className="flex min-h-[44px] w-full min-w-0 cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-subtle)] active:scale-[0.995]"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
            Redirect Replay
          </span>
          <span
            data-replay-step-indicator
            className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]"
          >
            Step {safeIndex + 1} / {steps.length}
          </span>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && current && (
          <motion.div
            key="replay-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-[var(--border-hairline)]"
          >
            <div className="flex min-w-0 flex-col gap-3 p-3.5">
              {/* Playback Controls */}
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-replay-play
                    disabled={steps.length <= 1 && !isPlaying}
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause redirect replay' : 'Play redirect replay'}
                    className="rt-btn-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Play</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-replay-prev
                    disabled={atStart}
                    onClick={onPrev}
                    aria-label="Previous step"
                    className="rt-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>

                  <button
                    type="button"
                    data-replay-next
                    disabled={atEnd}
                    onClick={onNext}
                    aria-label="Next step"
                    className="rt-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    data-replay-reset
                    onClick={onReset}
                    aria-label="Reset replay"
                    className="rt-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] sm:h-8"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                </div>

                {current.line !== null && (
                  <button
                    type="button"
                    data-replay-line-jump
                    onClick={() => onJumpToLine(current.line!)}
                    className="rt-btn-secondary inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[11px] font-medium tabular-nums sm:h-7"
                    title={`Jump to line ${current.line} in config editor`}
                  >
                    <Code2 className="h-3 w-3 opacity-70" />
                    <span>Line {current.line}</span>
                    <ArrowUpRight className="h-3 w-3 opacity-60" />
                  </button>
                )}
              </div>

              {/* Current Step Narration */}
              <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                    {current.title}
                  </span>
                  {current.badges.map((badge) => (
                    <span
                      key={badge}
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold leading-tight ${getReplayBadgeClass(badge)}`}
                    >
                      {badge}
                    </span>
                  ))}
                </div>
                <p
                  data-replay-explanation
                  className="min-w-0 text-xs leading-relaxed text-[var(--text-secondary)] [overflow-wrap:anywhere]"
                >
                  {current.explanation}
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

