import type { ParseError, ParseResult, RouteCondition, RouteRule } from '../types';

interface VercelRawRule {
  source?: string;
  src?: string;
  destination?: string;
  dest?: string;
  permanent?: boolean;
  statusCode?: number;
  status?: number;
  has?: Array<{ type: string; key?: string; value?: string }>;
  missing?: Array<{ type: string; key?: string; value?: string }>;
  headers?: Record<string, string>;
}

interface VercelConfig {
  redirects?: VercelRawRule[];
  rewrites?: VercelRawRule[];
  routes?: VercelRawRule[];
}

function getLineNumber(input: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < input.length; i++) {
    if (input[i] === '\n') line++;
  }
  return line;
}

/**
 * Finds the start/end line numbers of object literals inside a top-level JSON array property.
 */
function findArrayObjectLines(
  raw: string,
  sectionKey: string,
): Array<{ line: number; endLine: number }> {
  const results: Array<{ line: number; endLine: number }> = [];
  const keyRegex = new RegExp(`"${sectionKey}"\\s*:\\s*\\[`);
  const match = keyRegex.exec(raw);
  if (!match) return results;

  let i = match.index + match[0].length;
  let inString = false;
  let escaped = false;
  let arrayDepth = 1;
  let objDepth = 0;
  let objStart = -1;

  while (i < raw.length && arrayDepth > 0) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      arrayDepth++;
    } else if (ch === ']') {
      arrayDepth--;
    } else if (ch === '{') {
      if (arrayDepth === 1 && objDepth === 0) {
        objStart = i;
      }
      objDepth++;
    } else if (ch === '}') {
      objDepth--;
      if (arrayDepth === 1 && objDepth === 0 && objStart !== -1) {
        results.push({
          line: getLineNumber(raw, objStart),
          endLine: getLineNumber(raw, i),
        });
        objStart = -1;
      }
    }
    i++;
  }

  return results;
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function mapConditions(raw?: Array<{ type: string; key?: string; value?: string }>): RouteCondition[] | undefined {
  if (!raw || !Array.isArray(raw) || raw.length === 0) return undefined;
  return raw
    .filter((c) => c && typeof c.type === 'string')
    .map((c) => ({
      type: (['host', 'header', 'cookie', 'query'].includes(c.type) ? c.type : 'header') as RouteCondition['type'],
      key: typeof c.key === 'string' ? c.key : undefined,
      value: typeof c.value === 'string' ? c.value : undefined,
    }));
}

