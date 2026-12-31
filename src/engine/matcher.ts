import type {
  MatchedRuleSummary,
  NearMatchEntry,
  NormalizedPattern,
  RouteRule,
  TraceHop,
  TraceResult,
  TraceResultType,
} from './types';

/** Maximum allowed source pattern length to guard compilation and analysis cost. */
export const MAX_PATTERN_LENGTH = 512;
/** Maximum allowed pathname length tested against user-supplied regexes. */
export const MAX_MATCH_PATH_LENGTH = 2048;
/** Maximum nesting depth for regex groups. */
const MAX_REGEX_DEPTH = 6;
/** Maximum explicit repetition bound `{n,m}`. */
const MAX_QUANTIFIER_BOUND = 100;
/** Maximum number of near-match entries emitted per trace. */
const MAX_NEAR_MATCHES = 12;

const RESERVED_PARAM_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readQuantifier(
  pattern: string,
  index: number,
): { repeating: boolean; unbounded: boolean; end: number; excessive: boolean } | null {
  const ch = pattern[index];
  if (!ch) return null;
  let end = index;
  let repeating = false;
  let unbounded = false;
  let excessive = false;

  if (ch === '+') {
    repeating = true;
    unbounded = true;
    end = index + 1;
  } else if (ch === '*') {
    repeating = true;
    unbounded = true;
    end = index + 1;
  } else if (ch === '?') {
    repeating = false;
    unbounded = false;
    end = index + 1;
  } else if (ch === '{') {
    const close = pattern.indexOf('}', index + 1);
    if (close === -1) return null;
    const body = pattern.slice(index + 1, close);
    const m = /^(\d+)(?:,(\d*))?$/.exec(body);
    if (!m) return null;
    const min = Number(m[1]);
    const hasComma = m[2] !== undefined;
    const max = hasComma ? (m[2] === '' ? Infinity : Number(m[2])) : min;
    if (min > MAX_QUANTIFIER_BOUND || (Number.isFinite(max) && max > MAX_QUANTIFIER_BOUND)) {
      excessive = true;
    }
    repeating = max > 1;
    unbounded = max === Infinity;
    end = close + 1;
  } else {
    return null;
  }

  // Optional lazy (?) or possessive (+) modifier
  if (pattern[end] === '?' || pattern[end] === '+') {
    end++;
  }
  return { repeating, unbounded, end, excessive };
}

function branchStartsWild(branch: string): boolean {
  const trimmed = branch;
  if (!trimmed) return true;
  if (trimmed.startsWith('.') || trimmed.startsWith('(') || trimmed.startsWith('[')) return true;
  if (trimmed.startsWith('\\')) {
    const esc = trimmed[1];
    if (!esc) return true;
    return /[dDsSwWbB]/.test(esc);
  }
  return false;
}

function isBranchNullable(branch: string): boolean {
  if (!branch) return true;
  // Detect single optional token like `a?` or `a*`
  let i = 0;
  while (i < branch.length) {
    let next = i + 1;
    if (branch[i] === '\\' && branch[i + 1] !== undefined) {
      next = i + 2;
    } else if (branch[i] === '[') {
      const endClass = branch.indexOf(']', i + 1);
      if (endClass === -1) return false;
      next = endClass + 1;
    } else if (branch[i] === '(') {
      return false;
    }
    const q = readQuantifier(branch, next);
    if (!q) return false;
    if (branch[next] === '?' || branch[next] === '*' || branch.slice(next).startsWith('{0')) {
      i = q.end;
      continue;
    }
    return false;
  }
  return true;
}

function hasAmbiguousAlternation(branches: string[]): boolean {
  if (branches.length < 2) return false;
  const literalStarts: string[] = [];
  for (const b of branches) {
    if (isBranchNullable(b)) return true;
    if (branchStartsWild(b)) return true;
    const rawStart = b[0] === '\\' && b[1] ? b[1] : b[0];
    const ch = rawStart.toLowerCase();
    // Reject if any branch shares a starting char with another (including case-folded, e.g. a|A, a|aa, ab|a)
    if (literalStarts.includes(ch)) return true;
    literalStarts.push(ch);
  }
  return false;
}

/**
 * Static O(n) ReDoS safety check for user-supplied regex patterns.
 * Rejects excessively long patterns, deep nesting, nested quantifiers (`(a+)+`, `([a-z]+)*`),
 * ambiguous repeated alternations (`(a|aa)+`, `(a|A)+` for `~*`), excessive `{n,m}` bounds,
 * repeated backreferences, and 3+ consecutive unbounded quantifiers (`.*.*.*`, `(.*)(.*)(.*)`).
 */
