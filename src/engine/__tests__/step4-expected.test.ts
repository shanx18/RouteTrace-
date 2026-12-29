import { describe, expect, it } from 'vitest';
import {
  applyRowExpectation,
  exportBatchCsv,
  exportBatchJson,
  filterBatchRows,
  getBatchFilterCounts,
  getBatchQaSummary,
  parseBatchInput,
  traceBatchRow,
} from '../batch';
import { parseNetlify } from '../parsers/netlify';

describe('STEP 4: Expected vs Actual migration QA assertions', () => {
  it('parses header-based CSV with expected_url/expected_status and aliases', () => {
    const csvA = [
      'input,expected_url,expected_status',
      '/old,/new,200',
    ].join('\n');
    expect(parseBatchInput(csvA)).toEqual([
      { inputUrl: '/old', expectedUrl: '/new', expectedStatus: 200 },
    ]);

    const csvB = [
      'url,expected_final_url,status_expected',
      '/legacy,https://example.com/modern,302',
    ].join('\n');
    expect(parseBatchInput(csvB)).toEqual([
      { inputUrl: '/legacy', expectedUrl: 'https://example.com/modern', expectedStatus: 302 },
    ]);

    const csvC = [
      'source,expected,expectedStatus',
      '/docs,/guide,200',
    ].join('\n');
    expect(parseBatchInput(csvC)).toEqual([
      { inputUrl: '/docs', expectedUrl: '/guide', expectedStatus: 200 },
    ]);
  });

  it('parses positional 2–3 column CSV without header while ignoring non-URL notes', () => {
    const positional = [
      '/old,/new,200',
      '/ext,https://docs.example.test/start,302',
      '/only-url,/target',
      '/status-only,410',
      '/a,ignored-note',
    ].join('\n');

    expect(parseBatchInput(positional)).toEqual([
      { inputUrl: '/old', expectedUrl: '/new', expectedStatus: 200 },
      { inputUrl: '/ext', expectedUrl: 'https://docs.example.test/start', expectedStatus: 302 },
      { inputUrl: '/only-url', expectedUrl: '/target' },
      { inputUrl: '/status-only', expectedStatus: 410 },
      { inputUrl: '/a' },
    ]);
  });

  it('does not split plain URLs containing commas inside query parameters', () => {
    const plain = [
      '/search?tags=a,b,c',
      'https://example.com/filter?ids=1,2,3',
    ].join('\n');

    expect(parseBatchInput(plain)).toEqual([
      { inputUrl: '/search?tags=a,b,c' },
      { inputUrl: 'https://example.com/filter?ids=1,2,3' },
    ]);
  });

  it('evaluates exact relative & absolute URL match/mismatch (stripping trailing #hash)', () => {
    const rules = parseNetlify(
      [
        '/old /new 301',
        '/ext https://docs.example.test/guide 302',
      ].join('\n'),
    ).rules;

    const relPass = traceBatchRow(
      { inputUrl: 'https://app.test/old', expectedUrl: '/new#section', expectedStatus: 200 },
      rules,
    );
    expect(relPass.passed).toBe(true);
    expect(relPass.mismatches).toBeUndefined();

    const relFail = traceBatchRow(
      { inputUrl: '/old', expectedUrl: '/wrong' },
      rules,
    );
    expect(relFail.passed).toBe(false);
    expect(relFail.mismatches).toEqual(['URL: expected /wrong, got /new']);

    const absPass = traceBatchRow(
      { inputUrl: '/ext', expectedUrl: 'https://docs.example.test/guide#top', expectedStatus: 302 },
      rules,
    );
    expect(absPass.passed).toBe(true);

    const absOriginFail = traceBatchRow(
      { inputUrl: '/ext', expectedUrl: 'https://other.example.test/guide' },
      rules,
    );
    expect(absOriginFail.passed).toBe(false);
    expect(absOriginFail.mismatches?.[0]).toContain('URL: expected https://other.example.test/guide');
  });

  it('evaluates status match/mismatch, combined URL+status pass/fail, and undefined when unset', () => {
    const rules = parseNetlify(
      [
        '/old /new 301',
        '/gone /gone 410',
      ].join('\n'),
    ).rules;

    const unset = traceBatchRow({ inputUrl: '/old' }, rules);
    expect(unset.passed).toBeUndefined();
    expect(unset.mismatches).toBeUndefined();

    const statusPass = traceBatchRow({ inputUrl: '/gone', expectedStatus: 410 }, rules);
    expect(statusPass.passed).toBe(true);

    const statusFail = traceBatchRow({ inputUrl: '/gone', expectedStatus: 301 }, rules);
    expect(statusFail.passed).toBe(false);
    expect(statusFail.mismatches).toEqual(['Status: expected 301, got 410']);

    const bothFail = traceBatchRow(
      { inputUrl: '/old', expectedUrl: '/missing', expectedStatus: 301 },
      rules,
    );
    expect(bothFail.passed).toBe(false);
    expect(bothFail.mismatches).toEqual([
      'URL: expected /missing, got /new',
      'Status: expected 301, got 200',
    ]);

    // Inline re-evaluation updates pass/fail without re-running traceUrl
    const fixed = applyRowExpectation(bothFail, '/new', 200);
    expect(fixed.passed).toBe(true);
    expect(fixed.mismatches).toBeUndefined();
  });

  it('supports failed filter, filter counts, and QA summary stats', () => {
    const rules = parseNetlify('/old /new 301\n/gone /gone 410').rules;
    const rows = [
      traceBatchRow({ inputUrl: '/old', expectedUrl: '/new', expectedStatus: 200 }, rules),
      traceBatchRow({ inputUrl: '/old', expectedUrl: '/wrong' }, rules),
      traceBatchRow({ inputUrl: '/gone', expectedStatus: 200 }, rules),
      traceBatchRow({ inputUrl: '/plain' }, rules),
    ];

    expect(getBatchQaSummary(rows)).toEqual({
      passedCount: 1,
      failedCount: 2,
      evaluatedCount: 3,
    });
    expect(getBatchFilterCounts(rows).failed).toBe(2);
    expect(filterBatchRows(rows, 'failed').map((r) => r.expectedFinalUrl ?? r.expectedStatus)).toEqual([
      '/wrong',
      200,
    ]);
  });

  it('includes expected_url, expected_status, qa_result, and formula-safe diff in CSV and JSON exports', () => {
    const rules = parseNetlify('/old /new 301').rules;
    const failRow = traceBatchRow(
      {
        inputUrl: '/old',
        expectedUrl: '=HYPERLINK("https://evil.test")',
        expectedStatus: 301,
      },
      rules,
    );
    const passRow = traceBatchRow(
      {
        inputUrl: '/old',
        expectedUrl: '/new',
        expectedStatus: 200,
      },
      rules,
    );
    const unsetRow = traceBatchRow({ inputUrl: '/old' }, rules);

    const csv = exportBatchCsv([failRow, passRow, unsetRow]);
    const header = csv.split('\r\n')[0];
    expect(header).toBe(
      'Input URL,Final URL,Status,Hops,Matched Line,Result Type,Warning,expected_url,expected_status,qa_result,diff',
    );
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.test"")"');
    expect(csv).toContain(',FAIL,');
    expect(csv).toContain(',PASS,');

    const json = JSON.parse(exportBatchJson([failRow, passRow, unsetRow]));
    expect(json[0]).toMatchObject({
      expected_url: '=HYPERLINK("https://evil.test")',
      expected_status: 301,
      qa_result: 'FAIL',
    });
    expect(json[0].diff).toContain('URL: expected =HYPERLINK("https://evil.test"), got /new');
    expect(json[0].diff).toContain('Status: expected 301, got 200');
    expect(json[1]).toMatchObject({
      expected_url: '/new',
      expected_status: 200,
      qa_result: 'PASS',
      diff: '',
    });
    expect(json[2]).toMatchObject({
      expected_url: '',
      expected_status: null,
      qa_result: '',
      diff: '',
    });
  });
});