export function parseVercel(input: string): ParseResult {
  const rules: RouteRule[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseError[] = [];

  const trimmed = input.trim();
  if (!trimmed) {
    return { platform: 'vercel', rules, errors, warnings };
  }

  let parsed: VercelConfig;
  try {
    parsed = JSON.parse(trimmed) as VercelConfig;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON';
    const posMatch = message.match(/position\s+(\d+)/i);
    const lineMatch = message.match(/line\s+(\d+)/i);
    let line = 1;
    if (lineMatch) {
      line = Number(lineMatch[1]);
    } else if (posMatch) {
      line = getLineNumber(trimmed, Number(posMatch[1]));
    }
    errors.push({ line, message: `JSON syntax error: ${message}` });
    return { platform: 'vercel', rules, errors, warnings };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    errors.push({ line: 1, message: 'vercel.json root must be a JSON object.' });
    return { platform: 'vercel', rules, errors, warnings };
  }

  const lines = input.split(/\r?\n/);

  // 1. Redirects (executed before rewrites in Vercel)
  if (hasOwn(parsed, 'redirects') && Array.isArray(parsed.redirects)) {
    const locations = findArrayObjectLines(input, 'redirects');
    parsed.redirects.forEach((item, idx) => {
      const loc = locations[idx] ?? { line: 1, endLine: 1 };
      if (!item?.source || typeof item.source !== 'string') {
        errors.push({ line: loc.line, message: 'Redirect rule is missing a valid "source" string.' });
        return;
      }
      if (!item?.destination || typeof item.destination !== 'string') {
        errors.push({ line: loc.line, message: 'Redirect rule is missing a valid "destination" string.' });
        return;
      }
      const statusCode =
        typeof item.statusCode === 'number'
          ? item.statusCode
          : item.permanent === true
            ? 308
            : 307;

      const isRegex = /\\|\(\?|\+|\$|\[.*\]|\(\.\*\)/.test(item.source);
      rules.push({
        id: `vercel-redirect-${idx}-${loc.line}`,
        line: loc.line,
        endLine: loc.endLine,
        raw: lines.slice(loc.line - 1, loc.endLine).join('\n'),
        platform: 'vercel',
        source: item.source,
        destination: item.destination,
        statusCode,
        kind: statusCode >= 400 ? 'status' : 'redirect',
        permanent: item.permanent ?? (statusCode === 301 || statusCode === 308),
        conditions: mapConditions(item.has),
        isRegex,
        flags: item.has?.length ? ['has'] : undefined,
      });
    });
  }

  // 2. Rewrites
  if (hasOwn(parsed, 'rewrites') && Array.isArray(parsed.rewrites)) {
    const locations = findArrayObjectLines(input, 'rewrites');
    parsed.rewrites.forEach((item, idx) => {
      const loc = locations[idx] ?? { line: 1, endLine: 1 };
      if (!item?.source || typeof item.source !== 'string') {
        errors.push({ line: loc.line, message: 'Rewrite rule is missing a valid "source" string.' });
        return;
      }
      if (!item?.destination || typeof item.destination !== 'string') {
        errors.push({ line: loc.line, message: 'Rewrite rule is missing a valid "destination" string.' });
        return;
      }
      const isRegex = /\\|\(\?|\+|\$|\[.*\]|\(\.\*\)/.test(item.source);
      rules.push({
        id: `vercel-rewrite-${idx}-${loc.line}`,
        line: loc.line,
        endLine: loc.endLine,
        raw: lines.slice(loc.line - 1, loc.endLine).join('\n'),
        platform: 'vercel',
        source: item.source,
        destination: item.destination,
        statusCode: 200,
        kind: 'rewrite',
        conditions: mapConditions(item.has),
        isRegex,
        stopProcessing: true,
      });
    });
  }

  // 3. Legacy routes array
  if (hasOwn(parsed, 'routes') && Array.isArray(parsed.routes)) {
    if (hasOwn(parsed, 'redirects') || hasOwn(parsed, 'rewrites')) {
      warnings.push({
        line: 1,
        message: 'Vercel does not allow combining "routes" with "redirects"/"rewrites" in production.',
      });
    }
    const locations = findArrayObjectLines(input, 'routes');
    parsed.routes.forEach((item, idx) => {
      const loc = locations[idx] ?? { line: 1, endLine: 1 };
      const src = item?.src ?? item?.source;
      const dest = item?.dest ?? item?.destination ?? item?.headers?.Location ?? item?.headers?.location;
      if (typeof src !== 'string' || !src || typeof dest !== 'string' || !dest) return;
      const rawStatus = item.status ?? item.statusCode ?? (item.headers?.Location ? 302 : 200);
      const statusCode = typeof rawStatus === 'number' ? rawStatus : 200;
      rules.push({
        id: `vercel-route-${idx}-${loc.line}`,
        line: loc.line,
        endLine: loc.endLine,
        raw: lines.slice(loc.line - 1, loc.endLine).join('\n'),
        platform: 'vercel',
        source: src,
        destination: dest,
        statusCode,
        kind: statusCode === 200 ? 'rewrite' : statusCode >= 400 ? 'status' : 'redirect',
        isRegex: true,
        permanent: statusCode === 301 || statusCode === 308,
        stopProcessing: statusCode === 200 || statusCode >= 400,
      });
    });
  }

  return { platform: 'vercel', rules, errors, warnings };
}
