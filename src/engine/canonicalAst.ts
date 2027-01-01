import { escapeCsvCell } from './batch';
import { translateConfig } from './translator';
import type {
  Platform,
  RouteCondition,
  RouteRule,
  RuleKind,
} from './types';

export type ExtendedFormat =
  | 'htaccess'
  | 'cloudflare-csv'
  | 'shopify-csv'
  | 'wordpress-csv';

export type AnyFormat = Platform | ExtendedFormat;

export interface CanonicalRule {
  line: number;
  raw: string;
  source: string;
  destination: string;
  statusCode: number;
  kind: RuleKind;
  isRegex?: boolean;
  flags?: string[];
  conditions?: RouteCondition[];
  permanent?: boolean;
  sourceFormat: AnyFormat;
}

export interface ExtendedParseResult {
  format: ExtendedFormat;
  ast: CanonicalRule[];
  rules: RouteRule[];
  notes: string[];
  errors: Array<{ line: number; message: string }>;
}

export interface CanonicalTranslationResult {
  sourceFormat: AnyFormat;
  targetFormat: AnyFormat;
  output: string;
  notes: string[];
  lossyCount: number;
}

export const EXTENDED_FORMAT_META: Record<
  ExtendedFormat,
  { label: string; shortLabel: string; filename: string; mimeType: string }
> = {
  htaccess: {
    label: 'Apache .htaccess',
    shortLabel: '.htaccess',
    filename: '.htaccess',
    mimeType: 'text/plain;charset=utf-8',
  },
  'cloudflare-csv': {
    label: 'Cloudflare Bulk Redirects CSV',
    shortLabel: 'Cloudflare CSV',
    filename: 'cloudflare-bulk-redirects.csv',
    mimeType: 'text/csv;charset=utf-8',
  },
  'shopify-csv': {
    label: 'Shopify Redirects CSV',
    shortLabel: 'Shopify CSV',
    filename: 'shopify-redirects.csv',
    mimeType: 'text/csv;charset=utf-8',
  },
  'wordpress-csv': {
    label: 'WordPress Redirection CSV',
    shortLabel: 'WordPress CSV',
    filename: 'wordpress-redirection.csv',
    mimeType: 'text/csv;charset=utf-8',
  },
};

export function isExtendedFormat(format: AnyFormat): format is ExtendedFormat {
  return (
    format === 'htaccess' ||
    format === 'cloudflare-csv' ||
    format === 'shopify-csv' ||
    format === 'wordpress-csv'
  );
}

function isCorePlatform(format: AnyFormat): format is Platform {
  return (
    format === 'netlify' ||
    format === 'vercel' ||
    format === 'nextjs' ||
    format === 'nginx'
  );
}

export function rulesToCanonicalAst(
  rules: RouteRule[],
  sourceFormat: AnyFormat,
): CanonicalRule[] {
  return rules.map((r) => ({
    line: r.line,
    raw: r.raw,
    source: r.source,
    destination: r.destination,
    statusCode: r.statusCode,
    kind: r.kind,
    ...(r.isRegex ? { isRegex: true } : {}),
    ...(r.flags && r.flags.length > 0 ? { flags: [...r.flags] } : {}),
    ...(r.conditions && r.conditions.length > 0 ? { conditions: [...r.conditions] } : {}),
    ...(r.permanent !== undefined ? { permanent: r.permanent } : {}),
    sourceFormat,
  }));
}

export function canonicalAstToRules(
  ast: CanonicalRule[],
  targetPlatform: Platform = 'netlify',
): RouteRule[] {
  return ast.map((c, idx) => ({
    id: `ast-${idx + 1}-L${c.line}`,
    line: c.line,
    raw: c.raw,
    platform: targetPlatform,
    source: c.source,
    destination: c.destination,
    statusCode: c.statusCode,
    kind: c.kind,
    ...(c.isRegex ? { isRegex: true } : {}),
    ...(c.flags && c.flags.length > 0 ? { flags: [...c.flags] } : {}),
    ...(c.conditions && c.conditions.length > 0 ? { conditions: [...c.conditions] } : {}),
    ...(c.permanent !== undefined ? { permanent: c.permanent } : {}),
    ...(c.kind === 'rewrite' ? { stopProcessing: true } : {}),
  }));
}

