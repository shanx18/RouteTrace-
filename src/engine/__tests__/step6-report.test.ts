import { describe, expect, it } from 'vitest';
import { analyzeConfig } from '../analyzer';
import { parseConfig } from '../parsers';
import { buildSafetyReport, exportReportMarkdown } from '../report';
import { decodeShareState, encodeShareState } from '../../utils/share';

function makeReport(platform: 'netlify' | 'vercel' | 'nextjs' | 'nginx', config: string) {
  const parseResult = parseConfig(platform, config);
  const diagnostics = analyzeConfig(parseResult);
  return buildSafetyReport(platform, parseResult, diagnostics);
}

describe('STEP 6: Migration Safety Report', () => {
  it('handles empty config honestly (ruleCount === 0, empty summary)', () => {
    const report = makeReport('netlify', '');
    expect(report.ruleCount).toBe(0);
    expect(report.deductions).toEqual([]);
    expect(report.summary).toBe('Add rules to generate a Migration Safety Report.');
  });

  it('scores a clean config 100 / A with zero deductions', () => {
    const report = makeReport('netlify', '/old-pricing /pricing 301\n/docs /help 301');
    expect(report.score).toBe(100);
    expect(report.grade).toBe('A');
    expect(report.totalDeducted).toBe(0);
    expect(report.deductions).toEqual([]);
    expect(report.summary).toContain('Ready to ship');
  });

  it('clamps score at 0, assigns grade F, and warns Do not deploy on loop-heavy configs', () => {
    const config = [
      '/a /b 301',
      '/b /a 301',
      '/c /d 301',
      '/d /c 301',
      '/e /f 301',
      '/f /e 301',
      '/open https://evil.test/:splat 302',
    ].join('\n');
    const report = makeReport('netlify', config);
    expect(report.counts.loops).toBeGreaterThanOrEqual(2);
    expect(report.score).toBeGreaterThanOrEqual(0);
    expect(report.score).toBeLessThanOrEqual(39);
    expect(report.grade).toBe('F');
    expect(report.summary).toContain('Do not deploy yet');
  });

  it('detects catch-all masking and soft-404 risk', () => {
    const config = [
      '/* /index.html 200',
      '/pricing /plans 301',
    ].join('\n');
    const report = makeReport('netlify', config);
    expect(report.counts.catchAllMasking).toBe(1);
    expect(report.counts.soft404Risk).toBe(1);
    expect(report.deductions.some((d) => d.category === 'catch-all-risk')).toBe(true);
    expect(report.findings.some((f) => f.label.includes('Soft-404'))).toBe(true);
  });

  it('computes exact transparent deduction math (100 - sum === score)', () => {
    const config = [
      '/open/* :splat 302',
      '/c1 /c2 301',
      '/c2 /c3 301',
      '/* /index.html 200',
      '/shadowed /dest 301',
    ].join('\n');
    const report = makeReport('netlify', config);
    const sum = report.deductions.reduce((acc, d) => acc + d.totalDeducted, 0);
    expect(report.totalDeducted).toBe(sum);
    expect(report.score).toBe(Math.max(0, 100 - sum));
    expect(report.deductions.length).toBeGreaterThan(0);
  });

  it('exports sanitized client-ready Markdown with score, grade, deduction table, and findings', () => {
    const report = makeReport('netlify', '/a /b 301\n/b /a 301\n/x /<script>`bad` 302');
    const md = exportReportMarkdown(report);

    expect(md).toContain('# RouteTrace Migration Safety Report');
    expect(md).toContain(`Health score:** ${report.score}/100`);
    expect(md).toContain(`Grade **${report.grade}**`);
    expect(md).toContain('## Point Deductions');
    expect(md).toContain('| Category | Count | Points | Cap | Deducted | Lines |');
    expect(md).toContain('## Issue Counts');
    expect(md).toContain('## Findings');
    expect(md).not.toContain('<script>');
  });

  it('round-trips the report tab cleanly through #share= links', () => {
    const encoded = encodeShareState({
      platform: 'netlify',
      config: '/old /new 301',
      url: '/old',
      tab: 'report',
    });
    const decoded = decodeShareState(`#share=${encoded}`);
    expect(decoded).toEqual({
      platform: 'netlify',
      config: '/old /new 301',
      url: '/old',
      tab: 'report',
    });
  });
});
