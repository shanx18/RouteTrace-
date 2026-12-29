import { traceUrl } from './matcher';
import type { BatchTestOptions, BatchTestRow, RouteRule, TraceResult } from './types';

export const MAX_BATCH_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_BATCH_ROWS = 5000;

export type BatchFilter =
  | 'all'
  | 'loops'
  | 'chains'
  | 'catch-all'
  | 'passthrough'
  | 'errors';

export interface BatchInputRow {
  inputUrl: string;
  /** Reserved for Step 4 Expected vs Actual migration QA assertions */
  expectedUrl?: string;
  /** Reserved for Step 4 Expected vs Actual migration QA assertions */
  expectedStatus?: number;
}

export interface BatchRowResult extends BatchTestRow {
  outcome: TraceResult['outcome'];
  totalRedirects: number;
  isCatchAllMatch: boolean;
}

export interface BatchChunkedOptions extends BatchTestOptions {
  chunkSize?: number;
  onProgress?: (completed: number, total: number, rows: BatchRowResult[]) => void;
  signal?: AbortSignal;
}

/**
 * Parse RFC-4180 CSV text into rows while respecting quoted commas, escaped
 * double quotes (`""`), embedded newlines inside quotes, and CRLF endings.
 */
function parseCsvRecords(raw: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
      if (records.length >= MAX_BATCH_ROWS + 1) {
        return records;
      }
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    records.push(row);
  }

  return records;
}

const HEADER_URL_RE = /^(input|url|input_url|inputurl|source|from|request|request_url|path)$/i;
const HEADER_EXPECTED_URL_RE = /^(expected|expected_url|expectedurl|expected_final|expected_final_url|target|destination)$/i;
const HEADER_EXPECTED_STATUS_RE = /^(expected_status|expectedstatus|status_expected|status)$/i;

function isLikelyHeaderRow(cells: string[]): boolean {
  if (cells.length === 0) return false;
  const first = cells[0].trim();
  if (!first || first.startsWith('/') || /^https?:\/\//i.test(first)) return false;
  return cells.some((c) => {
    const t = c.trim();
    return (
      HEADER_URL_RE.test(t) ||
      HEADER_EXPECTED_URL_RE.test(t) ||
      HEADER_EXPECTED_STATUS_RE.test(t)
    );
  });
}

function parseOptionalStatus(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 100 || n > 599) return undefined;
  return n;
}

/**
 * Parse newline-separated URLs or CSV input (with optional header row) into
 * normalized BatchInputRow entries capped at `MAX_BATCH_ROWS`.
 */
export function parseBatchInput(raw: string): BatchInputRow[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];

  // Strip UTF-8 BOM if present
  const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const looksCsv = cleaned.includes(',') || cleaned.includes('"');

  if (!looksCsv) {
    const rows: BatchInputRow[] = [];
    const lines = cleaned.split(/\r\n|\n|\r/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      rows.push({ inputUrl: trimmed });
      if (rows.length >= MAX_BATCH_ROWS) break;
    }
    return rows;
  }

  const records = parseCsvRecords(cleaned);
  if (records.length === 0) return [];

  // Skip leading blank/comment records before checking header
  let startIdx = 0;
  while (startIdx < records.length) {
    const first = (records[startIdx][0] ?? '').trim();
    const allEmpty = records[startIdx].every((c) => !c.trim());
    if (allEmpty || first.startsWith('#')) {
      startIdx++;
      continue;
    }
    break;
  }

  if (startIdx >= records.length) return [];

  let urlCol = 0;
  let expectedUrlCol = -1;
  let expectedStatusCol = -1;

  if (isLikelyHeaderRow(records[startIdx])) {
    const headers = records[startIdx].map((h) => h.trim());
    const foundUrl = headers.findIndex((h) => HEADER_URL_RE.test(h));
    if (foundUrl !== -1) urlCol = foundUrl;
    expectedUrlCol = headers.findIndex((h) => HEADER_EXPECTED_URL_RE.test(h));
    expectedStatusCol = headers.findIndex((h) => HEADER_EXPECTED_STATUS_RE.test(h));
    startIdx++;
  }

  const rows: BatchInputRow[] = [];
  for (let i = startIdx; i < records.length; i++) {
    const cols = records[i];
    const allEmpty = cols.every((c) => !c.trim());
    if (allEmpty) continue;
    const rawUrl = (cols[urlCol] ?? '').trim();
    if (!rawUrl || rawUrl.startsWith('#')) continue;

    const entry: BatchInputRow = { inputUrl: rawUrl };
    if (expectedUrlCol !== -1) {
      const expUrl = (cols[expectedUrlCol] ?? '').trim();
      if (expUrl) entry.expectedUrl = expUrl;
    }
    if (expectedStatusCol !== -1) {
      const expStatus = parseOptionalStatus(cols[expectedStatusCol]);
      if (expStatus !== undefined) entry.expectedStatus = expStatus;
    }

    rows.push(entry);
    if (rows.length >= MAX_BATCH_ROWS) break;
  }

  return rows;
}

/**
 * Trace a single batch input row against the parsed rules.
 */
