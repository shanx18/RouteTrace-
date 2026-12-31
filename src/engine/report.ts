import type {
  Diagnostic,
  DiagnosticSeverity,
  ParseResult,
  Platform,
  RouteRule,
} from './types';

export interface SafetyDeduction {
  category: string;
  label: string;
  count: number;
  pointsEach: number;
  maxCap: number;
  totalDeducted: number;
  lines: number[];
}

export interface SafetyCounts {
  loops: number;
  chains: number;
  shadowed: number;
  duplicates: number;
  openRedirects: number;
  catchAllMasking: number;
  soft404Risk: number;
  statusCodeRisks: number;
  parseErrors: number;
}

export interface SafetyFinding {
  id: string;
  severity: DiagnosticSeverity;
  label: string;
  message: string;
  line: number;
}

export interface MigrationSafetyReport {
  platform: Platform;
  ruleCount: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  totalDeducted: number;
  summary: string;
  deductions: SafetyDeduction[];
  counts: SafetyCounts;
  findings: SafetyFinding[];
  generatedAt: string;
}

const CATCH_ALL_SOURCES = new Set(['*', '/*', '/(.*)', '/:path*', '/:splat', '^/.*$', '^/(.*)$']);

function isCatchAllRule(rule: RouteRule): boolean {
  const src = rule.source.trim();
  if (rule.platform === 'nginx' && src === '/') return true;
  return CATCH_ALL_SOURCES.has(src);
}

function uniqueSortedLines(lines: number[]): number[] {
  return Array.from(new Set(lines.filter((n) => Number.isFinite(n) && n > 0))).sort((a, b) => a - b);
}