export function isUnsafeRegex(pattern: string): boolean {
  if (pattern.length > MAX_PATTERN_LENGTH) return true;

  interface Frame {
    isLookaround: boolean;
    hasInnerQuantifier: boolean;
    hasAlternation: boolean;
    hasBackref: boolean;
    branchStart: number;
    branches: string[];
    consecutiveUnbounded: number;
    isPureUnbounded: boolean;
  }

  const stack: Frame[] = [
    {
      isLookaround: false,
      hasInnerQuantifier: false,
      hasAlternation: false,
      hasBackref: false,
      branchStart: 0,
      branches: [],
      consecutiveUnbounded: 0,
      isPureUnbounded: true,
    },
  ];

  let inCharClass = false;
  let i = 0;

  while (i < pattern.length) {
    const ch = pattern[i];
    const top = stack[stack.length - 1];

    if (ch === '\\') {
      const next = pattern[i + 1];
      if (!inCharClass && next && /[1-9]/.test(next)) {
        top.hasBackref = true;
      }
      i += 2;
      const q = !inCharClass ? readQuantifier(pattern, i) : null;
      if (q) {
        if (q.excessive) return true;
        if (q.repeating) top.hasInnerQuantifier = true;
        if (q.unbounded) {
          top.consecutiveUnbounded++;
          if (top.consecutiveUnbounded >= 3) return true;
        } else {
          top.consecutiveUnbounded = 0;
          top.isPureUnbounded = false;
        }
        i = q.end;
      } else if (!inCharClass) {
        top.consecutiveUnbounded = 0;
        top.isPureUnbounded = false;
      }
      continue;
    }

    if (inCharClass) {
      if (ch === ']') {
        inCharClass = false;
        const q = readQuantifier(pattern, i + 1);
        if (q) {
          if (q.excessive) return true;
          if (q.repeating) top.hasInnerQuantifier = true;
          if (q.unbounded) {
            top.consecutiveUnbounded++;
            if (top.consecutiveUnbounded >= 3) return true;
          } else {
            top.consecutiveUnbounded = 0;
            top.isPureUnbounded = false;
          }
          i = q.end;
          continue;
        }
        top.consecutiveUnbounded = 0;
        top.isPureUnbounded = false;
      }
      i++;
      continue;
    }

    if (ch === '[') {
      inCharClass = true;
      i++;
      continue;
    }

    if (ch === '(') {
      if (stack.length >= MAX_REGEX_DEPTH + 1) return true;
      let isLookaround = false;
      let startIdx = i + 1;
      if (pattern[i + 1] === '?') {
        const p2 = pattern[i + 2];
        const p3 = pattern[i + 3];
        if (p2 === '=' || p2 === '!') {
          isLookaround = true;
          startIdx = i + 3;
        } else if (p2 === '<' && (p3 === '=' || p3 === '!')) {
          isLookaround = true;
          startIdx = i + 4;
        } else if (p2 === ':') {
          startIdx = i + 3;
        } else if (p2 === '<') {
          const endName = pattern.indexOf('>', i + 3);
          if (endName !== -1) startIdx = endName + 1;
        }
      }
      stack.push({
        isLookaround,
        hasInnerQuantifier: false,
        hasAlternation: false,
        hasBackref: false,
        branchStart: startIdx,
        branches: [],
        consecutiveUnbounded: 0,
        isPureUnbounded: true,
      });
      i = startIdx;
      continue;
    }

    if (ch === '|') {
      if (stack.length > 1) {
        top.hasAlternation = true;
        top.branches.push(pattern.slice(top.branchStart, i));
        top.branchStart = i + 1;
      }
      top.consecutiveUnbounded = 0;
      top.isPureUnbounded = false;
      i++;
      continue;
    }

    if (ch === ')') {
      if (stack.length === 1) {
        // Unbalanced `)` — let RegExp constructor reject it
        i++;
        continue;
      }
      const frame = stack.pop()!;
      const parent = stack[stack.length - 1];
      if (frame.hasAlternation) {
        frame.branches.push(pattern.slice(frame.branchStart, i));
      }
      const q = readQuantifier(pattern, i + 1);
      if (q) {
        if (q.excessive) return true;
        if (q.repeating && !frame.isLookaround) {
          if (frame.hasInnerQuantifier || frame.hasBackref) return true;
          if (frame.hasAlternation && hasAmbiguousAlternation(frame.branches)) return true;
        }
        if (q.repeating || frame.hasInnerQuantifier) {
          parent.hasInnerQuantifier = true;
        }
        if (frame.hasBackref) {
          parent.hasBackref = true;
        }
        if (!frame.isLookaround) {
          if (q.unbounded) {
            parent.consecutiveUnbounded++;
            if (parent.consecutiveUnbounded >= 3) return true;
          } else {
            parent.consecutiveUnbounded = 0;
            parent.isPureUnbounded = false;
          }
        }
        i = q.end;
      } else {
        if (frame.hasInnerQuantifier) parent.hasInnerQuantifier = true;
        if (frame.hasBackref) parent.hasBackref = true;
        if (!frame.isLookaround) {
          if (frame.isPureUnbounded && frame.consecutiveUnbounded > 0) {
            parent.consecutiveUnbounded += frame.consecutiveUnbounded;
            if (parent.consecutiveUnbounded >= 3) return true;
          } else {
            parent.consecutiveUnbounded = frame.consecutiveUnbounded;
            parent.isPureUnbounded = false;
          }
        }
        i++;
      }
      continue;
    }

    const q = readQuantifier(pattern, i + 1);
    if (q) {
      if (q.excessive) return true;
      if (q.repeating) top.hasInnerQuantifier = true;
      if (q.unbounded) {
        top.consecutiveUnbounded++;
        if (top.consecutiveUnbounded >= 3) return true;
      } else {
        top.consecutiveUnbounded = 0;
        top.isPureUnbounded = false;
      }
      i = q.end;
      continue;
    }

    // Anchors don't break consecutive unbounded counts; literals do.
    if (ch !== '^' && ch !== '$') {
      top.consecutiveUnbounded = 0;
      top.isPureUnbounded = false;
    }
    i++;
  }

  return false;
}

/**
 * Compiles a RouteRule's source pattern into a RegExp plus parameter metadata.
 * Supports Netlify (_redirects), Vercel (vercel.json), Next.js (next.config), and Nginx regexes.
 */