/* ============================================================================
 * Minimal RFC-4180 CSV parser (zero dependencies)
 * ============================================================================ */

function parseCsvRows(raw: string): Array<{ line: number; cells: string[] }> {
  const rows: Array<{ line: number; cells: string[] }> = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let lineNum = 1;
  let rowStartLine = 1;

  const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\r') {
          if (cleaned[i + 1] === '\n') {
            cell += '\r\n';
            i++;
          } else {
            cell += ch;
          }
          lineNum++;
        } else {
          if (ch === '\n') lineNum++;
          cell += ch;
        }
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++;
      row.push(cell);
      rows.push({ line: rowStartLine, cells: row });
      row = [];
      cell = '';
      lineNum++;
      rowStartLine = lineNum;
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push({ line: rowStartLine, cells: row });
  }

  return rows;
}

function unescapeBool(raw: string | undefined): boolean {
  const t = (raw ?? '').trim().toLowerCase();
  return t === 'true' || t === '1' || t === 'yes';
}

/* ============================================================================
 * 1. Apache .htaccess Parser & Serializer
 * ============================================================================ */

function mapHtaccessStatus(token: string | undefined): number | null {
  if (!token) return 302;
  const lower = token.toLowerCase();
  if (lower === 'permanent') return 301;
  if (lower === 'temp') return 302;
  if (lower === 'seeother') return 303;
  if (lower === 'gone') return 410;
  if (/^\d{3}$/.test(lower)) {
    const code = Number(lower);
    if (code >= 100 && code <= 599) return code;
  }
  return null;
}

