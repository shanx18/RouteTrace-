import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Code2,
  Download,
  Info,
  Printer,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import {
  exportReportMarkdown,
  type MigrationSafetyReport,
} from '../engine/report';

export interface SafetyReportPanelProps {
  report: MigrationSafetyReport;
  onJumpToLine: (line: number) => void;
  onCopyShareLink: () => void;
}

function getGradeStyles(grade: MigrationSafetyReport['grade']): {
  ring: string;
  badge: string;
  text: string;
} {
  if (grade === 'A' || grade === 'B') {
    return {
      ring: 'border-[var(--status-ok)]/40 bg-[var(--status-ok-bg)]',
      badge: 'border-[var(--status-ok)]/30 bg-[var(--status-ok-bg)] text-[var(--status-ok)]',
      text: 'text-[var(--status-ok)]',
    };
  }
  if (grade === 'C') {
    return {
      ring: 'border-[var(--status-warn)]/40 bg-[var(--status-warn-bg)]',
      badge: 'border-[var(--status-warn)]/30 bg-[var(--status-warn-bg)] text-[var(--status-warn)]',
      text: 'text-[var(--status-warn)]',
    };
  }
  return {
    ring: 'border-[var(--status-err)]/40 bg-[var(--status-err-bg)]',
    badge: 'border-[var(--status-err)]/30 bg-[var(--status-err-bg)] text-[var(--status-err)]',
    text: 'text-[var(--status-err)]',
  };
}