export function compilePattern(rule: RouteRule): NormalizedPattern | null {
  const src = rule.source.trim();
  if (!src || src.length > MAX_PATTERN_LENGTH) return null;

  // Regex rules (Nginx rewrite / ~ location / Vercel legacy routes)
  if (rule.isRegex) {
    if (isUnsafeRegex(src)) return null;
    try {
      const caseInsensitive = rule.flags?.includes('location:~*') ?? false;
      const regex = new RegExp(src, caseInsensitive ? 'i' : '');
      const paramNames: string[] = [];
      // Count capture groups naively (excluding non-capturing (?:...) and escaped \()
      const groupRe = /(?<!\\)\((?!\?)/g;
      let idx = 1;
      while (groupRe.exec(src) !== null) {
        paramNames.push(`$${idx++}`);
      }
      const isCatchAll =
        /^\^?\/?\.\*\$?$/.test(src) ||
        /^\^?\/?\(\.\*\)\$?$/.test(src) ||
        /^\^?\/?\(\?:\.\*\)\$?$/.test(src) ||
        /^\^?\(\?:\/\(\.\*\)\)\?\$?$/.test(src);
      const isExact = src.startsWith('^') && src.endsWith('$') && paramNames.length === 0 && !src.includes('.*');
      const literalLen = src.replace(/\\\W|\([^)]*\)|\[[^\]]*\]|[.*+?^${}|]/g, '').length;
      const specificity = isCatchAll ? 1 : (isExact ? 1000 : 100) + literalLen * 10;
      return { regex, paramNames, specificity, isCatchAll, isExact };
    } catch {
      return null;
    }
  }

  // Path-pattern rules (Netlify, Vercel, Next.js)
  // Normalize leading slash for relative paths
  let patternPath = src;
  let hostPrefix = '';
  if (/^https?:\/\//i.test(src)) {
    try {
      const u = new URL(src.replace(/\*/g, '__SPLAT__'));
      hostPrefix = u.host;
      patternPath = u.pathname.replace(/__SPLAT__/g, '*');
    } catch {
      // Fall through to literal handling
    }
  }

  const paramNames: string[] = [];
  let regexStr = '^';
  let specificity = 0;
  let isCatchAll = false;
  let hasWildcard = false;

  if (hostPrefix) {
    // We handle host check separately or match full URL; for now match path
    specificity += 50;
  }

  let i = 0;
  while (i < patternPath.length) {
    const ch = patternPath[i];

    // Named param: :slug, :slug*, :slug+, :slug(\d+)
    if (ch === ':') {
      const rest = patternPath.slice(i + 1);
      const nameMatch = rest.match(/^([A-Za-z_][A-Za-z0-9_]*)/);
      if (nameMatch) {
        const name = nameMatch[1];
        let consumed = 1 + name.length;
        const afterName = patternPath.slice(i + consumed);

        // Optional inline regex constraint like :id(\d+)
        if (afterName.startsWith('(')) {
          let depth = 0;
          let closeIdx = -1;
          for (let j = 0; j < afterName.length; j++) {
            if (afterName[j] === '(' && afterName[j - 1] !== '\\') depth++;
            else if (afterName[j] === ')' && afterName[j - 1] !== '\\') {
              depth--;
              if (depth === 0) {
                closeIdx = j;
                break;
              }
            }
          }
          if (closeIdx !== -1) {
            const constraint = afterName.slice(1, closeIdx);
            if (isUnsafeRegex(constraint)) return null;
            paramNames.push(name);
            regexStr += `(${constraint})`;
            consumed += closeIdx + 1;
            specificity += 8;
            hasWildcard = true;
            i += consumed;
            continue;
          }
        }

        // Catch-all :path* or :path+
        if (afterName.startsWith('*')) {
          paramNames.push(name);
          // Match zero or more segments cleanly
          if (regexStr.endsWith('\\/')) {
            regexStr = regexStr.slice(0, -2) + '(?:/(.*))?';
          } else if (regexStr.endsWith('/')) {
            regexStr = regexStr.slice(0, -1) + '(?:/(.*))?';
          } else {
            regexStr += '(.*)';
          }
          consumed += 1;
          hasWildcard = true;
          if (patternPath === `/:${name}*`) isCatchAll = true;
          specificity += 1;
          i += consumed;
          continue;
        }

        if (afterName.startsWith('+')) {
          paramNames.push(name);
          regexStr += '(.+)';
          consumed += 1;
          hasWildcard = true;
          specificity += 2;
          i += consumed;
          continue;
        }

        // Standard single-segment param :slug
        paramNames.push(name);
        regexStr += '([^/]+)';
        specificity += 5;
        hasWildcard = true;
        i += consumed;
        continue;
      }
    }

    // Wildcard splat *
    if (ch === '*') {
      paramNames.push('splat');
      regexStr += '(.*)';
      hasWildcard = true;
      if (patternPath === '/*' || patternPath === '*') {
        isCatchAll = true;
      }
      specificity += 1;
      i++;
      continue;
    }

    // Escaped literal or ordinary character
    if (ch === '/') {
      regexStr += '/';
      specificity += 2;
    } else {
      regexStr += escapeRegex(ch);
      specificity += 10;
    }
    i++;
  }

  // Allow optional trailing slash difference on exact literal rules if path !== '/'
  if (!hasWildcard && patternPath.length > 1 && !patternPath.endsWith('/')) {
    regexStr += '/?$';
  } else {
    regexStr += '$';
  }

  const isExact = !hasWildcard;
  if (isExact) specificity += 500;
  if (isCatchAll) specificity = 1;

  if (isUnsafeRegex(regexStr)) return null;

  try {
    return {
      regex: new RegExp(regexStr),
      paramNames,
      specificity,
      isCatchAll,
      isExact,
    };
  } catch {
    return null;
  }
}

export interface ParsedUrlParts {
  origin: string;
  host: string;
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  isAbsolute: boolean;
  normalizedScheme?: boolean;
  ignoredHash?: string;
  unsafeScheme?: string;
}

const STATIC_EXT_RE = /\.(?:html?|php|aspx?|jsp|css|mjs|js|ts|json|xml|txt|pdf|png|jpe?g|gif|webp|svg|ico|woff2?)$/i;
const SCHEMELESS_HOST_RE = /^(?:localhost(?::\d+)?|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?)(?:[/?]|$)/i;
const HOST_PORT_PREFIX_RE = /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}):\d+(?:[/?]|$)/i;
const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file):/i;

