import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Code2,
  Download,
  FileSpreadsheet,
  ListChecks,
  Play,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  applyRowExpectation,
  exportBatchCsv,
  exportBatchJson,
  filterBatchRows,
  getBatchFilterCounts,
  getBatchQaSummary,
  MAX_BATCH_FILE_BYTES,
  MAX_BATCH_ROWS,
  parseBatchInput,
  runBatchTraceChunked,
  type BatchFilter,
  type BatchRowResult,
} from '../engine/batch';
import type { RouteRule } from '../engine/types';

export interface BatchQAPanelProps {
  rules: RouteRule[];
  onJumpToLine: (line: number) => void;
}

const FILTER_OPTIONS: Array<{ id: BatchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'failed', label: 'Failed' },
  { id: 'loops', label: 'Loops' },
  { id: 'chains', label: 'Chains' },
  { id: 'catch-all', label: 'Catch-all only' },
  { id: 'passthrough', label: 'Passthrough' },
  { id: 'errors', label: 'Errors' },
];

function getStatusBadgeClass(row: BatchRowResult): string {
  if (row.outcome === 'loop' || row.outcome === 'max-hops' || row.finalStatus >= 400) {
    return 'border-[var(--status-err)]/25 bg-[var(--status-err-bg)] text-[var(--status-err)]';
  }
  if (row.isCatchAllMatch || row.totalRedirects >= 2 || (row.finalStatus >= 300 && row.finalStatus < 400)) {
    return 'border-[var(--status-warn)]/25 bg-[var(--status-warn-bg)] text-[var(--status-warn)]';
  }
  if (row.resultType === 'proxy') {
    return 'border-[var(--status-info)]/25 bg-[var(--status-info-bg)] text-[var(--status-info)]';
  }
  return 'border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] text-[var(--status-ok)]';
}