function scoreToGrade(score: number): MigrationSafetyReport['grade'] {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function makeDeduction(
  category: string,
  label: string,
  pointsEach: number,
  maxCap: number,
  lines: number[],
): SafetyDeduction | null {
  const uniqueLines = uniqueSortedLines(lines);
  const count = uniqueLines.length;
  if (count === 0) return null;
  const totalDeducted = Math.min(maxCap, count * pointsEach);
  return {
    category,
    label,
    count,
    pointsEach,
    maxCap,
    totalDeducted,
    lines: uniqueLines,
  };
}

function sanitizeMdText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/`/g, "'")
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function buildSummary(
  ruleCount: number,
  score: number,
  counts: SafetyCounts,
  loopLines: number[],
): string {
  if (ruleCount === 0) {
    return 'Add rules to generate a Migration Safety Report.';
  }
  if (counts.loops > 0) {
    const lineRef = loopLines.length > 0 ? ` (line ${loopLines.slice(0, 3).join(', ')})` : '';
    return `Do not deploy yet — infinite loop detected${lineRef}. Browsers will abort affected requests until the cycle is broken.`;
  }
  if (score < 60) {
    return `Do not deploy yet — ${score}/100 health score indicates high-risk routing issues (loops, open redirects, or syntax errors) that should be fixed before migrating.`;
  }
  if (score < 90) {
    return `Review before migrating — configuration is workable (${score}/100), but addressing the flagged warnings will reduce SEO and redirect risks.`;
  }
  return `Ready to ship — configuration looks healthy (${score}/100) with no blocking migration risks detected.`;
}

/**
 * Compute a transparent 0–100 Migration Safety Report with explicit per-category
 * point deductions, grade, counts, line-numbered findings, and a plain-English summary.
 */
export function buildSafetyReport(
  platform: Platform,
  parseResult: ParseResult,
  diagnostics: Diagnostic[],
): MigrationSafetyReport {
  const rules = parseResult.rules;
  const ruleCount = rules.length;

  const loopDiags = diagnostics.filter((d) => d.category === 'infinite-loop');
  const openRedirectDiags = diagnostics.filter((d) => d.category === 'open-redirect');
  const duplicateDiags = diagnostics.filter((d) => d.category === 'duplicate-rule');
  const shadowedDiags = diagnostics.filter((d) => d.category === 'shadowed-rule');
  const parseSyntaxDiags = diagnostics.filter(
    (d) =>
      d.category === 'parse-error' ||
      d.category === 'regex-warning' ||
      d.category === 'invalid-status',
  );
  const chainDiags = diagnostics.filter((d) => d.category === 'redirect-chain');

  // Catch-all masking (catch-all precedes at least one later rule) & soft-404 risk (200 catch-all)
  const lastRuleIndex = rules.length - 1;
  const catchAllMaskingRules = rules.filter(
    (r, idx) => isCatchAllRule(r) && idx < lastRuleIndex,
  );
  const soft404Rules = rules.filter(
    (r) => isCatchAllRule(r) && r.statusCode === 200,
  );

  // Status-code migration risks: temporary 302/307 redirects, or Next.js explicit statusCode 301/302 (never match path text like /room-301)
  const statusRiskRules = rules.filter((r) => {
    if (r.kind !== 'redirect') return false;
    if (r.statusCode === 302 || r.statusCode === 307) return true;
    if (
      platform === 'nextjs' &&
      (r.statusCode === 301 || /\bstatusCode\s*:\s*(301|302)\b/.test(r.raw))
    ) {
      return true;
    }
    return false;
  });

  const catchAllCombinedLines = Array.from(
    new Set([
      ...catchAllMaskingRules.map((r) => r.line),
      ...soft404Rules.map((r) => r.line),
    ]),
  );

  const deductions: SafetyDeduction[] = [];
  const push = (d: SafetyDeduction | null) => {
    if (d) deductions.push(d);
  };

  push(makeDeduction('infinite-loop', 'Infinite loops', 25, 60, loopDiags.map((d) => d.line)));
  push(makeDeduction('open-redirect', 'Open redirects', 15, 30, openRedirectDiags.map((d) => d.line)));
  push(makeDeduction('duplicate-rule', 'Duplicate / unreachable rules', 10, 20, duplicateDiags.map((d) => d.line)));
  push(makeDeduction('shadowed-rule', 'Shadowed rules', 8, 24, shadowedDiags.map((d) => d.line)));
  push(makeDeduction('parse-error', 'Parse / regex / invalid-status errors', 10, 30, parseSyntaxDiags.map((d) => d.line)));
  push(makeDeduction('redirect-chain', 'Redirect chains', 4, 16, chainDiags.map((d) => d.line)));
  push(
    makeDeduction(
      'catch-all-risk',
      'Catch-all masking / soft-404 risk',
      6,
      18,
      catchAllCombinedLines,
    ),
  );
  push(
    makeDeduction(
      'status-code-risk',
      'Status-code migration risks (302/307 or Next.js 301/302)',
      2,
      10,
      statusRiskRules.map((r) => r.line),
    ),
  );

  const rawSum = deductions.reduce((acc, item) => acc + item.totalDeducted, 0);
  const score = Math.max(0, Math.min(100, 100 - rawSum));
  const grade = scoreToGrade(score);

  const counts: SafetyCounts = {
    loops: loopDiags.length,
    chains: chainDiags.length,
    shadowed: shadowedDiags.length,
    duplicates: duplicateDiags.length,
    openRedirects: openRedirectDiags.length,
    catchAllMasking: catchAllMaskingRules.length,
    soft404Risk: soft404Rules.length,
    statusCodeRisks: statusRiskRules.length,
    parseErrors: parseSyntaxDiags.length,
  };

  const findings: SafetyFinding[] = diagnostics.map((d) => ({
    id: d.id,
    severity: d.severity,
    label: d.title,
    message: d.message,
    line: d.line,
  }));

  for (const r of soft404Rules) {
    findings.push({
      id: `report-soft404-${r.line}`,
      severity: 'warning',
      label: 'Soft-404 catch-all risk',
      message: `Catch-all rule "${r.source}" returns HTTP 200 on unmatched missing paths.`,
      line: r.line,
    });
  }

  for (const r of catchAllMaskingRules) {
    if (!soft404Rules.some((s) => s.line === r.line)) {
      findings.push({
        id: `report-catchall-${r.line}`,
        severity: 'warning',
        label: 'Catch-all masking later rules',
        message: `Catch-all rule "${r.source}" appears before later rules and may intercept them.`,
        line: r.line,
      });
    }
  }

  for (const r of statusRiskRules) {
    findings.push({
      id: `report-status-${r.line}`,
      severity: 'info',
      label:
        platform === 'nextjs'
          ? 'Next.js status-code note (308/307)'
          : `Temporary redirect (HTTP ${r.statusCode})`,
      message:
        platform === 'nextjs'
          ? 'Next.js `permanent: true` emits HTTP 308 and `permanent: false` emits HTTP 307 (not 301/302).'
          : `Rule "${r.source}" uses temporary HTTP ${r.statusCode}; confirm whether permanent 301/308 is intended for SEO.`,
      line: r.line,
    });
  }

  const severityOrder: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.line - b.line);

  return {
    platform,
    ruleCount,
    score,
    grade,
    totalDeducted: rawSum,
    summary: buildSummary(
      ruleCount,
      score,
      counts,
      uniqueSortedLines(loopDiags.map((d) => d.line)),
    ),
    deductions,
    counts,
    findings,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Export a client-ready Markdown Migration Safety Report with HTML/backtick
 * sanitization so untrusted config snippets cannot inject raw markup.
 */
export function exportReportMarkdown(report: MigrationSafetyReport): string {
  const lines: string[] = [
    '# RouteTrace Migration Safety Report',
    '',
    `- **Platform:** ${report.platform}`,
    `- **Rules scanned:** ${report.ruleCount}`,
    `- **Health score:** ${report.score}/100 (Grade **${report.grade}**)`,
    `- **Generated:** ${report.generatedAt}`,
    '',
    '## Summary',
    '',
    sanitizeMdText(report.summary),
    '',
    '## Point Deductions',
    '',
  ];

  if (report.deductions.length === 0) {
    lines.push('No deductions — `100 - 0 = 100`.');
  } else {
    lines.push('| Category | Count | Points | Cap | Deducted | Lines |');
    lines.push('| --- | ---: | ---: | ---: | ---: | --- |');
    for (const d of report.deductions) {
      lines.push(
        `| ${sanitizeMdText(d.label)} | ${d.count} | -${d.pointsEach} | -${d.maxCap} | -${d.totalDeducted} | ${d.lines.join(', ')} |`,
      );
    }
    lines.push('');
    lines.push(`**Calculation:** \`100 - ${report.totalDeducted} = ${report.score}/100\` (clamped 0–100)`);
  }

  lines.push(
    '',
    '## Issue Counts',
    '',
    `- Infinite loops: ${report.counts.loops}`,
    `- Redirect chains: ${report.counts.chains}`,
    `- Shadowed rules: ${report.counts.shadowed}`,
    `- Duplicate rules: ${report.counts.duplicates}`,
    `- Open redirects: ${report.counts.openRedirects}`,
    `- Catch-all masking: ${report.counts.catchAllMasking}`,
    `- Soft-404 risk: ${report.counts.soft404Risk}`,
    `- Status-code risks: ${report.counts.statusCodeRisks}`,
    `- Parse / syntax errors: ${report.counts.parseErrors}`,
  );

  lines.push('', '## Findings', '');
  if (report.findings.length === 0) {
    lines.push('No findings reported.');
  } else {
    for (const f of report.findings) {
      lines.push(
        `- **[${f.severity.toUpperCase()}] Line ${f.line} — ${sanitizeMdText(f.label)}:** ${sanitizeMdText(f.message)}`,
      );
    }
  }

  return lines.join('\n');
}
