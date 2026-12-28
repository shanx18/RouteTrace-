import type { FormEvent } from 'react';
import {
  AlertOctagon,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  CornerDownLeft,
  ExternalLink,
  GitBranch,
  Globe,
  RotateCcw,
} from 'lucide-react';
import type { QuickTestUrl } from '../data/samples';
import type { TraceOutcome, TraceResult } from '../engine/types';

export interface UrlTesterBarProps {
  url: string;
  onUrlChange: (url: string) => void;
  onSubmitUrl?: (url: string) => void;
  trace: TraceResult;
  onResetUrl?: () => void;
  quickUrls?: QuickTestUrl[];
}

const QUICK_CHIP_TONE: Record<NonNullable<QuickTestUrl['tone']>, string> = {
  emerald:
    'border-emerald-500/25 bg-emerald-500/8 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300',
  amber:
    'border-amber-500/25 bg-amber-500/8 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300',
  rose:
    'border-rose-500/25 bg-rose-500/8 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300',
  cyan:
    'border-cyan-500/25 bg-cyan-500/8 text-cyan-700 hover:bg-cyan-500/15 dark:text-cyan-300',
};

interface OutcomeStyle {
  label: string;
  statusClass: string;
  pillClass: string;
  Icon: typeof CheckCircle2;
}

function getOutcomeStyle(
  outcome: TraceOutcome,
  finalStatus: number,
  totalRedirects: number,
): OutcomeStyle {
  switch (outcome) {
    case 'loop':
      return {
        label: 'Infinite Loop',
        statusClass:
          'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400',
        pillClass:
          'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
        Icon: AlertOctagon,
      };
    case 'max-hops':
      return {
        label: 'Max Hops',
        statusClass:
          'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400',
        pillClass:
          'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
        Icon: AlertOctagon,
      };
    case 'external-redirect':
      return {
        label: 'External',
        statusClass:
          'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400',
        pillClass:
          'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
        Icon: ExternalLink,
      };
    case 'final-match':
      if (finalStatus >= 400) {
        return {
          label: 'Error Status',
          statusClass:
            'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400',
          pillClass:
            'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
          Icon: AlertOctagon,
        };
      }
      if (totalRedirects > 1) {
        return {
          label: 'Redirect Chain',
          statusClass:
            'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400',
          pillClass:
            'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
          Icon: ArrowRightLeft,
        };
      }
      if (finalStatus >= 300 && finalStatus < 400) {
        return {
          label: 'Redirect',
          statusClass:
            'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400',
          pillClass:
            'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
          Icon: ArrowRightLeft,
        };
      }
      return {
        label: 'Clean Match',
        statusClass:
          'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
        pillClass:
          'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        Icon: CheckCircle2,
      };
    case 'passthrough':
    default:
      return {
        label: 'Passthrough',
        statusClass:
          'border-[var(--rt-border)] bg-[var(--rt-panel-elevated)] text-[var(--rt-muted)]',
        pillClass:
          'border-[var(--rt-border)] bg-[var(--rt-panel-elevated)] text-[var(--rt-muted)]',
        Icon: Globe,
      };
  }
}

export function UrlTesterBar({
  url,
  onUrlChange,
  onSubmitUrl,
  trace,
  onResetUrl,
  quickUrls,
}: UrlTesterBarProps) {
  const meta = getOutcomeStyle(trace.outcome, trace.finalStatus, trace.totalRedirects);
  const OutcomeIcon = meta.Icon;

  const hopCount = trace.hops.filter((h) => h.matchedRule !== null).length;
  const formattedTime =
    trace.durationMs < 0.01 ? '<0.01ms' : `${trace.durationMs.toFixed(2)}ms`;

  const displayStatus =
    trace.outcome === 'loop'
      ? 'LOOP'
      : trace.outcome === 'max-hops'
        ? 'MAX'
        : String(trace.finalStatus);

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = url.trim();
    if (cleaned !== url) {
      onUrlChange(cleaned);
    }
    onSubmitUrl?.(cleaned || '/');
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full shrink-0 flex-wrap items-center gap-2">
        {/* Monospace URL input form with single Enter button */}
        <form
          onSubmit={handleFormSubmit}
          className="lg-code-well rt-focus-glow flex min-w-0 flex-1 basis-[210px] items-center gap-1.5 rounded-xl border py-1 pl-2.5 pr-1 transition-[border-color,box-shadow] duration-150"
        >
          <span className="shrink-0 rounded bg-indigo-500/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.04em] text-indigo-700 dark:text-indigo-300">
            GET
          </span>
          <input
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="go"
            aria-label="Test request URL"
            placeholder="https://myapp.com/path/to/test?query=1"
            className="w-full min-w-0 bg-transparent font-mono text-[12.5px] text-[var(--rt-text)] placeholder:text-zinc-500 focus:outline-none dark:placeholder:text-zinc-500"
          />
          {onResetUrl && (
            <button
              type="button"
              onClick={onResetUrl}
              title="Reset to sample test URL"
              aria-label="Reset to sample test URL"
              className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="submit"
            title="Trace URL (Enter)"
            aria-label="Enter URL to trace"
            className="lg-active-lens inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold text-indigo-700 transition-all hover:brightness-105 active:scale-[0.97] dark:text-indigo-100"
          >
            <CornerDownLeft className="h-3 w-3 shrink-0" />
            <span>Enter</span>
          </button>
        </form>

        {/* Live evaluation telemetry pills */}
        <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
          <span
            className={`inline-flex h-7 items-center rounded-md border px-2 font-mono text-[11px] font-semibold tracking-[0.02em] ${meta.statusClass}`}
            title="Final evaluated HTTP status"
          >
            {displayStatus}
          </span>

          <span
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium ${meta.pillClass}`}
          >
            <OutcomeIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">{meta.label}</span>
          </span>

          <span
            className="hidden h-7 items-center gap-1 rounded-md border border-[#e4e4e7] bg-white px-2 font-mono text-[11px] font-medium text-zinc-700 sm:inline-flex dark:border-[#27272a] dark:bg-black dark:text-zinc-300"
            title={`${hopCount} rule match${hopCount === 1 ? '' : 'es'}, ${trace.totalRedirects} redirect${trace.totalRedirects === 1 ? '' : 's'}`}
          >
            <GitBranch className="h-3 w-3 text-cyan-700 dark:text-cyan-400" />
            {hopCount} {hopCount === 1 ? 'hop' : 'hops'}
          </span>

          <span
            className="hidden h-7 items-center gap-1 rounded-md border border-[#e4e4e7] bg-white px-2 font-mono text-[11px] font-medium text-zinc-700 md:inline-flex dark:border-[#27272a] dark:bg-black dark:text-zinc-300"
            title="Client-side trace evaluation time"
          >
            <Clock className="h-3 w-3" />
            {formattedTime}
          </span>
        </div>
      </div>

      {/* Quick-test URL chips */}
      {quickUrls && quickUrls.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-zinc-600 dark:text-zinc-400">
            Try:
          </span>
          {quickUrls.map((chip) => {
            const isActive = url === chip.url;
            const toneCls = QUICK_CHIP_TONE[chip.tone ?? 'cyan'];
            return (
              <button
                key={chip.label + chip.url}
                type="button"
                onClick={() => onUrlChange(chip.url)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-all ${toneCls} ${
                  isActive ? 'ring-1 ring-indigo-500/45' : 'opacity-85 hover:opacity-100'
                }`}
                title={chip.url}
              >
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