function isSchemelessHostUrl(input: string): boolean {
  if (input.startsWith('/') || input.startsWith('?')) {
    return false;
  }
  // Reject explicit URI schemes (http:, javascript:, data:, mailto:, etc.),
  // while still normalizing scheme-less host:port URLs like localhost:3000/foo.
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !HOST_PORT_PREFIX_RE.test(input)) {
    return false;
  }
  const firstSeg = input.split(/[/?]/, 1)[0] ?? '';
  if (!firstSeg.includes(':') && STATIC_EXT_RE.test(firstSeg)) {
    return false;
  }
  return SCHEMELESS_HOST_RE.test(input);
}

export function parseInputUrl(raw: string, defaultOrigin = 'https://app.example.com'): ParsedUrlParts {
  const trimmed = raw.trim() || '/';
  const unsafeMatch = trimmed.match(UNSAFE_SCHEME_RE);
  if (unsafeMatch) {
    return {
      origin: defaultOrigin,
      host: new URL(defaultOrigin).host,
      pathname: '/',
      search: '',
      queryParams: new URLSearchParams(),
      isAbsolute: false,
      unsafeScheme: `${unsafeMatch[1].toLowerCase()}:`,
    };
  }
  const hashIdx = trimmed.indexOf('#');
  const ignoredHash = hashIdx !== -1 ? trimmed.slice(hashIdx) : undefined;
  const withoutHash = hashIdx !== -1 ? trimmed.slice(0, hashIdx) || '/' : trimmed;

  const hasExplicitScheme = /^https?:\/\//i.test(withoutHash);
  const normalizedScheme = !hasExplicitScheme && isSchemelessHostUrl(withoutHash);
  const isAbsolute = hasExplicitScheme || normalizedScheme;
  const candidate = normalizedScheme ? `https://${withoutHash}` : withoutHash;

  try {
    const u = isAbsolute
      ? new URL(candidate)
      : new URL(candidate.startsWith('/') ? candidate : `/${candidate}`, defaultOrigin);
    return {
      origin: u.origin,
      host: u.host,
      pathname: u.pathname || '/',
      search: u.search,
      queryParams: u.searchParams,
      isAbsolute,
      ...(normalizedScheme ? { normalizedScheme: true } : {}),
      ...(ignoredHash ? { ignoredHash } : {}),
    };
  } catch {
    const [pathPart, ...queryParts] = withoutHash.split('?');
    const search = queryParts.length > 0 ? `?${queryParts.join('?')}` : '';
    return {
      origin: defaultOrigin,
      host: new URL(defaultOrigin).host,
      pathname: pathPart.startsWith('/') ? pathPart : `/${pathPart}`,
      search,
      queryParams: new URLSearchParams(search),
      isAbsolute: false,
      ...(ignoredHash ? { ignoredHash } : {}),
    };
  }
}

/**
 * Formats a RouteRule as a clean single-line summary for UI display.
 * Avoids raw newlines or bare `{` from multi-line JSON/object/Nginx snippets.
 */
