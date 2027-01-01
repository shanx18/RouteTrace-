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
  | 'errors'
  | 'failed';

export interface BatchInputRow {
  inputUrl: string;
  /** Optional expected final URL for Expected vs Actual migration QA assertions */
  expectedUrl?: string;
  /** Optional expected final HTTP status for Expected vs Actual migration QA assertions */
  expectedStatus?: number;
}

export interface BatchRowResult extends BatchTestRow {
  outcome: TraceResult['outcome'];
  totalRedirects: number;
  isCatchAllMatch: boolean;
  /** True when all provided expectations match; false on mismatch; undefined if none set */
  passed?: boolean;
  /** Concise human-readable mismatch strings when `passed === false` */
  mismatches?: string[];
}

export interface BatchQaSummary {
  passedCount: number;
  failedCount: number;
  evaluatedCount: number;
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

  let dataCount = 0;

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
      const isBlank = row.every((c) => !c.trim());
      const isComment = (row[0] ?? '').trim().startsWith('#');
      if (!isBlank && !isComment) {
        records.push(row);
        dataCount++;
        if (dataCount >= MAX_BATCH_ROWS + 1) {
          return records;
        }
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    const isBlank = row.every((c) => !c.trim());
    const isComment = (row[0] ?? '').trim().startsWith('#');
    if (!isBlank && !isComment) {
      records.push(row);
    }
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

function looksLikeUrlOrPath(raw: string): boolean {
  const t = raw.trim();
  if (!t) return false;
  return /^(\/|https?:\/\/|\/\/)/i.test(t) || /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|\?|$)/i.test(t);
}

function lineLooksCsv(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return false;
  const qIdx = trimmed.indexOf('?');
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) return false;
  // Comma appears before any query string -> CSV columns
  if (qIdx === -1 || commaIdx < qIdx) return true;
  // Comma is inside/after '?'; only treat as CSV when the segment after comma
  // starts with another URL/path or a 3-digit HTTP status code
  const afterComma = trimmed.slice(commaIdx + 1).trim();
  return /^(\/|https?:\/\/|\/\/|\d{3}(?:,|$))/i.test(afterComma);
}

const DEFAULT_COMPARE_ORIGIN = 'https://routetrace.local';

function stripHash(url: string): string {
  const hashIdx = url.indexOf('#');
  return hashIdx === -1 ? url : url.slice(0, hashIdx);
}