function downloadMarkdown(content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'routetrace-migration-safety-report.md';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

export function SafetyReportPanel({
  report,
  onJumpToLine,
  onCopyShareLink,
}: SafetyReportPanelProps) {
  if (report.ruleCount === 0) {
    return (
      <div
        data-safety-report-empty
        className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-6 py-12 text-center"
      >
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          No rules scanned yet
        </h3>
        <p className="mt-1.5 max-w-sm text-[13px] leading-[1.5] text-[var(--text-secondary)]">
          Add rules to generate a Migration Safety Report.
        </p>
      </div>
    );
  }

  const gradeStyles = getGradeStyles(report.grade);

  return (
    <div
      data-safety-report-panel
      className="flex h-full min-w-0 max-w-full flex-col gap-4 overflow-y-auto bg-[var(--bg-canvas)] p-3.5 sm:p-4"
    >
      {/* Action Bar (hidden when printing PDF) */}
      <div className="rt-print-hide flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <h2 className="text-xs font-semibold tracking-tight text-[var(--text-primary)] sm:text-[13px]">
            Migration Safety Report
          </h2>
          <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
            {report.platform} · {report.ruleCount} {report.ruleCount === 1 ? 'rule' : 'rules'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-report-share-btn
            onClick={onCopyShareLink}
            className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98]"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Copy Share Link</span>
          </button>
          <button
            type="button"
            data-report-md-btn
            onClick={() => downloadMarkdown(exportReportMarkdown(report))}
            className="rt-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Markdown</span>
          </button>
          <button
            type="button"
            data-report-print-btn
            onClick={() => window.print()}
            className="rt-btn-primary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium active:scale-[0.98]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Report Surface */}
      <div
        data-safety-report-printable
        className="flex min-w-0 max-w-full flex-col gap-4"
      >
        {/* Print-only Heading */}
        <div className="hidden print:block print:border-b print:border-black/15 print:pb-3">
          <h1 className="text-xl font-bold text-black">RouteTrace Migration Safety Report</h1>
          <p className="mt-1 font-mono text-xs text-neutral-600">
            Platform: {report.platform} · Rules: {report.ruleCount} · Generated: {report.generatedAt}
          </p>
        </div>

        {/* Score + Plain-English Summary Card */}
        <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center sm:gap-5">
          <div
            className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full border-2 ${gradeStyles.ring}`}
          >
            <span
              data-report-score
              className={`font-mono text-2xl font-bold leading-none tabular-nums ${gradeStyles.text}`}
            >
              {report.score}
            </span>
            <span className="mt-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
              / 100
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-report-grade
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${gradeStyles.badge}`}
              >
                Grade {report.grade}
              </span>
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                100 − {report.totalDeducted} = {report.score}
                {report.totalDeducted > 100 ? ' (clamped 0–100)' : ''}
              </span>
            </div>
            <p
              data-report-summary
              className="mt-2 text-xs leading-relaxed text-[var(--text-primary)] sm:text-[13px] [overflow-wrap:anywhere]"
            >
              {report.summary}
            </p>
          </div>
        </section>

        {/* Issue Counts Grid */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {(
            [
              ['Loops', report.counts.loops],
              ['Chains', report.counts.chains],
              ['Shadowed', report.counts.shadowed],
              ['Duplicates', report.counts.duplicates],
              ['Open Redirects', report.counts.openRedirects],
              ['Catch-all Mask', report.counts.catchAllMasking],
              ['Soft-404 Risk', report.counts.soft404Risk],
              ['Status Risks', report.counts.statusCodeRisks],
              ['Parse Errors', report.counts.parseErrors],
            ] as const
          ).map(([label, value]) => (
            <div
              key={label}
              className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2"
            >
              <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {label}
              </span>
              <span className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {value}
              </span>
            </div>
          ))}
        </div>

        {/* Point Deductions Table */}
        <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3.5 py-2.5">
            <h3 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
              Point Deductions
            </h3>
            <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
              100 − {report.totalDeducted} = {report.score}
              {report.totalDeducted > 100 ? ' (clamped 0–100)' : ''}
            </span>
          </div>

          {report.deductions.length === 0 ? (
            <p className="px-3.5 py-4 text-xs text-[var(--text-secondary)]">
              Zero deductions — every check passed with a clean 100/100 score.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-3.5 py-2">Category</th>
                    <th className="px-3 py-2 text-right">Count</th>
                    <th className="px-3 py-2 text-right">Each</th>
                    <th className="px-3 py-2 text-right">Cap</th>
                    <th className="px-3 py-2 text-right">Deducted</th>
                    <th className="px-3.5 py-2">Lines</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {report.deductions.map((d) => (
                    <tr key={d.category}>
                      <td className="px-3.5 py-2 text-[var(--text-primary)]">{d.label}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {d.count}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        −{d.pointsEach}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        −{d.maxCap}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[var(--status-err)]">
                        −{d.totalDeducted}
                      </td>
                      <td className="px-3.5 py-2">
                        <div className="flex flex-wrap gap-1">
                          {d.lines.slice(0, 6).map((line) => (
                            <button
                              key={line}
                              type="button"
                              onClick={() => onJumpToLine(line)}
                              className="rt-btn-secondary inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-full px-2 font-mono text-[10px] tabular-nums"
                            >
                              L{line}
                            </button>
                          ))}
                          {d.lines.length > 6 && (
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              +{d.lines.length - 6}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Findings List */}
        <section className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3.5 py-2.5">
            <h3 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
              Line-Numbered Findings
            </h3>
            <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
              {report.findings.length}
            </span>
          </div>

          {report.findings.length === 0 ? (
            <p className="px-3.5 py-4 text-xs text-[var(--text-secondary)]">
              No findings reported for this configuration.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {report.findings.map((f) => (
                <li
                  key={f.id}
                  className="flex min-w-0 flex-wrap items-start justify-between gap-2 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    {f.severity === 'error' ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-err)]" />
                    ) : f.severity === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-info)]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[var(--text-primary)]">{f.label}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                        {f.message}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJumpToLine(f.line)}
                    className="rt-btn-secondary rt-print-hide inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 font-mono text-[10.5px] font-medium tabular-nums"
                  >
                    <Code2 className="h-3 w-3 opacity-70" />
                    <span>Line {f.line}</span>
                    <ArrowUpRight className="h-3 w-3 opacity-60" />
                  </button>
                  <span className="hidden font-mono text-[10.5px] text-neutral-600 print:inline">
                    Line {f.line}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