export function traceBatchRow(
  input: BatchInputRow,
  rules: RouteRule[],
  options: BatchTestOptions = {},
): BatchRowResult {
  const trace = traceUrl(input.inputUrl, rules, {
    maxHops: options.maxHops,
    baseOrigin: options.baseOrigin,
  });

  const warningParts: string[] = [];
  if (trace.warnings.length > 0) {
    warningParts.push(...trace.warnings);
  }
  if (trace.outcome === 'loop') {
    warningParts.push('Infinite redirect loop detected.');
  } else if (trace.outcome === 'max-hops') {
    warningParts.push('Max redirect hop limit exceeded.');
  } else if (trace.outcome === 'external-redirect') {
    warningParts.push('Stops at external origin boundary.');
  }

  const row: BatchRowResult = {
    inputUrl: input.inputUrl,
    finalUrl: trace.finalUrl,
    finalStatus: trace.finalStatus,
    hops: trace.totalSteps,
    matchedLine: trace.matchedRule?.line ?? null,
    resultType: trace.resultType,
    outcome: trace.outcome,
    totalRedirects: trace.totalRedirects,
    isCatchAllMatch: trace.isCatchAllMatch,
    ...(warningParts.length > 0 ? { warning: warningParts.join(' ') } : {}),
    ...(input.expectedUrl !== undefined ? { expectedFinalUrl: input.expectedUrl } : {}),
    ...(input.expectedStatus !== undefined ? { expectedStatus: input.expectedStatus } : {}),
  };

  return row;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Execute batch traces in event-loop-friendly chunks so 500+ rows keep the UI
 * responsive. Supports cancellation via `AbortSignal` (returns rows completed
 * before cancellation without throwing).
 */
export async function runBatchTraceChunked(
  inputs: BatchInputRow[],
  rules: RouteRule[],
  options: BatchChunkedOptions = {},
): Promise<BatchRowResult[]> {
  const chunkSize = Math.max(1, Math.floor(options.chunkSize ?? 50));
  const capped = inputs.slice(0, MAX_BATCH_ROWS);
  const total = capped.length;
  const results: BatchRowResult[] = [];

  for (let start = 0; start < total; start += chunkSize) {
    if (options.signal?.aborted) break;

    const end = Math.min(start + chunkSize, total);
    for (let i = start; i < end; i++) {
      results.push(
        traceBatchRow(capped[i], rules, {
          maxHops: options.maxHops,
          baseOrigin: options.baseOrigin,
        }),
      );
    }

    options.onProgress?.(results.length, total, results.slice());

    if (end < total && !options.signal?.aborted) {
      await yieldToEventLoop();
    }
  }

  return results;
}

export function filterBatchRows(
  rows: BatchRowResult[],
  filter: BatchFilter,
): BatchRowResult[] {
  switch (filter) {
    case 'loops':
      return rows.filter(
        (r) => r.outcome === 'loop' || r.outcome === 'max-hops' || r.resultType === 'loop',
      );
    case 'chains':
      return rows.filter(
        (r) => r.outcome !== 'loop' && r.outcome !== 'max-hops' && r.totalRedirects >= 2,
      );
    case 'catch-all':
      return rows.filter((r) => r.isCatchAllMatch || r.resultType === 'catch-all');
    case 'passthrough':
      return rows.filter((r) => r.resultType === 'passthrough' || r.outcome === 'passthrough');
    case 'errors':
      return rows.filter(
        (r) =>
          r.outcome === 'loop' ||
          r.outcome === 'max-hops' ||
          r.finalStatus >= 400 ||
          Boolean(r.warning),
      );
    case 'all':
    default:
      return rows;
  }
}

export function getBatchFilterCounts(rows: BatchRowResult[]): Record<BatchFilter, number> {
  return {
    all: rows.length,
    loops: filterBatchRows(rows, 'loops').length,
    chains: filterBatchRows(rows, 'chains').length,
    'catch-all': filterBatchRows(rows, 'catch-all').length,
    passthrough: filterBatchRows(rows, 'passthrough').length,
    errors: filterBatchRows(rows, 'errors').length,
  };
}

/**
 * Formula-safe RFC-4180 CSV cell escaping. Neutralizes leading spreadsheet
 * formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`, and trimmed leading
 * `=`, `+`, `-`, `@`) by prepending `'`.
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe =
    /^[=+\-@\t\r]/.test(str) || /^[=+\-@]/.test(str.trimStart())
      ? `'${str}`
      : str;

  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportBatchCsv(rows: BatchRowResult[]): string {
  const header = [
    'Input URL',
    'Final URL',
    'Status',
    'Hops',
    'Matched Line',
    'Result Type',
    'Warning',
  ].join(',');

  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.inputUrl),
      escapeCsvCell(row.finalUrl),
      escapeCsvCell(row.finalStatus),
      escapeCsvCell(row.hops),
      escapeCsvCell(row.matchedLine ?? ''),
      escapeCsvCell(row.resultType),
      escapeCsvCell(row.warning ?? ''),
    ].join(','),
  );

  return [header, ...lines].join('\r\n');
}

export function exportBatchJson(rows: BatchRowResult[]): string {
  const payload = rows.map((row) => ({
    inputUrl: row.inputUrl,
    finalUrl: row.finalUrl,
    finalStatus: row.finalStatus,
    hops: row.hops,
    matchedLine: row.matchedLine,
    resultType: row.resultType,
    outcome: row.outcome,
    totalRedirects: row.totalRedirects,
    isCatchAllMatch: row.isCatchAllMatch,
    ...(row.warning ? { warning: row.warning } : {}),
  }));

  return JSON.stringify(payload, null, 2);
}