function normalizeUrlForCompare(url: string, compareAbsolute: boolean): string {
  const trimmed = stripHash(url.trim());
  try {
    const parsed = trimmed.startsWith('//')
      ? new URL(`https:${trimmed}`)
      : /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, DEFAULT_COMPARE_ORIGIN);
    if (compareAbsolute) {
      return `${parsed.origin}${parsed.pathname}${parsed.search}`;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

export function evaluateExpectation(
  finalUrl: string,
  finalStatus: number,
  expectedUrl?: string,
  expectedStatus?: number,
): { passed?: boolean; mismatches?: string[]; expectedFinalUrl?: string; expectedStatus?: number } {
  const cleanExpUrl = expectedUrl?.trim() ? expectedUrl.trim() : undefined;
  const cleanExpStatus =
    typeof expectedStatus === 'number' && Number.isInteger(expectedStatus)
      ? expectedStatus
      : undefined;

  if (cleanExpUrl === undefined && cleanExpStatus === undefined) {
    return {};
  }

  const mismatches: string[] = [];

  if (cleanExpUrl !== undefined) {
    const isAbsoluteExpected = /^https?:\/\//i.test(cleanExpUrl) || cleanExpUrl.startsWith('//');
    const normalizedExpected = normalizeUrlForCompare(cleanExpUrl, isAbsoluteExpected);
    const normalizedActual = normalizeUrlForCompare(finalUrl, isAbsoluteExpected);
    if (normalizedExpected !== normalizedActual) {
      mismatches.push(`URL: expected ${cleanExpUrl}, got ${finalUrl}`);
    }
  }

  if (cleanExpStatus !== undefined && cleanExpStatus !== finalStatus) {
    mismatches.push(`Status: expected ${cleanExpStatus}, got ${finalStatus}`);
  }

  return {
    passed: mismatches.length === 0,
    ...(mismatches.length > 0 ? { mismatches } : {}),
    ...(cleanExpUrl !== undefined ? { expectedFinalUrl: cleanExpUrl } : {}),
    ...(cleanExpStatus !== undefined ? { expectedStatus: cleanExpStatus } : {}),
  };
}

/**
 * Re-evaluate a single row's Expected vs Actual assertions inline without
 * re-running the entire batch trace.
 */
export function applyRowExpectation(
  row: BatchRowResult,
  expectedUrl: string | undefined,
  expectedStatus: number | undefined,
): BatchRowResult {
  const next: BatchRowResult = {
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
    ...evaluateExpectation(row.finalUrl, row.finalStatus, expectedUrl, expectedStatus),
  };
  return next;
}

/**
 * Parse newline-separated URLs or CSV input (with optional header row or
 * positional `input,expected_url,expected_status`) into normalized
 * BatchInputRow entries capped at `MAX_BATCH_ROWS`.
 */
export function parseBatchInput(raw: string): BatchInputRow[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];

  // Strip UTF-8 BOM if present
  const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rawLines = cleaned.split(/\r\n|\n|\r/);
  const looksCsv = cleaned.includes('"') || rawLines.some(lineLooksCsv);

  if (!looksCsv) {
    const rows: BatchInputRow[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      rows.push({ inputUrl: trimmed });
      if (rows.length >= MAX_BATCH_ROWS) break;
    }
    return rows;
  }

  const hasQuotes = cleaned.includes('"');
  const firstNonEmptyLine = rawLines.find((l) => {
    const t = l.trim();
    return t && !t.startsWith('#');
  });
  const firstIsHeader =
    firstNonEmptyLine !== undefined && isLikelyHeaderRow(firstNonEmptyLine.split(','));

  // Mixed headerless paste (some CSV rows, some plain URLs with query commas like /search?tags=a,b):
  // evaluate lineLooksCsv per-line so plain query-comma URLs are never split at the query comma.
  if (!hasQuotes && !firstIsHeader) {
    const rows: BatchInputRow[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (!lineLooksCsv(trimmed)) {
        rows.push({ inputUrl: trimmed });
      } else {
        const cols = trimmed.split(',');
        const rawUrl = (cols[0] ?? '').trim();
        if (!rawUrl) continue;
        const entry: BatchInputRow = { inputUrl: rawUrl };
        const col1 = (cols[1] ?? '').trim();
        const col2 = (cols[2] ?? '').trim();
        if (looksLikeUrlOrPath(col1)) {
          entry.expectedUrl = col1;
        }
        const expStatus = parseOptionalStatus(col2);
        if (expStatus !== undefined) {
          entry.expectedStatus = expStatus;
        } else if (!entry.expectedUrl && parseOptionalStatus(col1) !== undefined) {
          entry.expectedStatus = parseOptionalStatus(col1);
        }
        rows.push(entry);
      }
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

  let hasHeader = false;
  let urlCol = 0;
  let expectedUrlCol = -1;
  let expectedStatusCol = -1;

  if (isLikelyHeaderRow(records[startIdx])) {
    hasHeader = true;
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
    if (hasHeader) {
      if (expectedUrlCol !== -1) {
        const expUrl = (cols[expectedUrlCol] ?? '').trim();
        if (expUrl) entry.expectedUrl = expUrl;
      }
      if (expectedStatusCol !== -1) {
        const expStatus = parseOptionalStatus(cols[expectedStatusCol]);
        if (expStatus !== undefined) entry.expectedStatus = expStatus;
      }
    } else {
      // Positional 2–3 column CSV without header (quoted input path)
      const col1 = (cols[1] ?? '').trim();
      const col2 = (cols[2] ?? '').trim();
      if (looksLikeUrlOrPath(col1)) {
        entry.expectedUrl = col1;
      }
      const expStatus = parseOptionalStatus(col2);
      if (expStatus !== undefined) {
        entry.expectedStatus = expStatus;
      } else if (!entry.expectedUrl && parseOptionalStatus(col1) !== undefined) {
        entry.expectedStatus = parseOptionalStatus(col1);
      }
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
    ...evaluateExpectation(
      trace.finalUrl,
      trace.finalStatus,
      input.expectedUrl,
      input.expectedStatus,
    ),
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
    case 'failed':
      return rows.filter((r) => r.passed === false);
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
    failed: filterBatchRows(rows, 'failed').length,
  };
}

export function getBatchQaSummary(rows: BatchRowResult[]): BatchQaSummary {
  let passedCount = 0;
  let failedCount = 0;
  for (const row of rows) {
    if (row.passed === true) passedCount++;
    else if (row.passed === false) failedCount++;
  }
  return {
    passedCount,
    failedCount,
    evaluatedCount: passedCount + failedCount,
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

function getQaResultLabel(row: BatchRowResult): 'PASS' | 'FAIL' | '' {
  if (row.passed === true) return 'PASS';
  if (row.passed === false) return 'FAIL';
  return '';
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
    'expected_url',
    'expected_status',
    'qa_result',
    'diff',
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
      escapeCsvCell(row.expectedFinalUrl ?? ''),
      escapeCsvCell(row.expectedStatus ?? ''),
      escapeCsvCell(getQaResultLabel(row)),
      escapeCsvCell(row.mismatches ? row.mismatches.join('; ') : ''),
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
    expected_url: row.expectedFinalUrl ?? '',
    expected_status: row.expectedStatus ?? null,
    qa_result: getQaResultLabel(row),
    diff: row.mismatches ? row.mismatches.join('; ') : '',
  }));

  return JSON.stringify(payload, null, 2);
}
