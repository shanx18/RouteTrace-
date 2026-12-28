import type { NormalizedPattern, RouteRule, TraceHop, TraceResult } from './types';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a RouteRule's source pattern into a RegExp plus parameter metadata.
 * Supports Netlify (_redirects), Vercel (vercel.json), Next.js (next.config), and Nginx regexes.
 */
export function compilePattern(rule: RouteRule): NormalizedPattern | null {
  const src = rule.source.trim();
  if (!src) return null;

  // Regex rules (Nginx rewrite / ~ location / Vercel legacy routes)
  if (rule.isRegex) {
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
      const isCatchAll = /^\^?\/?\.\*\$?$/.test(src) || /^\^\/\(\.\*\)\$?$/.test(src);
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
}

export function parseInputUrl(raw: string, defaultOrigin = 'https://app.example.com'): ParsedUrlParts {
  const trimmed = raw.trim() || '/';
  const isAbsolute = /^https?:\/\//i.test(trimmed);
  try {
    const u = isAbsolute ? new URL(trimmed) : new URL(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, defaultOrigin);
    return {
      origin: u.origin,
      host: u.host,
      pathname: u.pathname || '/',
      search: u.search,
      queryParams: u.searchParams,
      isAbsolute,
    };
  } catch {
    const [pathPart, ...queryParts] = trimmed.split('?');
    const search = queryParts.length > 0 ? `?${queryParts.join('?')}` : '';
    return {
      origin: defaultOrigin,
      host: new URL(defaultOrigin).host,
      pathname: pathPart.startsWith('/') ? pathPart : `/${pathPart}`,
      search,
      queryParams: new URLSearchParams(search),
      isAbsolute: false,
    };
  }
}

export function matchRule(
  rule: RouteRule,
  url: ParsedUrlParts,
): { matched: boolean; params: Record<string, string> } {
  const compiled = compilePattern(rule);
  if (!compiled) return { matched: false, params: {} };

  const match = compiled.regex.exec(url.pathname);
  if (!match) return { matched: false, params: {} };

  const params: Record<string, string> = {};
  compiled.paramNames.forEach((name, idx) => {
    const value = match[idx + 1] ?? '';
    params[name] = value;
    // Also expose numeric capture for convenience when nginx-style $1 is mixed
    if (!name.startsWith('$')) {
      params[`$${idx + 1}`] = value;
    }
  });

  // Check rule conditions (query / host) if present
  if (rule.conditions && rule.conditions.length > 0) {
    for (const cond of rule.conditions) {
      if (cond.type === 'query' && cond.key) {
        if (!url.queryParams.has(cond.key)) {
          return { matched: false, params: {} };
        }
        const actual = url.queryParams.get(cond.key) ?? '';
        if (cond.value && cond.value.startsWith(':')) {
          params[cond.value.slice(1)] = actual;
        } else if (cond.value && cond.value !== actual) {
          return { matched: false, params: {} };
        }
      } else if (cond.type === 'host' && cond.value) {
        if (url.host.toLowerCase() !== cond.value.toLowerCase()) {
          return { matched: false, params: {} };
        }
      }
      // Header/cookie/geo conditions are not deterministically known from a URL alone;
      // treat them as potentially matching only during static analysis, not blocking URL traces unless explicit.
    }
  }

  return { matched: true, params };
}

function cleanParamsForDisplay(params: Record<string, string>, isRegex?: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!isRegex && k.startsWith('$')) continue;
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
    .replace(/\$1|\$2|\$3|\$4|\$5|\$6|\$7|\$8|\$9/g, (token) => params[token] ?? '');

  // Replace :splat, :name*, :name+, :name
  result = result.replace(/:([A-Za-z_][A-Za-z0-9_]*)([*+])?/g, (full, name: string) => {
    if (name in params) return params[name];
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

export function traceUrl(rawUrl: string, rules: RouteRule[], options: TraceOptions = {}): TraceResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxHops = options.maxHops ?? 15;
  const parsedInitial = parseInputUrl(rawUrl, options.baseOrigin);
  const baseOrigin = parsedInitial.origin;
  const useAbsolute = parsedInitial.isAbsolute;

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
      const res = matchRule(rule, current);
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

    const { url: destRaw, queryPreserved } = applyDestination(
      matchedRule.destination,
      matchedParams,
      current.search,
    );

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

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const totalRedirects = hops.filter((h) => h.kind === 'redirect' || h.kind === 'external' || h.kind === 'loop-detected').length;

  return {
    initialUrl: formatUrl(parsedInitial),
    finalUrl: hops.length > 0 ? hops[hops.length - 1].outputUrl : formatUrl(parsedInitial),
    finalStatus,
    outcome,
    hops,
    loopStartStep,
    loopLines: Array.from(loopLinesSet).sort((a, b) => a - b),
    totalRedirects,
    durationMs: Math.max(0.01, Number((endTime - startTime).toFixed(2))),
  };
}
