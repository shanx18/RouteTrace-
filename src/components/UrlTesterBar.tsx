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

const QUICK_CHIP_DOT: Record<NonNullable<QuickTestUrl['tone']>, string> = {
  emerald: 'bg-[var(--status-ok)]',
  amber: 'bg-[var(--status-warn)]',
  rose: 'bg-[var(--status-err)]',
  cyan: 'bg-[var(--status-info)]',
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
    <div className="flex w-full min-w-0 flex-col gap-2">
      <div className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2">
        {/* Monospace URL input form */}
        <form
          onSubmit={handleFormSubmit}
          className="rt-focus-glow flex h-11 w-full min-w-0 flex-1 basis-[240px] flex-nowrap items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-2.5 pr-1 transition-[border-color,box-shadow] duration-150 md:h-10 md:gap-2 md:pl-3 md:pr-1"
        >
          <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-[0.04em] text-[var(--text-secondary)]">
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
            placeholder="https://example.com/path"
            className="min-w-0 flex-1 bg-transparent pr-2 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {onResetUrl && (
            <button
              type="button"
              onClick={onResetUrl}
              title="Clear URL"
              aria-label="Clear URL"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-[0.98] md:h-7 md:w-7"
            >
              <RotateCcw className="h-3.5 w-3.5 md:h-3 md:w-3" />
            </button>
          )}
          <button
            type="submit"
            title="Trace URL (Enter)"
            aria-label="Trace URL"
            className="rt-btn-primary inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-3 text-[12px] font-medium md:h-8 md:px-3"
          >
            <CornerDownLeft className="h-3 w-3 shrink-0" />
            <span>Run</span>
          </button>
        </form>

        {/* Live evaluation telemetry pills */}
        {hasUrl ? (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 tabular-nums">
            <span
              className={`inline-flex h-7 items-center rounded-full border px-2.5 font-mono text-[11px] font-semibold tracking-[0.02em] ${meta.statusClass}`}
              title="Final evaluated HTTP status"
            >
              {displayStatus}
            </span>

            <span
              className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium ${meta.pillClass}`}
            >
              <OutcomeIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                {trace.isCatchAllMatch ? 'Catch-all only' : meta.label}
              </span>
            </span>

            <span
              className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]"
              title={`${trace.totalRedirects} redirect${trace.totalRedirects === 1 ? '' : 's'} + ${trace.totalRewrites} rewrite${trace.totalRewrites === 1 ? '' : 's'} = ${trace.totalSteps} step${trace.totalSteps === 1 ? '' : 's'}`}
            >
              <GitBranch className="h-3 w-3 shrink-0 text-[var(--status-info)]" />
              {trace.totalRedirects > 0 || trace.totalRewrites > 0 ? (
                <>
                  <span className="sm:hidden">
                    {`${trace.totalRedirects}R + ${trace.totalRewrites}RW = ${trace.totalSteps}`}
                  </span>
                  <span className="hidden sm:inline">
                    {`${trace.totalRedirects} ${trace.totalRedirects === 1 ? 'redirect' : 'redirects'} + ${trace.totalRewrites} ${trace.totalRewrites === 1 ? 'rewrite' : 'rewrites'} = ${trace.totalSteps} ${trace.totalSteps === 1 ? 'step' : 'steps'}`}
                  </span>
                </>
              ) : (
                `${hopCount} ${hopCount === 1 ? 'hop' : 'hops'}`
              )}
            </span>

            <span
              className="hidden h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] md:inline-flex"
              title="Client-side trace evaluation time"
            >
              <Clock className="h-3 w-3 shrink-0" />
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

      {/* Input normalization / ignored #hash warnings */}
      {hasUrl && trace.warnings.length > 0 && (
        <div className="flex min-w-0 max-w-full flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center" data-url-warnings>
          {trace.warnings.map((w, idx) => (
            <span
              key={idx}
              className="block min-w-0 max-w-full rounded-xl border border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] px-2.5 py-1 text-[11px] font-medium leading-[1.35] text-[var(--status-warn)] [overflow-wrap:anywhere]"
            >
              {w}
            </span>
          ))}
        </div>
      )}

      {/* Quick-test URL chips: single horizontally scrollable row, zero orphan wraps */}
      {quickUrls && quickUrls.length > 0 && (
        <div
          className="flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          data-try-row
        >
          <span className="shrink-0 whitespace-nowrap pr-0.5 text-[11px] font-medium text-[var(--text-muted)]">
            Try:
          </span>
          {quickUrls.map((chip) => {
            const isActive = url === chip.url;
            const dotCls = QUICK_CHIP_DOT[chip.tone ?? 'cyan'];
            return (
              <button
                key={chip.label + chip.url}
                type="button"
                onClick={() => onUrlChange(chip.url)}
                aria-pressed={isActive}
                title={chip.url}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.98] md:h-7 md:px-2.5 md:text-[11px] ${
                  isActive
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-canvas)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isActive ? 'bg-current opacity-85' : dotCls
                  }`}
                  aria-hidden="true"
                />
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
