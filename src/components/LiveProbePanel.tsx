import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Info,
  Loader2,
  Play,
  ServerOff,
} from 'lucide-react';
import { diffLiveVsLocal, type LiveDiffFlag } from '../engine/liveDiff';
import { traceUrl } from '../engine/matcher';
import type { ProbeResult, RouteRule } from '../engine/types';

export interface LiveProbePanelProps {
  rules: RouteRule[];
  initialUrl?: string;
}

const FLAG_META: Record<LiveDiffFlag, { label: string; tone: string }> = {
  'http-to-https': {
    label: 'http → https',
    tone: 'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
  },
  'www-redirect': {
    label: 'www',
    tone: 'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]',
  },
  'trailing-slash': {
    label: 'trailing slash',
    tone: 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
  },
  'cdn-extra-hop': {
    label: 'CDN / extra hop',
    tone: 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
  },
  'status-mismatch': {
    label: 'config drift',
    tone: 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
  },
  'final-url-mismatch': {
    label: 'config drift',
    tone: 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]',
  },
};

export function LiveProbePanel({ rules, initialUrl = '' }: LiveProbePanelProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [isLoading, setIsLoading] = useState(false);
  const [liveResult, setLiveResult] = useState<ProbeResult | null>(null);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const prevInitialUrlRef = useRef(initialUrl);

  // Sync only when initialUrl prop itself changes so clearing input never snaps back
  useEffect(() => {
    if (prevInitialUrlRef.current !== initialUrl) {
      prevInitialUrlRef.current = initialUrl;
      if (initialUrl) {
        setUrlInput(initialUrl);
      }
    }
  }, [initialUrl]);

  const localTrace = useMemo(() => {
    const trimmed = urlInput.trim();
    if (!trimmed) return null;
    return traceUrl(trimmed, rules);
  }, [urlInput, rules]);

  const diffReport = useMemo(() => {
    if (!localTrace || !liveResult) return null;
    return diffLiveVsLocal(localTrace, liveResult);
  }, [localTrace, liveResult]);

  const handleProbe = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const target = urlInput.trim();
    if (!target) return;

    setIsLoading(true);
    setErrorMsg(null);
    setServerUnavailable(false);
    setLiveResult(null);

    try {
      const response = await fetch('/api/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });

      if (response.status === 404 || response.status === 405 || response.status === 501) {
        setServerUnavailable(true);
        return;
      }

      let payload: ProbeResult | { error?: string } | null = null;
      try {
        payload = (await response.json()) as ProbeResult | { error?: string };
      } catch {
        setServerUnavailable(true);
        return;
      }

      if (!response.ok) {
        const message =
          payload && 'error' in payload && typeof payload.error === 'string'
            ? payload.error
            : `Live probe returned HTTP ${response.status}.`;
        setErrorMsg(message);
        if (payload && 'hops' in payload && Array.isArray(payload.hops)) {
          setLiveResult(payload as ProbeResult);
        }
        return;
      }

      if (payload && 'error' in payload && typeof payload.error === 'string' && payload.error) {
        setErrorMsg(payload.error);
      }

      setLiveResult(payload as ProbeResult);
    } catch {
      setServerUnavailable(true);
    } finally {
      setIsLoading(false);
    }
  };

  // Deduplicate display badges (e.g. status-mismatch + final-url-mismatch both map to "config drift")
  const visibleFlags = useMemo(() => {
    if (!diffReport) return [];
    const seen = new Set<string>();
    const out: Array<{ key: string; label: string; tone: string }> = [];
    for (const flag of diffReport.flags) {
      const meta = FLAG_META[flag];
      if (!seen.has(meta.label)) {
        seen.add(meta.label);
        out.push({ key: flag, label: meta.label, tone: meta.tone });
      }
    }
    return out;
  }, [diffReport]);

  return (
    <div
      data-live-probe-panel
      className="flex h-full min-w-0 max-w-full flex-col gap-4 overflow-y-auto bg-[var(--bg-canvas)] p-3.5 sm:p-4"
    >
      {/* Probe Input Card */}
      <form
        onSubmit={handleProbe}
        className="flex min-w-0 max-w-full flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            <h2 className="text-xs font-semibold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
              Live Check
            </h2>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            SSRF-hardened · public HTTP(S) only · max 10 hops
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
          <input
            type="url"
            data-live-probe-input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com/old-path"
            aria-label="Live URL to probe"
            className="h-10 min-w-0 flex-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none sm:h-9"
          />
          <button
            type="submit"
            data-live-probe-submit
            disabled={isLoading || !urlInput.trim()}
            className="rt-btn-primary inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-9"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Probing…</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Compare Live vs Local</span>
              </>
            )}
          </button>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-[var(--text-muted)]">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            Live checks send header-only HEAD requests through the server endpoint and block private,
            loopback, and metadata IPs on every redirect hop.
          </span>
        </p>
      </form>

      {/* Graceful Static / Offline Fallback */}
      {serverUnavailable && (
        <div
          data-live-probe-unavailable
          className="flex min-w-0 items-start gap-2.5 rounded-2xl border border-[var(--status-warn)]/35 bg-[var(--status-warn-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--status-warn)]"
        >
          <ServerOff className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Live probing requires the RouteTrace Node server</p>
            <p className="mt-0.5 opacity-90">
              The <code>/api/probe</code> endpoint is unavailable in this static or offline session.
              Local config simulation across Trace, Batch QA, Diagnostics, and Report stays 100%
              functional in your browser.
            </p>
          </div>
        </div>
      )}

      {/* Probe Error Banner */}
      {errorMsg && (
        <div
          data-live-probe-error
          className="flex min-w-0 items-start gap-2 rounded-2xl border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{errorMsg}</span>
        </div>
      )}

      {/* Diff Summary Banner */}
      {diffReport && !liveResult?.error && (
        <section
          data-live-diff-summary
          className={`flex min-w-0 flex-col gap-2 rounded-2xl border p-3.5 ${
            diffReport.matches
              ? 'border-[var(--status-ok)]/35 bg-[var(--bg-canvas)]'
              : 'border-[var(--status-err)]/35 bg-[var(--bg-canvas)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {diffReport.matches ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-ok)]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-err)]" />
            )}
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {diffReport.summary}
            </span>
            {visibleFlags.map((flag) => (
              <span
                key={flag.key}
                className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${flag.tone}`}
              >
                {flag.label}
              </span>
            ))}
          </div>

          {diffReport.notes.length > 0 && (
            <ul className="space-y-1 pl-6 text-xs text-[var(--text-secondary)]">
              {diffReport.notes.map((note, idx) => (
                <li key={idx} className="list-disc [overflow-wrap:anywhere]">
                  {note}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Side-by-Side Comparison (stacked on mobile) */}
      {liveResult && localTrace ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
          {/* Local Simulated Chain */}
          <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                Local Simulated Chain
              </h3>
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                HTTP {localTrace.finalStatus} · {localTrace.hops.length}{' '}
                {localTrace.hops.length === 1 ? 'hop' : 'hops'}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {localTrace.hops.map((hop) => (
                <div
                  key={`local-${hop.step}`}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Hop {hop.step}</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {hop.statusCode}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    <span>{hop.inputUrl}</span>
                    {hop.outputUrl !== hop.inputUrl && (
                      <>
                        <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                        <span className="text-[var(--text-secondary)]">{hop.outputUrl}</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Live Server Chain */}
          <section className="flex min-w-0 flex-col gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                Live Server Chain
              </h3>
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                HTTP {liveResult.finalStatus} · {liveResult.hops.length}{' '}
                {liveResult.hops.length === 1 ? 'hop' : 'hops'}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {liveResult.hops.length === 0 ? (
                <p className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  No hops completed.
                </p>
              ) : (
                liveResult.hops.map((hop, idx) => (
                  <div
                    key={`live-${idx}`}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-muted)]">Hop {idx + 1}</span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {hop.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      <span>{hop.url}</span>
                      {hop.location && (
                        <>
                          <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          <span className="text-[var(--text-secondary)]">{hop.location}</span>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      ) : (
        !serverUnavailable &&
        !errorMsg && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-10 text-center">
            <Globe className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Compare live redirects against your local config
            </p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
              Enter a public HTTP(S) URL above to trace its live header chain and spot TLS upgrades,
              www redirects, CDN hops, or config drift.
            </p>
          </div>
        )
      )}
    </div>
  );
}
