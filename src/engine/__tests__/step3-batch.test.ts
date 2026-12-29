import { describe, expect, it, vi } from 'vitest';
import {
  escapeCsvCell,
  exportBatchCsv,
  exportBatchJson,
  filterBatchRows,
  getBatchFilterCounts,
  MAX_BATCH_FILE_BYTES,
  MAX_BATCH_ROWS,
  parseBatchInput,
  runBatchTraceChunked,
  traceBatchRow,
} from '../batch';
import { parseNetlify } from '../parsers/netlify';
import { decodeShareState, encodeShareState } from '../../utils/share';

describe('STEP 3: Batch QA engine & exports', () => {
  it('parses plain newline-separated URLs while skipping blank and # comment lines', () => {
    const raw = [
      '',
      '# Production migration URLs',
      '  /old-home  ',
      '',
      'https://example.com/blog/post?ref=1',
      '# Trailing comment',
      'myapp.com/pricing',
    ].join('\n');

    const rows = parseBatchInput(raw);
    expect(rows).toEqual([
      { inputUrl: '/old-home' },
      { inputUrl: 'https://example.com/blog/post?ref=1' },
      { inputUrl: 'myapp.com/pricing' },
    ]);
  });

  it('parses RFC-4180 quoted CSV with header row, commas, escaped quotes, and reserved expected fields', () => {
    const csv = [
      'url,expected_url,expected_status,notes',
      '"/old?q=a,b","/new?q=a,b",301,"Contains ""quotes"" and, comma"',
      '"/line\nbreak","/dest",200,"multi-line note"',
    ].join('\r\n');

    const rows = parseBatchInput(csv);
    expect(rows).toEqual([
      {
        inputUrl: '/old?q=a,b',
        expectedUrl: '/new?q=a,b',
        expectedStatus: 301,
      },
      {
        inputUrl: '/line\nbreak',
        expectedUrl: '/dest',
        expectedStatus: 200,
      },
    ]);
  });

  it('parses CSV without a header row using column 0 as input URL', () => {
    const csv = [
      '/a,ignored-1',
      '/b,ignored-2',
    ].join('\n');

    expect(parseBatchInput(csv)).toEqual([
      { inputUrl: '/a' },
      { inputUrl: '/b' },
    ]);
  });

  it('caps parsed batch rows at MAX_BATCH_ROWS (5000) and exposes 5 MB file limit', () => {
    expect(MAX_BATCH_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_BATCH_ROWS).toBe(5000);

    const lines = Array.from({ length: 5200 }, (_, i) => `/item-${i}`).join('\n');
    const rows = parseBatchInput(lines);
    expect(rows).toHaveLength(5000);
    expect(rows[0].inputUrl).toBe('/item-0');
    expect(rows[4999].inputUrl).toBe('/item-4999');
  });

  it('executes 600 rows across multiple chunks with progress callbacks', async () => {
    const rules = parseNetlify('/old /new 301\n/new /final 302').rules;
    const inputs = Array.from({ length: 600 }, (_, i) => ({
      inputUrl: i % 2 === 0 ? '/old' : `/page-${i}`,
    }));

    const onProgress = vi.fn();
    const results = await runBatchTraceChunked(inputs, rules, {
      chunkSize: 50,
      onProgress,
    });

    expect(results).toHaveLength(600);
    expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(12);
    expect(onProgress.mock.calls[0][0]).toBe(50);
    expect(onProgress.mock.calls[0][1]).toBe(600);
    expect(onProgress.mock.calls[onProgress.mock.calls.length - 1][0]).toBe(600);
  });

  it('supports clean AbortController cancellation mid-batch without throwing', async () => {
    const rules = parseNetlify('/a /b 301').rules;
    const inputs = Array.from({ length: 250 }, (_, i) => ({ inputUrl: `/u-${i}` }));
    const controller = new AbortController();

    const results = await runBatchTraceChunked(inputs, rules, {
      chunkSize: 50,
      signal: controller.signal,
      onProgress: (completed) => {
        if (completed >= 100) {
          controller.abort();
        }
      },
    });

    expect(results.length).toBe(100);
    expect(results.length).toBeLessThan(inputs.length);
  });

  it('filters all 6 categories accurately (all, loops, chains, catch-all, passthrough, errors)', () => {
    const rules = parseNetlify(
      [
        '/loop-a /loop-b 301',
        '/loop-b /loop-a 301',
        '/chain-1 /chain-2 301',
        '/chain-2 /chain-3 302',
        '/gone /gone 410',
        '/exact /exact-dest 301',
        '/* /index.html 200',
      ].join('\n'),
    ).rules;

    const noCatchAllRules = parseNetlify('/only /dest 301').rules;

    const rows = [
      traceBatchRow({ inputUrl: '/loop-a' }, rules),
      traceBatchRow({ inputUrl: '/chain-1' }, rules),
      traceBatchRow({ inputUrl: '/missing-spa' }, rules),
      traceBatchRow({ inputUrl: '/gone' }, rules),
      traceBatchRow({ inputUrl: '/exact' }, rules),
      traceBatchRow({ inputUrl: '/unmatched' }, noCatchAllRules),
      traceBatchRow({ inputUrl: '/exact#frag' }, rules),
    ];

    const counts = getBatchFilterCounts(rows);
    expect(counts.all).toBe(7);
    expect(counts.loops).toBe(1);
    expect(counts.chains).toBe(1);
    expect(counts['catch-all']).toBe(1);
    expect(counts.passthrough).toBe(1);
    expect(counts.errors).toBe(3); // loop + 410 status + hash warning

    expect(filterBatchRows(rows, 'loops').map((r) => r.inputUrl)).toEqual(['/loop-a']);
    expect(filterBatchRows(rows, 'chains').map((r) => r.inputUrl)).toEqual(['/chain-1']);
    expect(filterBatchRows(rows, 'catch-all').map((r) => r.inputUrl)).toEqual(['/missing-spa']);
    expect(filterBatchRows(rows, 'passthrough').map((r) => r.inputUrl)).toEqual(['/unmatched']);
    expect(filterBatchRows(rows, 'errors').map((r) => r.inputUrl)).toEqual([
      '/loop-a',
      '/gone',
      '/exact#frag',
    ]);
  });

  it('neutralizes CSV formula injection and properly quotes RFC-4180 special chars', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('\t=1')).toBe("'\t=1");
    expect(escapeCsvCell('\r=1')).toBe('"\'\r=1"');
    expect(escapeCsvCell('  =CMD()')).toBe("'  =CMD()");
    expect(escapeCsvCell('a,b"c\nd')).toBe('"a,b""c\nd"');
    expect(escapeCsvCell('plain')).toBe('plain');

    const rules = parseNetlify('/safe /ok 301').rules;
    const row = traceBatchRow({ inputUrl: '=HYPERLINK("https://evil.test")' }, rules);
    const csv = exportBatchCsv([row]);
    expect(csv).toContain('Input URL,Final URL,Status,Hops,Matched Line,Result Type,Warning');
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.test"")"');
  });

  it('exports valid JSON without undefined crashes', () => {
    const rules = parseNetlify('/old /new 301').rules;
    const rows = [
      traceBatchRow({ inputUrl: '/old' }, rules),
      traceBatchRow({ inputUrl: '/plain' }, []),
    ];

    const jsonStr = exportBatchJson(rows);
    const parsed = JSON.parse(jsonStr);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      inputUrl: '/old',
      finalUrl: '/new',
      finalStatus: 200,
      matchedLine: 1,
    });
    expect(parsed[1]).toMatchObject({
      inputUrl: '/plain',
      matchedLine: null,
      resultType: 'passthrough',
    });
  });

  it('round-trips the batch tab cleanly through #share= links', () => {
    const encoded = encodeShareState({
      platform: 'netlify',
      config: '/a /b 301',
      url: '/a',
      tab: 'batch',
    });
    const decoded = decodeShareState(`#share=${encoded}`);
    expect(decoded).toEqual({
      platform: 'netlify',
      config: '/a /b 301',
      url: '/a',
      tab: 'batch',
    });
  });
});