export function formatRuleSummary(rule: RouteRule): string {
  const cleanPart = (value: string | undefined): string =>
    (value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

  const rawSource = cleanPart(rule.source);
  const source = !rawSource || rawSource === '{' ? '(block)' : rawSource;
  const rawDest = cleanPart(rule.destination);
  const dest = !rawDest || rawDest === '{' ? '(status)' : rawDest;
  return `${source} → ${dest} (${rule.statusCode})`;
}

interface ConditionCheckResult {
  ok: boolean;
  hostFailed: boolean;
  queryFailure?: {
    key: string;
    expected?: string;
    actual?: string;
    missing: boolean;
  };
  capturedParams: Record<string, string>;
}

function evaluateConditions(rule: RouteRule, url: ParsedUrlParts): ConditionCheckResult {
  const capturedParams: Record<string, string> = {};
  if (!rule.conditions || rule.conditions.length === 0) {
    return { ok: true, hostFailed: false, capturedParams };
  }

  let hostFailed = false;
  let queryFailure: ConditionCheckResult['queryFailure'];

  for (const cond of rule.conditions) {
    if (cond.type === 'query' && cond.key) {
      if (!url.queryParams.has(cond.key)) {
        if (!queryFailure) {
          queryFailure = {
            key: cond.key,
            expected: cond.value && !cond.value.startsWith(':') ? cond.value : undefined,
            missing: true,
          };
        }
        continue;
      }
      const actual = url.queryParams.get(cond.key) ?? '';
      if (cond.value && cond.value.startsWith(':')) {
        const paramKey = cond.value.slice(1);
        if (paramKey && !RESERVED_PARAM_KEYS.has(paramKey)) {
          capturedParams[paramKey] = actual;
        }
      } else if (cond.value && cond.value !== actual) {
        if (!queryFailure) {
          queryFailure = {
            key: cond.key,
            expected: cond.value,
            actual,
            missing: false,
          };
        }
      }
    } else if (cond.type === 'host' && cond.value) {
      if (url.host.toLowerCase() !== cond.value.toLowerCase()) {
        hostFailed = true;
      }
    }
    // Header/cookie/geo conditions are not deterministically known from a URL alone;
    // treat them as potentially matching only during static analysis, not blocking URL traces unless explicit.
  }

  return {
    ok: !hostFailed && !queryFailure,
    hostFailed,
    queryFailure,
    capturedParams,
  };
}

function matchRuleWithCompiled(
  rule: RouteRule,
  compiled: NormalizedPattern | null,
  url: ParsedUrlParts,
): { matched: boolean; params: Record<string, string> } {
  if (!compiled || url.pathname.length > MAX_MATCH_PATH_LENGTH) {
    return { matched: false, params: {} };
  }

  const match = compiled.regex.exec(url.pathname);
  if (!match) return { matched: false, params: {} };

  const params: Record<string, string> = {};
  compiled.paramNames.forEach((name, idx) => {
    const value = match[idx + 1] ?? '';
    if (!RESERVED_PARAM_KEYS.has(name)) {
      params[name] = value;
    }
    // Also expose numeric capture for convenience when nginx-style $1 is mixed
    if (!name.startsWith('$')) {
      params[`$${idx + 1}`] = value;
    }
  });

  const condResult = evaluateConditions(rule, url);
  if (!condResult.ok) {
    return { matched: false, params: {} };
  }
  Object.assign(params, condResult.capturedParams);

  return { matched: true, params };
}

export function matchRule(
  rule: RouteRule,
  url: ParsedUrlParts,
): { matched: boolean; params: Record<string, string> } {
  if (url.pathname.length > MAX_MATCH_PATH_LENGTH) return { matched: false, params: {} };
  return matchRuleWithCompiled(rule, compilePattern(rule), url);
}

function cleanParamsForDisplay(params: Record<string, string>, isRegex?: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!isRegex && k.startsWith('$')) continue;
    if (RESERVED_PARAM_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function applyDestination(
  destination: string,
  params: Record<string, string>,
  originalSearch: string,
): { url: string; queryPreserved: boolean } {
  let result = destination;

  // Handle Nginx special vars cleanly
  result = result
    .replace(/\$request_uri/g, '')
    .replace(/\$scheme/g, 'https')
    .replace(/\$host/g, 'app.example.com')
    .replace(/\$1|\$2|\$3|\$4|\$5|\$6|\$7|\$8|\$9/g, (token) =>
      Object.prototype.hasOwnProperty.call(params, token) ? params[token] : '',
    );

  // Replace :splat, :name*, :name+, :name
  result = result.replace(/:([A-Za-z_][A-Za-z0-9_]*)([*+])?/g, (full, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) return params[name];
    return full;
  });

  // Normalize duplicate slashes inside path (keep protocol :// and leading // intact)
  if (/^https?:\/\//i.test(result)) {
    const schemeEnd = result.indexOf('://') + 3;
    result = result.slice(0, schemeEnd) + result.slice(schemeEnd).replace(/\/{2,}/g, '/');
  } else if (result.startsWith('//')) {
    result = '//' + result.slice(2).replace(/\/{2,}/g, '/');
  } else {
    result = result.replace(/\/{2,}/g, '/');
    if (!result.startsWith('/') && !result.startsWith('http')) {
      result = `/${result}`;
    }
  }

  // Strip trailing slash only when it came from empty splat on non-root path
  if (result.length > 1 && result.endsWith('/') && !destination.endsWith('/') && destination.includes(':')) {
    result = result.slice(0, -1);
  }

  let queryPreserved = false;
  if (originalSearch && !result.includes('?')) {
    result += originalSearch;
    queryPreserved = true;
  } else if (originalSearch && result.includes('?')) {
    queryPreserved = false;
  }

  return { url: result, queryPreserved };
}

export interface TraceOptions {
  maxHops?: number;
  baseOrigin?: string;
}

/**
 * Resolves Nginx `proxy_pass` URI joining semantics for prefix locations:
 * - `proxy_pass https://api.example.com;` (no path/trailing slash) preserves full request URI (`/api/health` -> `/api/health`)
 * - `proxy_pass https://api.example.com/;` (trailing slash) strips the location prefix (`/api/health` -> `/health`)
 * - `proxy_pass https://api.example.com/v2/;` (subpath) replaces the location prefix (`/api/health` -> `/v2/health`)
 */
function resolveNginxProxyPass(
  rule: RouteRule,
  current: ParsedUrlParts,
): { url: string; queryPreserved: boolean } | null {
  if (rule.platform !== 'nginx' || !rule.flags?.includes('proxy_pass') || rule.isRegex) {
    return null;
  }
  const dest = rule.destination.trim();
  if (!/^https?:\/\//i.test(dest)) return null;

  const schemeEnd = dest.indexOf('://') + 3;
  const slashAfterHost = dest.indexOf('/', schemeEnd);
  const hasUriPart = slashAfterHost !== -1;

  // Strip wildcard suffix from normalized prefix location pattern (e.g. `/api/*` -> `/api/`)
  const prefix = rule.source.endsWith('*') ? rule.source.slice(0, -1) : rule.source;
  let targetUrl: string;

  if (!hasUriPart) {
    // No trailing slash / path on proxy_pass: forward full original request URI
    targetUrl = `${dest}${current.pathname}`;
  } else {
    // URI component present: replace matched location prefix with proxy_pass URI verbatim
    // (matches Nginx docs: e.g. location /api/ + proxy_pass .../v2 -> /v2health,
    //  location /api + proxy_pass .../v2 -> /v2/health or /v2-docs or /v2).
    const remainder = current.pathname.startsWith(prefix)
      ? current.pathname.slice(prefix.length)
      : current.pathname;
    const rawJoined = `${dest}${remainder}`;
    const afterHost = rawJoined.indexOf('/', schemeEnd);
    targetUrl =
      afterHost === -1
        ? rawJoined
        : rawJoined.slice(0, afterHost) + rawJoined.slice(afterHost).replace(/\/{2,}/g, '/');
  }

  const queryPreserved = Boolean(current.search) && !targetUrl.includes('?');
  if (queryPreserved) {
    targetUrl += current.search;
  }
  return { url: targetUrl, queryPreserved };
}

function isExternalOriginUrl(dest: string, baseOrigin: string): boolean {
  const trimmed = dest.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//')) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    return new URL(trimmed).origin.toLowerCase() !== baseOrigin.toLowerCase();
  } catch {
    return !trimmed.toLowerCase().startsWith(baseOrigin.toLowerCase());
  }
}

function classifyResultType(
  outcome: TraceResult['outcome'],
  isCatchAllMatch: boolean,
  matchedHops: TraceHop[],
  baseOrigin: string,
): TraceResultType {
  if (outcome === 'loop' || outcome === 'max-hops') return 'loop';
  if (outcome === 'passthrough') return 'passthrough';
  if (isCatchAllMatch) return 'catch-all';

  const terminalHop = matchedHops.length > 0 ? matchedHops[matchedHops.length - 1] : null;
  const terminalRule = terminalHop?.matchedRule ?? null;
  if (terminalRule && terminalRule.kind === 'rewrite') {
    const isProxy =
      Boolean(terminalRule.flags?.includes('proxy') || terminalRule.flags?.includes('proxy_pass')) ||
      isExternalOriginUrl(terminalRule.destination, baseOrigin) ||
      terminalHop?.note === 'Proxied transparently to external origin.';
    return isProxy ? 'proxy' : 'rewrite';
  }

  return 'redirect';
}

function formatQueryFailureDetail(failure: NonNullable<ConditionCheckResult['queryFailure']>): string {
  if (failure.missing) {
    return failure.expected
      ? `Missing required query parameter \`?${failure.key}=${failure.expected}\`.`
      : `Missing required query parameter \`?${failure.key}\`.`;
  }
  return `Query parameter \`?${failure.key}\` was "${failure.actual ?? ''}", expected "${failure.expected ?? ''}".`;
}

function computeNearMatches(
  parsedInitial: ParsedUrlParts,
  rules: RouteRule[],
  compiledMap: Map<RouteRule, NormalizedPattern | null>,
  winnerRule: RouteRule | null,
): NearMatchEntry[] {
  if (rules.length === 0 || parsedInitial.pathname.length > MAX_MATCH_PATH_LENGTH) {
    return [];
  }

  const entries: NearMatchEntry[] = [];
  const seen = new Set<string>();
  const addEntry = (entry: NearMatchEntry): boolean => {
    if (entries.length >= MAX_NEAR_MATCHES) return false;
    const dedupeKey = `${entry.line}:${entry.reason}`;
    if (seen.has(dedupeKey)) return true;
    seen.add(dedupeKey);
    entries.push(entry);
    return true;
  };

  const pathname = parsedInitial.pathname;
  const winnerCompiled = winnerRule ? (compiledMap.get(winnerRule) ?? null) : null;

  // 1. Hash ignored by server (only when a rule matched after stripping #fragment)
  if (parsedInitial.ignoredHash && winnerRule) {
    addEntry({
      rule: winnerRule,
      line: winnerRule.line,
      summary: formatRuleSummary(winnerRule),
      reason: 'hash-ignored',
      label: 'hash ignored by server',
      detail: `Fragment "${parsedInitial.ignoredHash}" is never sent to servers, so routing matched "${pathname}${parsedInitial.search}" without it.`,
    });
  }

  // 2. Catch-all only
  if (winnerRule && winnerCompiled?.isCatchAll) {
    addEntry({
      rule: winnerRule,
      line: winnerRule.line,
      summary: formatRuleSummary(winnerRule),
      reason: 'catch-all-only',
      label: 'catch-all only',
      detail: `No specific rule matched "${pathname}", so catch-all rule "${winnerRule.source}" caught the request.`,
    });
  }

  // 3. Shadowed rules (rules after winnerRule that also match parsedInitial)
  const winnerIndex = winnerRule ? rules.indexOf(winnerRule) : -1;
  if (winnerRule && winnerIndex !== -1) {
    for (let i = winnerIndex + 1; i < rules.length && entries.length < MAX_NEAR_MATCHES; i++) {
      const rule = rules[i];
      const compiled = compiledMap.get(rule) ?? null;
      if (!compiled) continue;
      if (matchRuleWithCompiled(rule, compiled, parsedInitial).matched) {
        addEntry({
          rule,
          line: rule.line,
          summary: formatRuleSummary(rule),
          reason: 'shadowed-by-earlier-rule',
          label: `shadowed by earlier rule on line ${winnerRule.line}`,
          detail: `Also matches "${pathname}", but the earlier rule on line ${winnerRule.line} matched first.`,
          shadowedByLine: winnerRule.line,
        });
      }
    }
  }

  // Precompute normalized path variants once
  const hasDoubleSlash = pathname.includes('//');
  const collapsedPath = hasDoubleSlash ? pathname.replace(/\/{2,}/g, '/') : pathname;
  const toggledPath =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname !== '/'
        ? `${pathname}/`
        : pathname;

  // 4. Non-matching rules near-miss checks
  for (let i = 0; i < rules.length && entries.length < MAX_NEAR_MATCHES; i++) {
    const rule = rules[i];
    if (rule === winnerRule) continue;
    const compiled = compiledMap.get(rule) ?? null;
    if (!compiled) continue;

    // Skip rules that already matched parsedInitial
    if (matchRuleWithCompiled(rule, compiled, parsedInitial).matched) continue;

    const conds = evaluateConditions(rule, parsedInitial);
    const pathMatches = compiled.regex.test(pathname);

    // 4a. Query mismatch: path matches and host passes, but a query condition failed
    if (pathMatches && !conds.hostFailed && conds.queryFailure) {
      addEntry({
        rule,
        line: rule.line,
        summary: formatRuleSummary(rule),
        reason: 'query-mismatch',
        label: 'query mismatch',
        detail: formatQueryFailureDetail(conds.queryFailure),
      });
      continue;
    }

    // Only emit path-normalization near-misses if conditions would otherwise pass
    if (!conds.ok) continue;

    // 4b. Double slash
    if (
      hasDoubleSlash &&
      collapsedPath !== pathname &&
      collapsedPath.length <= MAX_MATCH_PATH_LENGTH &&
      compiled.regex.test(collapsedPath)
    ) {
      addEntry({
        rule,
        line: rule.line,
        summary: formatRuleSummary(rule),
        reason: 'double-slash',
        label: 'double slash',
        detail: `Collapsed path "${collapsedPath}" matches, but "${pathname}" contains repeated slashes.`,
      });
      continue;
    }

    // 4c. Trailing slash
    if (
      toggledPath !== pathname &&
      toggledPath.length <= MAX_MATCH_PATH_LENGTH &&
      compiled.regex.test(toggledPath)
    ) {
      addEntry({
        rule,
        line: rule.line,
        summary: formatRuleSummary(rule),
        reason: 'trailing-slash',
        label: 'trailing slash',
        detail: pathname.endsWith('/')
          ? `Path "${toggledPath}" matches, but "${pathname}" has an extra trailing slash.`
          : `Path "${toggledPath}" matches, but "${pathname}" is missing a trailing slash.`,
      });
      continue;
    }

    // 4d. Case mismatch (skip if already case-insensitive or regex fails safety guard)
    if (!compiled.regex.flags.includes('i') && !isUnsafeRegex(compiled.regex.source)) {
      let ciRegex: RegExp | null = null;
      try {
        ciRegex = new RegExp(compiled.regex.source, `${compiled.regex.flags}i`);
      } catch {
        ciRegex = null;
      }
      if (ciRegex && ciRegex.test(pathname)) {
        addEntry({
          rule,
          line: rule.line,
          summary: formatRuleSummary(rule),
          reason: 'case-mismatch',
          label: 'case mismatch',
          detail: `Case-insensitive pattern matches "${pathname}", but routing is case-sensitive (rule expects "${rule.source}").`,
        });
      }
    }
  }

  return entries;
}

export function traceUrl(rawUrl: string, rules: RouteRule[], options: TraceOptions = {}): TraceResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxHops = options.maxHops ?? 15;
  const parsedInitial = parseInputUrl(rawUrl, options.baseOrigin);
  const baseOrigin = parsedInitial.origin;
  const useAbsolute = parsedInitial.isAbsolute;

  const warnings: string[] = [];
  if (parsedInitial.unsafeScheme) {
    warnings.push(
      `Rejected unsafe URI scheme "${parsedInitial.unsafeScheme}" — only http/https or relative paths are routed.`,
    );
    const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      initialUrl: rawUrl.trim() || '/',
      finalUrl: rawUrl.trim() || '/',
      finalStatus: 200,
      outcome: 'passthrough',
      resultType: 'passthrough',
      matchedRule: null,
      nearMatches: [],
      hops: [],
      loopLines: [],
      totalRedirects: 0,
      totalRewrites: 0,
      totalSteps: 0,
      isCatchAllMatch: false,
      warnings,
      durationMs: Math.max(0.01, Number((endTime - startTime).toFixed(2))),
    };
  }
  if (parsedInitial.normalizedScheme) {
    warnings.push(
      `Normalized scheme-less URL to https://${parsedInitial.host}${parsedInitial.pathname}${parsedInitial.search}.`,
    );
  }
  if (parsedInitial.ignoredHash) {
    warnings.push(
      `Hash fragment "${parsedInitial.ignoredHash}" is never sent to servers and was ignored during routing.`,
    );
  }

  // Compile each rule once per trace so hop tracing and near-match analysis share compiled regexes
  const compiledMap = new Map<RouteRule, NormalizedPattern | null>();
  for (const rule of rules) {
    compiledMap.set(rule, compilePattern(rule));
  }

  const formatUrl = (u: ParsedUrlParts) =>
    useAbsolute ? `${u.origin}${u.pathname}${u.search}` : `${u.pathname}${u.search}`;

  const canonicalKey = (u: ParsedUrlParts) => `${u.origin}${u.pathname}${u.search}`;

  const hops: TraceHop[] = [];
  const visited = new Map<string, number>(); // key -> step index where first seen

  let current = parsedInitial;
  visited.set(canonicalKey(current), 0);

  let outcome: TraceResult['outcome'] = 'passthrough';
  let finalStatus = 200;
  let loopStartStep: number | undefined;
  const loopLinesSet = new Set<number>();

  for (let step = 1; step <= maxHops; step++) {
    let matchedRule: RouteRule | null = null;
    let matchedParams: Record<string, string> = {};

    for (const rule of rules) {
      const res = matchRuleWithCompiled(rule, compiledMap.get(rule) ?? null, current);
      if (res.matched) {
        matchedRule = rule;
        matchedParams = res.params;
        break;
      }
    }

    if (!matchedRule) {
      // No rule matches — clean passthrough to origin/filesystem
      hops.push({
        step,
        inputUrl: formatUrl(current),
        outputUrl: formatUrl(current),
        statusCode: 200,
        kind: 'passthrough',
        matchedRule: null,
        params: {},
        queryPreserved: Boolean(current.search),
        note: 'No rule matched — served directly from origin / static assets.',
      });
      outcome = hops.length > 1 ? 'final-match' : 'passthrough';
      finalStatus = 200;
      break;
    }

    const displayParams = cleanParamsForDisplay(matchedParams, matchedRule.isRegex);

    // Status-only terminal rule (e.g., 404, 410, 451)
    if (matchedRule.kind === 'status' && (!matchedRule.destination || matchedRule.statusCode >= 400)) {
      hops.push({
        step,
        inputUrl: formatUrl(current),
        outputUrl: matchedRule.destination || formatUrl(current),
        statusCode: matchedRule.statusCode,
        kind: 'status',
        matchedRule,
        params: displayParams,
        queryPreserved: false,
        note: `Terminated with HTTP ${matchedRule.statusCode}.`,
      });
      outcome = 'final-match';
      finalStatus = matchedRule.statusCode;
      break;
    }

    const proxyJoin = resolveNginxProxyPass(matchedRule, current);
    const { url: destRaw, queryPreserved } =
      proxyJoin ?? applyDestination(matchedRule.destination, matchedParams, current.search);

    // Protocol-relative or external host redirect
    const isExternalTarget =
      destRaw.startsWith('//') ||
      (/^https?:\/\//i.test(destRaw) && !destRaw.toLowerCase().startsWith(baseOrigin.toLowerCase()));

    if (isExternalTarget) {
      const fullExternal = destRaw.startsWith('//') ? `https:${destRaw}` : destRaw;
      hops.push({
        step,
        inputUrl: formatUrl(current),
        outputUrl: fullExternal,
        statusCode: matchedRule.statusCode,
        kind: matchedRule.kind === 'rewrite' ? 'rewrite' : 'external',
        matchedRule,
        params: displayParams,
        queryPreserved,
        note:
          matchedRule.kind === 'rewrite'
            ? 'Proxied transparently to external origin.'
            : 'Redirects outside current origin — tracing stops here.',
      });
      outcome = matchedRule.kind === 'rewrite' ? 'final-match' : 'external-redirect';
      finalStatus = matchedRule.statusCode;
      break;
    }

    const nextParsed = parseInputUrl(destRaw, baseOrigin);
    const nextKey = canonicalKey(nextParsed);

    // Check for infinite loop BEFORE accepting hop
    if (visited.has(nextKey)) {
      const loopAt = visited.get(nextKey)!;
      loopStartStep = loopAt;
      hops.push({
        step,
        inputUrl: formatUrl(current),
        outputUrl: formatUrl(nextParsed),
        statusCode: matchedRule.statusCode,
        kind: 'loop-detected',
        matchedRule,
        params: displayParams,
        queryPreserved,
        note: `Infinite loop detected! Cycles back to step ${loopAt === 0 ? 'initial URL' : loopAt}.`,
      });
      // Collect all rule line numbers participating in the loop
      loopLinesSet.add(matchedRule.line);
      for (let h = loopAt; h < hops.length; h++) {
        if (hops[h]?.matchedRule) {
          loopLinesSet.add(hops[h].matchedRule!.line);
        }
      }
      outcome = 'loop';
      finalStatus = matchedRule.statusCode;
      current = nextParsed;
      break;
    }

    // Rewrite with stopProcessing ends evaluation immediately (serves content transparently)
    if (matchedRule.kind === 'rewrite' && matchedRule.stopProcessing) {
      hops.push({
        step,
        inputUrl: formatUrl(current),
        outputUrl: formatUrl(nextParsed),
        statusCode: 200,
        kind: 'rewrite',
        matchedRule,
        params: displayParams,
        queryPreserved,
        note: matchedRule.force
          ? 'Forced 200 rewrite (overrides static files).'
          : '200 internal rewrite — browser URL stays unchanged.',
      });
      outcome = 'final-match';
      finalStatus = 200;
      current = nextParsed;
      break;
    }

    hops.push({
      step,
      inputUrl: formatUrl(current),
      outputUrl: formatUrl(nextParsed),
      statusCode: matchedRule.statusCode,
      kind: matchedRule.kind,
      matchedRule,
      params: displayParams,
      queryPreserved,
      note:
        matchedRule.flags?.includes('last')
          ? 'Nginx `last` rewrite — restarts location matching.'
          : undefined,
    });

    visited.set(nextKey, step);
    current = nextParsed;
    finalStatus = matchedRule.statusCode;

    if (step === maxHops) {
      hops.push({
        step: step + 1,
        inputUrl: formatUrl(current),
        outputUrl: formatUrl(current),
        statusCode: finalStatus,
        kind: 'max-hops',
        matchedRule: null,
        params: {},
        queryPreserved: false,
        note: `Stopped after ${maxHops} hops (ERR_TOO_MANY_REDIRECTS).`,
      });
      outcome = 'max-hops';
    }
  }

  const totalRedirects = hops.filter(
    (h) => h.kind === 'redirect' || h.kind === 'external' || h.kind === 'loop-detected',
  ).length;
  const totalRewrites = hops.filter((h) => h.kind === 'rewrite').length;
  const matchedHops = hops.filter((h) => h.matchedRule !== null);
  const isCatchAllMatch =
    matchedHops.length > 0 &&
    matchedHops.every((h) => Boolean(compiledMap.get(h.matchedRule!)?.isCatchAll));

  const winnerRule = hops[0]?.matchedRule ?? null;
  const matchedRule: MatchedRuleSummary | null = winnerRule
    ? {
        line: winnerRule.line,
        ...(winnerRule.endLine !== undefined ? { endLine: winnerRule.endLine } : {}),
        summary: formatRuleSummary(winnerRule),
        source: winnerRule.source,
        destination: winnerRule.destination,
        statusCode: winnerRule.statusCode,
        kind: winnerRule.kind,
        isCatchAll: Boolean(compiledMap.get(winnerRule)?.isCatchAll),
      }
    : null;

  const resultType = classifyResultType(outcome, isCatchAllMatch, matchedHops, baseOrigin);
  const nearMatches = computeNearMatches(parsedInitial, rules, compiledMap, winnerRule);
  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    initialUrl: formatUrl(parsedInitial),
    finalUrl: hops.length > 0 ? hops[hops.length - 1].outputUrl : formatUrl(parsedInitial),
    finalStatus,
    outcome,
    resultType,
    matchedRule,
    nearMatches,
    hops,
    loopStartStep,
    loopLines: Array.from(loopLinesSet).sort((a, b) => a - b),
    totalRedirects,
    totalRewrites,
    totalSteps: hops.length,
    isCatchAllMatch,
    ...(parsedInitial.normalizedScheme ? { normalizedScheme: true } : {}),
    ...(parsedInitial.ignoredHash ? { ignoredHash: parsedInitial.ignoredHash } : {}),
    warnings,
    durationMs: Math.max(0.01, Number((endTime - startTime).toFixed(2))),
  };
}
