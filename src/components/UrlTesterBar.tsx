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
  hasUrl?: boolean;
  onResetUrl?: () => void;
  quickUrls?: QuickTestUrl[];
}

const QUICK_CHIP_TONE: Record<NonNullable<QuickTestUrl['tone']>, string> = {
  emerald:
    'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)] hover:border-[var(--status-ok)]/45',
  amber:
    'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)] hover:border-[var(--status-warn)]/45',
  rose:
    'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)] hover:border-[var(--status-err)]/45',
  cyan:
    'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)] hover:border-[var(--status-info)]/45',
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
          'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]',
        pillClass:
          'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
        Icon: AlertOctagon,
      };
    case 'max-hops':
      return {
        label: 'Max Hops',
        statusClass:
          'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]',
        pillClass:
          'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
        Icon: AlertOctagon,
      };
    case 'external-redirect':
      return {
        label: 'External',
        statusClass:
          'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
        pillClass:
          'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
        Icon: ExternalLink,
      };
    case 'final-match':
      if (finalStatus >= 400) {
        return {
          label: 'Error Status',
          statusClass:
            'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]',
          pillClass:
            'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
          Icon: AlertOctagon,
        };
      }
      if (totalRedirects > 1) {
        return {
          label: 'Redirect Chain',
          statusClass:
            'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
          pillClass:
            'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
          Icon: ArrowRightLeft,
        };
      }
      if (finalStatus >= 300 && finalStatus < 400) {
        return {
          label: 'Redirect',
          statusClass:
            'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
          pillClass:
            'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
          Icon: ArrowRightLeft,
        };
      }
      return {
        label: 'Clean Match',
        statusClass:
          'border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
        pillClass:
          'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
        Icon: CheckCircle2,
      };
    case 'passthrough':
    default:
      return {
        label: 'Passthrough',
        statusClass:
          'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
        pillClass:
          'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
        Icon: Globe,
      };
  }
}

export function UrlTesterBar({
  url,
  onUrlChange,
  onSubmitUrl,
  trace,
  hasUrl = url.trim().length > 0,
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
    if (!cleaned) return;
    if (cleaned !== url) {
      onUrlChange(cleaned);
    }
    onSubmitUrl?.(cleaned);
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full shrink-0 flex-wrap items-center gap-2">
        {/* Monospace URL input form */}
        <form
          onSubmit={handleFormSubmit}
          className="rt-focus-glow flex min-w-0 flex-1 basis-[210px] items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1 pl-2.5 pr-1 transition-[border-color,box-shadow] duration-150"
        >
          <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.04em] text-[var(--text-secondary)]">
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
            placeholder="https://example.com/path/to/test"
            className="w-full min-w-0 bg-transparent font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {onResetUrl && (
            <button
              type="button"
              onClick={onResetUrl}
              title="Clear URL"
              aria-label="Clear URL"
              className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="submit"
            title="Trace URL (Enter)"
            aria-label="Trace URL"
            className="rt-btn-primary inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-[11.5px] font-medium transition-colors"
          >
            <CornerDownLeft className="h-3 w-3 shrink-0" />
            <span>Run</span>
          </button>
        </form>

        {/* Live evaluation telemetry pills */}
        {hasUrl ? (
          <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
            <span
              className={`inline-flex h-7 items-center rounded-full border px-2.5 font-mono text-[11px] font-semibold tracking-[0.02em] ${meta.statusClass}`}
              title="Final evaluated HTTP status"
            >
              {displayStatus}
            </span>

            <span
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium ${meta.pillClass}`}
            >
              <OutcomeIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">{meta.label}</span>
            </span>

            <span
              className="hidden h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] sm:inline-flex"
              title={`${hopCount} rule match${hopCount === 1 ? '' : 'es'}, ${trace.totalRedirects} redirect${trace.totalRedirects === 1 ? '' : 's'}`}
            >
              <GitBranch className="h-3 w-3 text-[var(--status-info)]" />
              {hopCount} {hopCount === 1 ? 'hop' : 'hops'}
            </span>

            <span
              className="hidden h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] md:inline-flex"
              title="Client-side trace evaluation time"
            >
              <Clock className="h-3 w-3" />
              {formattedTime}
            </span>
          </div>
        ) : (
          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            <span className="inline-flex h-7 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-muted)]">
              Ready
            </span>
          </div>
        )}
      </div>

      {/* Quick-test URL chips (only rendered when a sample is explicitly loaded) */}
      {quickUrls && quickUrls.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[11px] font-medium text-[var(--text-muted)]">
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
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${toneCls} ${
                  isActive ? 'ring-1 ring-[var(--border-strong)]' : ''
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