function parseHtaccess(raw: string): ExtendedParseResult {
  const ast: CanonicalRule[] = [];
  const notes: string[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  const lines = raw.split(/\r\n|\n|\r/);
  let pendingConds: RouteCondition[] = [];
  let pendingCondLines: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (/^RewriteCond\b/i.test(trimmed)) {
      const m = trimmed.match(/^RewriteCond\s+(\S+)\s+(\S+)/i);
      if (m) {
        const condVar = m[1];
        const condVal = m[2];
        const condType: RouteCondition['type'] = /HTTP_HOST/i.test(condVar)
          ? 'host'
          : /QUERY_STRING/i.test(condVar)
            ? 'query'
            : /HTTP_COOKIE/i.test(condVar)
              ? 'cookie'
              : 'header';
        pendingConds.push({ type: condType, key: condVar, value: condVal });
        pendingCondLines.push(lineNum);
      }
      continue;
    }

    if (/^RedirectMatch\b/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/);
      let status = 302;
      let idx = 1;
      const maybeStatus = mapHtaccessStatus(parts[1]);
      if ((parts.length >= 4 || (parts.length >= 3 && maybeStatus === 410)) && maybeStatus !== null) {
        status = maybeStatus;
        idx = 2;
      }
      const source = parts[idx] ?? '';
      const destination = parts[idx + 1] ?? '';
      if (!source || (status !== 410 && !destination)) {
        errors.push({ line: lineNum, message: 'Incomplete RedirectMatch directive.' });
        continue;
      }
      ast.push({
        line: lineNum,
        raw: trimmed,
        source,
        destination: status === 410 ? '' : destination,
        statusCode: status,
        kind: status >= 400 ? 'status' : 'redirect',
        isRegex: true,
        permanent: status === 301 || status === 308,
        sourceFormat: 'htaccess',
      });
      pendingConds = [];
      pendingCondLines = [];
      continue;
    }

    if (/^Redirect\b/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/);
      let status = 302;
      let idx = 1;
      const maybeStatus = mapHtaccessStatus(parts[1]);
      if (parts.length >= 3 && maybeStatus !== null) {
        status = maybeStatus;
        idx = 2;
      }
      const source = parts[idx] ?? '';
      const destination = parts[idx + 1] ?? '';
      if (!source || (status !== 410 && !destination)) {
        errors.push({ line: lineNum, message: 'Incomplete Redirect directive.' });
        continue;
      }
      ast.push({
        line: lineNum,
        raw: trimmed,
        source,
        destination: status === 410 ? '' : destination,
        statusCode: status,
        kind: status >= 400 ? 'status' : 'redirect',
        permanent: status === 301 || status === 308,
        sourceFormat: 'htaccess',
      });
      pendingConds = [];
      pendingCondLines = [];
      continue;
    }

    if (/^RewriteRule\b/i.test(trimmed)) {
      const m = trimmed.match(/^RewriteRule\s+(\S+)\s+(\S+)(?:\s+\[([^\]]+)\])?/i);
      if (!m) {
        errors.push({ line: lineNum, message: 'Could not parse RewriteRule directive.' });
        pendingConds = [];
        pendingCondLines = [];
        continue;
      }
      const source = m[1];
      const destRaw = m[2];
      const flagStr = m[3] ?? '';
      const flags = flagStr
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean);

      let statusCode = 200;
      let kind: RuleKind = 'rewrite';
      const rFlag = flags.find((f) => /^R(?:=\d{3})?$/i.test(f));
      const gFlag = flags.some((f) => /^G$/i.test(f));
      if (gFlag) {
        statusCode = 410;
        kind = 'status';
      } else if (rFlag) {
        const codeMatch = rFlag.match(/=(\d{3})/);
        statusCode = codeMatch ? Number(codeMatch[1]) : 302;
        kind = 'redirect';
      }

      if (pendingConds.length > 0) {
        notes.push(
          `Line ${pendingCondLines[0]}: RewriteCond attached to RewriteRule on line ${lineNum} may not translate cleanly to all targets.`,
        );
      }

      ast.push({
        line: lineNum,
        raw: trimmed,
        source,
        destination: destRaw === '-' ? '' : destRaw,
        statusCode,
        kind,
        isRegex: true,
        flags,
        ...(pendingConds.length > 0 ? { conditions: pendingConds } : {}),
        ...(kind === 'redirect' ? { permanent: statusCode === 301 || statusCode === 308 } : {}),
        sourceFormat: 'htaccess',
      });
      pendingConds = [];
      pendingCondLines = [];
    }
  }

  return {
    format: 'htaccess',
    ast,
    rules: canonicalAstToRules(ast, 'netlify'),
    notes,
    errors,
  };
}

function serializeHtaccess(ast: CanonicalRule[]): { output: string; notes: string[]; lossyCount: number } {
  const lines: string[] = [
    '# Translated by RouteTrace (Apache .htaccess)',
    'RewriteEngine On',
    '',
  ];
  const notes: string[] = [];
  let lossyCount = 0;

  for (const r of ast) {
    if (r.conditions && r.conditions.length > 0) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Rule condition(s) cannot be serialized identically to .htaccess — review RewriteCond manually.`,
      );
    }
    if (r.flags?.includes('force') || r.flags?.includes('beforeFiles')) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Flag "${r.flags.join(',')}" has no direct .htaccess equivalent and was omitted.`,
      );
    }

    if (r.kind === 'status' && r.statusCode === 410) {
      lines.push(`RewriteRule ${r.source} - [G,L]`);
      notes.push(`Line ${r.line}: Mapped HTTP 410 status-only rule to Apache [G,L] flag.`);
      continue;
    }

    if (r.kind === 'status') {
      if (r.statusCode === 403 || r.statusCode === 404 || (r.statusCode >= 400 && r.statusCode <= 599)) {
        const cleanSrc = r.source.startsWith('^') ? r.source : `^${r.source.replace(/^\//, '')}$`;
        lines.push(`RewriteRule ${cleanSrc} - [R=${r.statusCode},L]`);
        lossyCount++;
        notes.push(`Line ${r.line}: Mapped HTTP ${r.statusCode} status-only rule to Apache RewriteRule [R=${r.statusCode},L].`);
      } else {
        lines.push(`# [UNSUPPORTED STATUS] ${r.statusCode} ${r.source} ${r.destination}`.trimEnd());
        lossyCount++;
        notes.push(`Line ${r.line}: Status-only rule (HTTP ${r.statusCode}) is not directly supported as an Apache Redirect directive.`);
      }
      continue;
    }

    if (r.isRegex || r.kind === 'rewrite') {
      const ruleFlags: string[] = [];
      if (r.kind === 'redirect') {
        ruleFlags.push(`R=${r.statusCode}`);
      }
      if (r.flags?.some((f) => f.toUpperCase() === 'NC')) ruleFlags.push('NC');
      if (r.flags?.some((f) => f.toUpperCase() === 'QSA')) ruleFlags.push('QSA');
      ruleFlags.push('L');
      lines.push(`RewriteRule ${r.source} ${r.destination || '-'} [${ruleFlags.join(',')}]`);
      continue;
    }

    lines.push(`Redirect ${r.statusCode} ${r.source} ${r.destination}`);
  }

  return { output: lines.join('\n'), notes, lossyCount };
}