function getResultTypeLabel(row: BatchRowResult): string {
  if (row.resultType === 'catch-all') return 'Catch-all';
  if (row.resultType === 'redirect') return 'Redirect';
  if (row.resultType === 'rewrite') return 'Rewrite';
  if (row.resultType === 'proxy') return 'Proxy';
  if (row.resultType === 'loop') return 'Loop';
  return 'Passthrough';
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

export function BatchQAPanel({ rules, onJumpToLine }: BatchQAPanelProps) {
  const [rawInput, setRawInput] = useState('');
  const [rows, setRows] = useState<BatchRowResult[]>([]);
  const [statusDrafts, setStatusDrafts] = useState<Record<number, string>>({});
  const [activeFilter, setActiveFilter] = useState<BatchFilter>('all');
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasRun, setHasRun] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const parsedPreviewCount = useMemo(() => parseBatchInput(rawInput).length, [rawInput]);
  const filterCounts = useMemo(() => getBatchFilterCounts(rows), [rows]);
  const qaSummary = useMemo(() => getBatchQaSummary(rows), [rows]);
  const visibleRows = useMemo(
    () => filterBatchRows(rows, activeFilter),
    [rows, activeFilter],
  );

  const handleUpdateExpectedUrl = (rowIndex: number, value: string) => {
    setRows((prev) => {
      if (rowIndex < 0 || rowIndex >= prev.length) return prev;
      const next = prev.slice();
      next[rowIndex] = applyRowExpectation(next[rowIndex], value, next[rowIndex].expectedStatus);
      return next;
    });
  };

  const handleUpdateExpectedStatus = (rowIndex: number, raw: string) => {
    const cleaned = raw.replace(/[^\d]/g, '').slice(0, 3);
    setStatusDrafts((prev) => ({ ...prev, [rowIndex]: cleaned }));
    setRows((prev) => {
      if (rowIndex < 0 || rowIndex >= prev.length) return prev;
      let parsedStatus: number | undefined;
      if (cleaned === '') {
        parsedStatus = undefined;
      } else if (cleaned.length === 3) {
        const n = Number(cleaned);
        parsedStatus = Number.isInteger(n) && n >= 100 && n <= 599 ? n : undefined;
      } else {
        // Keep previous expectation while user is mid-keystroke (e.g. typing "3" -> "30" -> "301")
        return prev;
      }
      const next = prev.slice();
      next[rowIndex] = applyRowExpectation(next[rowIndex], next[rowIndex].expectedFinalUrl, parsedStatus);
      return next;
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    // Reset input so uploading the same file twice still triggers onChange
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_BATCH_FILE_BYTES) {
      setErrorMsg(
        `CSV file exceeds the 5 MB client-side limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
      );
      return;
    }

    try {
      const text = await file.text();
      setRawInput(text);
    } catch {
      setErrorMsg('Could not read the selected file locally.');
    }
  };

  const handleRun = async () => {
    setErrorMsg(null);
    const inputs = parseBatchInput(rawInput);
    if (inputs.length === 0) {
      setRows([]);
      setStatusDrafts({});
      setHasRun(true);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setHasRun(true);
    setRows([]);
    setStatusDrafts({});
    setProgress({ completed: 0, total: inputs.length });

    try {
      const finalRows = await runBatchTraceChunked(inputs, rules, {
        chunkSize: 50,
        signal: controller.signal,
        onProgress: (completed, total, partial) => {
          if (controller.signal.aborted) return;
          setProgress({ completed, total });
          setRows(partial);
        },
      });
      if (!controller.signal.aborted) {
        setRows(finalRows);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsRunning(false);
      }
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  };

  const handleClear = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setRawInput('');
    setRows([]);
    setStatusDrafts({});
    setProgress({ completed: 0, total: 0 });
    setActiveFilter('all');
    setErrorMsg(null);
    setHasRun(false);
  };

  const handleExportCsv = () => {
    if (visibleRows.length === 0) return;
    downloadBlob(
      exportBatchCsv(visibleRows),
      'routetrace-batch-qa.csv',
      'text/csv;charset=utf-8;',
    );
  };

  const handleExportJson = () => {
    if (visibleRows.length === 0) return;
    downloadBlob(
      exportBatchJson(visibleRows),
      'routetrace-batch-qa.json',
      'application/json;charset=utf-8;',
    );
  };

  const progressPct =
    progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0;

  return (
    <div
      data-batch-qa-panel
      className="flex h-full min-w-0 max-w-full flex-col gap-4 overflow-y-auto bg-[var(--bg-canvas)] p-3.5 sm:p-4"
    >
      {/* Input Card */}
      <section className="flex min-w-0 max-w-full flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            <h2 className="text-xs font-semibold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
              Batch QA
            </h2>
            <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
              {parsedPreviewCount} {parsedPreviewCount === 1 ? 'URL' : 'URLs'} queued
            </span>
            {qaSummary.evaluatedCount > 0 && (
              <span
                data-batch-qa-summary
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
              >
                <span className="text-[var(--status-ok)]">{qaSummary.passedCount} passed</span>
                <span className="text-[var(--text-muted)]">·</span>
                <span className={qaSummary.failedCount > 0 ? 'text-[var(--status-err)]' : 'text-[var(--text-secondary)]'}>
                  {qaSummary.failedCount} failed
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={handleFileUpload}
              className="hidden"
              data-batch-file-input
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload CSV</span>
            </button>
            {(rawInput || rows.length > 0) && (
              <button
                type="button"
                onClick={handleClear}
                className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium active:scale-[0.98]"
                title="Clear batch input and results"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <label htmlFor="rt-batch-input" className="sr-only">
          Paste URLs or CSV
        </label>
        <textarea
          id="rt-batch-input"
          data-batch-textarea
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={'Paste URLs or CSV (optional: url,expected_url,expected_status)\n/old-page\nhttps://example.com/blog/post,/blog/new,200'}
          rows={4}
          spellCheck={false}
          className="min-h-[96px] w-full min-w-0 resize-y rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
        />

        {parsedPreviewCount >= MAX_BATCH_ROWS && (
          <p className="text-[11px] text-[var(--status-warn)]">
            Showing first {MAX_BATCH_ROWS.toLocaleString()} rows (client-side cap).
          </p>
        )}

        {errorMsg && (
          <div className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--status-err)]/30 bg-[var(--status-err-bg)] px-3 py-2 text-xs text-[var(--status-err)]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{errorMsg}</span>
          </div>
        )}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {isRunning ? (
              <button
                type="button"
                data-batch-cancel
                onClick={handleCancel}
                className="rt-btn-secondary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium active:scale-[0.98] sm:h-8"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="button"
                data-batch-run
                disabled={parsedPreviewCount === 0}
                onClick={handleRun}
                className="rt-btn-primary inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:h-8"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Batch QA</span>
              </button>
            )}

            <span className="text-[11px] text-[var(--text-muted)]">
              100% local in browser · max 5 MB
            </span>
          </div>

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-batch-export-csv
                onClick={handleExportCsv}
                disabled={visibleRows.length === 0}
                className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                data-batch-export-json
                onClick={handleExportJson}
                disabled={visibleRows.length === 0}
                className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
            </div>
          )}
        </div>

        {/* Live chunked progress bar */}
        {isRunning && progress.total > 0 && (
          <div data-batch-progress className="flex min-w-0 flex-col gap-1.5 pt-1">
            <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
              <span>Running traces…</span>
              <span>
                {progress.completed} / {progress.total} rows ({progressPct}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--text-primary)] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Filter Pills */}
      {rows.length > 0 && (
        <div
          data-batch-filters
          className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.id;
            const count = filterCounts[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                data-batch-filter={opt.id}
                onClick={() => setActiveFilter(opt.id)}
                className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-all duration-150 active:scale-[0.98] ${
                  active
                    ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                    active
                      ? 'bg-[var(--bg-canvas)]/20 text-[var(--bg-canvas)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Results Table or Calm Empty State */}
      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-10 text-center">
          <ListChecks className="mb-2 h-6 w-6 text-[var(--text-muted)]" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {hasRun
              ? 'No valid URLs found to trace'
              : rules.length === 0
                ? 'Paste a config and URL list to run Batch QA'
                : 'Ready to test multiple URLs at once'}
          </p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
            {rules.length === 0
              ? 'Your editor currently has 0 rules. Add rules or load a sample from the top bar, then paste URLs or upload a CSV to audit every route.'
              : 'Paste newline-separated URLs or upload a local CSV file above, then click Run Batch QA.'}
          </p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-8 text-center">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            No rows match the selected filter.
          </p>
        </div>
      ) : (
        <div className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="px-3 py-2.5">Input</th>
                  <th className="px-3 py-2.5">Final URL</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Expected</th>
                  <th className="px-3 py-2.5">QA</th>
                  <th className="px-3 py-2.5">Hops</th>
                  <th className="px-3 py-2.5">Matched Line</th>
                  <th className="px-3 py-2.5">Result Type</th>
                  <th className="px-3 py-2.5">Warning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {visibleRows.map((row) => {
                  const rowIndex = rows.indexOf(row);
                  const statusValue =
                    statusDrafts[rowIndex] !== undefined
                      ? statusDrafts[rowIndex]
                      : row.expectedStatus !== undefined
                        ? String(row.expectedStatus)
                        : '';
                  return (
                    <tr
                      key={`${rowIndex}-${row.inputUrl}`}
                      className="align-top transition-colors hover:bg-[var(--bg-subtle)]/60"
                    >
                      <td className="max-w-[180px] px-3 py-2.5 font-mono text-[11px] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                        {row.inputUrl}
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5 font-mono text-[11px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                        {row.finalUrl}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${getStatusBadgeClass(row)}`}
                        >
                          {row.finalStatus}
                        </span>
                      </td>
                      <td className="min-w-[220px] px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            data-batch-expected-url
                            value={row.expectedFinalUrl ?? ''}
                            onChange={(e) => handleUpdateExpectedUrl(rowIndex, e.target.value)}
                            placeholder="Expected URL"
                            aria-label={`Expected URL for ${row.inputUrl}`}
                            className="h-7 min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 font-mono text-[10px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            data-batch-expected-status
                            value={statusValue}
                            onChange={(e) => handleUpdateExpectedStatus(rowIndex, e.target.value)}
                            placeholder="Code"
                            aria-label={`Expected status for ${row.inputUrl}`}
                            className="h-7 w-14 shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 font-mono text-[10px] tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                          />
                        </div>
                        {row.passed === false && row.mismatches && row.mismatches.length > 0 && (
                          <div
                            data-batch-mismatch
                            className="mt-1 flex flex-col gap-0.5 font-mono text-[10px] leading-snug text-[var(--status-err)] [overflow-wrap:anywhere]"
                          >
                            {row.mismatches.map((m, mi) => (
                              <span key={mi}>{m}</span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {row.passed === true ? (
                          <span
                            data-batch-qa-badge="pass"
                            className="inline-flex items-center rounded-full border border-[var(--status-ok)]/25 bg-[var(--status-ok-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-ok)]"
                          >
                            PASS
                          </span>
                        ) : row.passed === false ? (
                          <span
                            data-batch-qa-badge="fail"
                            className="inline-flex items-center rounded-full border border-[var(--status-err)]/25 bg-[var(--status-err-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--status-err)]"
                          >
                            FAIL
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                        {row.hops}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {row.matchedLine !== null ? (
                          <button
                            type="button"
                            onClick={() => onJumpToLine(row.matchedLine!)}
                            className="rt-btn-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 font-mono text-[10px] font-medium tabular-nums"
                            title={`Jump to line ${row.matchedLine}`}
                          >
                            <Code2 className="h-3 w-3 opacity-70" />
                            <span>Line {row.matchedLine}</span>
                            <ArrowUpRight className="h-3 w-3 opacity-60" />
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--text-primary)]">
                        {getResultTypeLabel(row)}
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5 text-[11px] leading-snug text-[var(--status-warn)] [overflow-wrap:anywhere]">
                        {row.warning ? row.warning : <span className="text-[var(--text-muted)]">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