/* ============================================================================
 * 2. Cloudflare Bulk Redirects CSV Parser & Serializer
 * ============================================================================ */

function parseCloudflareCsv(raw: string): ExtendedParseResult {
  const rows = parseCsvRows(raw).filter((r) => r.cells.some((c) => c.trim()));
  const ast: CanonicalRule[] = [];
  const notes: string[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  if (rows.length === 0) return { format: 'cloudflare-csv', ast, rules: [], notes, errors };

  let startIdx = 0;
  const firstLower = rows[0].cells.map((c) => c.trim().toLowerCase());
  const hasHeader = firstLower.includes('source_url') || firstLower.includes('target_url');
  let srcIdx = 0;
  let dstIdx = 1;
  let codeIdx = 2;
  let qsIdx = 3;
  let subIdx = 4;
  let subpathIdx = 5;
  let suffixIdx = 6;

  if (hasHeader) {
    const foundSrc = firstLower.indexOf('source_url');
    const foundDst = firstLower.indexOf('target_url');
    srcIdx = foundSrc !== -1 ? foundSrc : -1;
    dstIdx = foundDst !== -1 ? foundDst : -1;
    codeIdx = firstLower.indexOf('status_code');
    qsIdx = firstLower.indexOf('preserve_query_string');
    subIdx = firstLower.indexOf('include_subdomains');
    subpathIdx = firstLower.indexOf('subpath_matching');
    suffixIdx = firstLower.indexOf('preserve_path_suffix');
    startIdx = 1;
  }

  for (let i = startIdx; i < rows.length; i++) {
    const { line, cells } = rows[i];
    const source = srcIdx !== -1 ? (cells[srcIdx] ?? '').trim() : '';
    const destination = dstIdx !== -1 ? (cells[dstIdx] ?? '').trim() : '';
    if (!source || !destination) {
      errors.push({ line, message: 'Cloudflare CSV row missing source_url or target_url.' });
      continue;
    }
    const rawCode = codeIdx !== -1 ? Number((cells[codeIdx] ?? '301').trim()) : 301;
    const statusCode =
      Number.isInteger(rawCode) && [301, 302, 307, 308].includes(rawCode) ? rawCode : 301;
    const flags: string[] = [];
    if (qsIdx !== -1 && unescapeBool(cells[qsIdx])) flags.push('preserve_query_string');
    if (subIdx !== -1 && unescapeBool(cells[subIdx])) flags.push('include_subdomains');
    if (subpathIdx !== -1 && unescapeBool(cells[subpathIdx])) flags.push('subpath_matching');
    if (suffixIdx !== -1 && unescapeBool(cells[suffixIdx])) flags.push('preserve_path_suffix');

    ast.push({
      line,
      raw: cells.join(','),
      source,
      destination,
      statusCode,
      kind: 'redirect',
      flags,
      permanent: statusCode === 301 || statusCode === 308,
      sourceFormat: 'cloudflare-csv',
    });
  }

  return {
    format: 'cloudflare-csv',
    ast,
    rules: canonicalAstToRules(ast, 'netlify'),
    notes,
    errors,
  };
}

function serializeCloudflareCsv(ast: CanonicalRule[]): { output: string; notes: string[]; lossyCount: number } {
  const header =
    'source_url,target_url,status_code,preserve_query_string,include_subdomains,subpath_matching,preserve_path_suffix';
  const rows: string[] = [header];
  const notes: string[] = [];
  let lossyCount = 0;

  for (const r of ast) {
    if (r.isRegex) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Cloudflare Bulk Redirects CSV does not support regex patterns ("${r.source}").`,
      );
      continue;
    }
    if (r.kind === 'rewrite' || r.kind === 'status' || r.statusCode >= 400 || r.statusCode === 200) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Cloudflare Bulk Redirects CSV only supports 301/302/307/308 redirects (skipped HTTP ${r.statusCode} ${r.kind}).`,
      );
      continue;
    }
    if (r.conditions && r.conditions.length > 0) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Cloudflare Bulk Redirects CSV dropped query/header/cookie conditions.`,
      );
    }
    const statusCode = [301, 302, 307, 308].includes(r.statusCode) ? r.statusCode : 301;
    if (statusCode !== r.statusCode) {
      lossyCount++;
      notes.push(`Line ${r.line}: Mapped HTTP ${r.statusCode} to ${statusCode} for Cloudflare Bulk Redirects.`);
    }
    const hasFlag = (f: string) => Boolean(r.flags?.includes(f));
    const preserveQs = hasFlag('preserve_query_string') ? 'TRUE' : 'FALSE';
    const includeSub = hasFlag('include_subdomains') ? 'TRUE' : 'FALSE';
    const subpath = hasFlag('subpath_matching') || r.source.includes('*') ? 'TRUE' : 'FALSE';
    const preserveSuffix = hasFlag('preserve_path_suffix') || r.destination.includes(':splat') ? 'TRUE' : 'FALSE';

    rows.push(
      [
        escapeCsvCell(r.source),
        escapeCsvCell(r.destination),
        escapeCsvCell(statusCode),
        preserveQs,
        includeSub,
        subpath,
        preserveSuffix,
      ].join(','),
    );
  }

  return { output: rows.join('\r\n'), notes, lossyCount };
}

/* ============================================================================
 * 3. Shopify Redirects CSV Parser & Serializer
 * ============================================================================ */

function parseShopifyCsv(raw: string): ExtendedParseResult {
  const rows = parseCsvRows(raw).filter((r) => r.cells.some((c) => c.trim()));
  const ast: CanonicalRule[] = [];
  const notes: string[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  if (rows.length === 0) return { format: 'shopify-csv', ast, rules: [], notes, errors };

  let startIdx = 0;
  let fromIdx = 0;
  let toIdx = 1;
  const firstLower = rows[0].cells.map((c) => c.trim().toLowerCase());
  const foundFrom = firstLower.findIndex((h) => h === 'redirect from' || h === 'from' || h === 'source');
  const foundTo = firstLower.findIndex((h) => h === 'redirect to' || h === 'to' || h === 'target');
  if (foundFrom !== -1 && foundTo !== -1) {
    fromIdx = foundFrom;
    toIdx = foundTo;
    startIdx = 1;
  }

  for (let i = startIdx; i < rows.length; i++) {
    const { line, cells } = rows[i];
    const source = (cells[fromIdx] ?? '').trim();
    const destination = (cells[toIdx] ?? '').trim();
    if (!source || !destination) {
      errors.push({ line, message: 'Shopify CSV row missing Redirect from or Redirect to.' });
      continue;
    }
    ast.push({
      line,
      raw: cells.join(','),
      source,
      destination,
      statusCode: 301,
      kind: 'redirect',
      permanent: true,
      sourceFormat: 'shopify-csv',
    });
  }

  return {
    format: 'shopify-csv',
    ast,
    rules: canonicalAstToRules(ast, 'netlify'),
    notes,
    errors,
  };
}

function serializeShopifyCsv(ast: CanonicalRule[]): { output: string; notes: string[]; lossyCount: number } {
  const rows: string[] = ['Redirect from,Redirect to'];
  const notes: string[] = [];
  let lossyCount = 0;

  for (const r of ast) {
    if (r.isRegex) {
      lossyCount++;
      notes.push(`Line ${r.line}: Shopify CSV does not support regex patterns ("${r.source}").`);
      continue;
    }
    if (r.kind === 'rewrite' || r.kind === 'status' || r.statusCode >= 400) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: Shopify CSV only supports HTTP 301 redirects (skipped ${r.kind} HTTP ${r.statusCode}).`,
      );
      continue;
    }
    if (r.statusCode !== 301) {
      lossyCount++;
      notes.push(`Line ${r.line}: Shopify always serves HTTP 301; mapped HTTP ${r.statusCode} to 301.`);
    }
    if (r.conditions && r.conditions.length > 0) {
      lossyCount++;
      notes.push(`Line ${r.line}: Shopify CSV dropped query/header/cookie conditions.`);
    }
    rows.push([escapeCsvCell(r.source), escapeCsvCell(r.destination)].join(','));
  }

  return { output: rows.join('\r\n'), notes, lossyCount };
}

/* ============================================================================
 * 4. WordPress Redirection CSV Parser & Serializer
 * ============================================================================ */

function parseWordPressCsv(raw: string): ExtendedParseResult {
  const rows = parseCsvRows(raw).filter((r) => r.cells.some((c) => c.trim()));
  const ast: CanonicalRule[] = [];
  const notes: string[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  if (rows.length === 0) return { format: 'wordpress-csv', ast, rules: [], notes, errors };

  let startIdx = 0;
  let srcIdx = 0;
  let dstIdx = 1;
  let codeIdx = 2;
  let regexIdx = 4;

  const firstLower = rows[0].cells.map((c) => c.trim().toLowerCase());
  const foundSrc = firstLower.findIndex((h) => h === 'source' || h === 'url');
  const foundDst = firstLower.findIndex((h) => h === 'target' || h === 'action_data');
  if (foundSrc !== -1 && foundDst !== -1) {
    srcIdx = foundSrc;
    dstIdx = foundDst;
    codeIdx = firstLower.findIndex((h) => h === 'code' || h === 'action_code');
    regexIdx = firstLower.findIndex((h) => h === 'regex' || h === 'match_type');
    startIdx = 1;
  }

  for (let i = startIdx; i < rows.length; i++) {
    const { line, cells } = rows[i];
    const source = (cells[srcIdx] ?? '').trim();
    const destination = (cells[dstIdx] ?? '').trim();
    const parsedCode = codeIdx !== -1 ? Number((cells[codeIdx] ?? '301').trim()) : 301;
    const statusCode =
      Number.isInteger(parsedCode) && parsedCode >= 100 && parsedCode <= 599 ? parsedCode : 301;
    if (!source || (statusCode !== 410 && !destination)) {
      errors.push({ line, message: 'WordPress CSV row missing source or target.' });
      continue;
    }
    const rawRegex = regexIdx !== -1 ? (cells[regexIdx] ?? '').trim().toLowerCase() : '';
    const isRegex = rawRegex === '1' || rawRegex === 'true' || rawRegex === 'regex';

    ast.push({
      line,
      raw: cells.join(','),
      source,
      destination: statusCode === 410 ? '' : destination,
      statusCode,
      kind: statusCode >= 400 ? 'status' : statusCode === 200 ? 'rewrite' : 'redirect',
      ...(isRegex ? { isRegex: true } : {}),
      permanent: statusCode === 301 || statusCode === 308,
      sourceFormat: 'wordpress-csv',
    });
  }

  return {
    format: 'wordpress-csv',
    ast,
    rules: canonicalAstToRules(ast, 'netlify'),
    notes,
    errors,
  };
}

function serializeWordPressCsv(ast: CanonicalRule[]): { output: string; notes: string[]; lossyCount: number } {
  const rows: string[] = ['source,target,code,type,regex'];
  const notes: string[] = [];
  let lossyCount = 0;

  for (const r of ast) {
    if (r.kind === 'rewrite' || r.statusCode === 200) {
      lossyCount++;
      notes.push(
        `Line ${r.line}: WordPress Redirection CSV targets redirects; internal 200 rewrite converted with code 302.`,
      );
    }
    if (r.conditions && r.conditions.length > 0) {
      lossyCount++;
      notes.push(`Line ${r.line}: Rule conditions are not represented in WordPress Redirection CSV.`);
    }
    const code = r.kind === 'rewrite' || r.statusCode === 200 ? 302 : r.statusCode;
    const regex = r.isRegex ? '1' : '0';
    rows.push(
      [
        escapeCsvCell(r.source),
        escapeCsvCell(r.destination),
        escapeCsvCell(code),
        'url',
        regex,
      ].join(','),
    );
  }

  return { output: rows.join('\r\n'), notes, lossyCount };
}

/* ============================================================================
 * Unified Public API
 * ============================================================================ */

export function parseExtendedFormat(format: ExtendedFormat, raw: string): ExtendedParseResult {
  switch (format) {
    case 'htaccess':
      return parseHtaccess(raw);
    case 'cloudflare-csv':
      return parseCloudflareCsv(raw);
    case 'shopify-csv':
      return parseShopifyCsv(raw);
    case 'wordpress-csv':
      return parseWordPressCsv(raw);
  }
}

function serializeExtendedFormat(
  format: ExtendedFormat,
  ast: CanonicalRule[],
): { output: string; notes: string[]; lossyCount: number } {
  switch (format) {
    case 'htaccess':
      return serializeHtaccess(ast);
    case 'cloudflare-csv':
      return serializeCloudflareCsv(ast);
    case 'shopify-csv':
      return serializeShopifyCsv(ast);
    case 'wordpress-csv':
      return serializeWordPressCsv(ast);
  }
}

export function translateWithCanonicalAst(
  sourceFormat: AnyFormat,
  sourceRulesOrAst: RouteRule[] | CanonicalRule[],
  targetFormat: AnyFormat,
): CanonicalTranslationResult {
  const ast: CanonicalRule[] =
    sourceRulesOrAst.length > 0 && 'sourceFormat' in sourceRulesOrAst[0]
      ? (sourceRulesOrAst as CanonicalRule[])
      : rulesToCanonicalAst(sourceRulesOrAst as RouteRule[], sourceFormat);

  // Core -> Core delegates directly to the battle-tested translator
  if (isCorePlatform(sourceFormat) && isCorePlatform(targetFormat)) {
    const coreRules =
      sourceRulesOrAst.length > 0 && 'platform' in sourceRulesOrAst[0]
        ? (sourceRulesOrAst as RouteRule[])
        : canonicalAstToRules(ast, sourceFormat);
    const res = translateConfig(coreRules, sourceFormat, targetFormat);
    return {
      sourceFormat,
      targetFormat,
      output: res.output,
      notes: res.notes,
      lossyCount: res.lossyCount,
    };
  }

  // Any -> Extended format
  if (isExtendedFormat(targetFormat)) {
    const res = serializeExtendedFormat(targetFormat, ast);
    return {
      sourceFormat,
      targetFormat,
      output: res.output,
      notes: res.notes,
      lossyCount: res.lossyCount,
    };
  }

  // Extended -> Core platform (translate via canonical RouteRule[])
  const basePlatform: Platform = 'netlify';
  const intermediateRules = canonicalAstToRules(ast, basePlatform);
  const res = translateConfig(intermediateRules, basePlatform, targetFormat);
  return {
    sourceFormat,
    targetFormat,
    output: res.output,
    notes: res.notes,
    lossyCount: res.lossyCount,
  };
}
