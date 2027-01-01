import type { Diagnostic, ParseResult, RouteRule } from './types';
import {
  applyDestination,
  compilePattern,
  isUnsafeRegex,
  matchRule,
  MAX_PATTERN_LENGTH,
  parseInputUrl,
} from './matcher';

/**
 * Generates a concrete sample pathname that matches a rule's source pattern.
 * Used for static shadowing detection and redirect-graph cycle detection.
 */
export function synthesizeSamplePath(rule: RouteRule): string | null {
  const src = rule.source.trim();
  if (!src) return null;

  if (rule.isRegex) {
    // Best-effort conversion of common regex constructs into a matching sample path
    let sample = src
      .replace(/^\^/, '')
      .replace(/\$$/, '')
      .replace(/\\\//g, '/')
      .replace(/\\\./g, '.')
      .replace(/\(\?:[^)]+\)/g, 'segment')
      .replace(/\(\.\*\)/g, 'sample')
      .replace(/\(\.\+\)/g, 'sample')
      .replace(/\(\[\^\/\]\+\)/g, 'item')
      .replace(/\(\[0-9\]\+\)/g, '123')
      .replace(/\(\\d\+\)/g, '123')
      .replace(/\(\[a-z0-9-\]\+\)/gi, 'hello-world')
      .replace(/\([^)]+\)/g, 'sample')
      .replace(/\.\*/g, 'sample')
      .replace(/\.\+/g, 'sample')
      .replace(/\/\?$/, '');

    if (!sample.startsWith('/')) sample = `/${sample}`;
    sample = sample.replace(/\/{2,}/g, '/');

    // Verify synthesized sample actually matches rule regex
    const compiled = compilePattern(rule);
    if (compiled && compiled.regex.test(sample)) return sample;
    // Try appending or removing trailing segment
    if (compiled && compiled.regex.test(`${sample}/`)) return `${sample}/`;
    if (compiled && compiled.regex.test('/')) return '/';
    return null;
  }

  let sample = src;
  if (/^https?:\/\//i.test(sample)) {
    try {
      sample = new URL(sample.replace(/\*/g, '__splat__')).pathname.replace(/__splat__/g, '*');
    } catch {
      return null;
    }
  }

  // Replace constrained params :id(\d+)
  sample = sample.replace(/:([A-Za-z_][A-Za-z0-9_]*)\(([^)]+)\)/g, (_m, name: string, constraint: string) => {
    if (/\\d|0-9/.test(constraint)) return '42';
    return `${name}-sample`;
  });

  // Replace catch-all :path* / :path+
  sample = sample.replace(/:([A-Za-z_][A-Za-z0-9_]*)[*+]/g, (_m, name: string) => `${name}-sample`);

  // Replace single-segment :slug
  sample = sample.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_m, name: string) => `${name}-sample`);

  // Replace wildcard *
  sample = sample.replace(/\*/g, 'sample');

  if (!sample.startsWith('/')) sample = `/${sample}`;
  sample = sample.replace(/\/{2,}/g, '/');

  return sample;
}

function hasConditionalGuard(rule: RouteRule): boolean {
  return Boolean(rule.conditions && rule.conditions.length > 0);
}

/**
 * Checks whether a destination looks vulnerable to Open Redirect attacks
 * (e.g., `/:url`, `//$1`, `https://:host/foo`, or forwarding raw captured splats as host).
 */
function detectOpenRedirect(rule: RouteRule): string | null {
  const dest = rule.destination.trim();
  if (!dest || rule.kind !== 'redirect') return null;

  // 1. Protocol-relative dynamic destination: `//$1`, `//:host/...`
  if (/^\/\/(?::[A-Za-z_]|[$]\d)/.test(dest)) {
    return 'Destination starts with a protocol-relative dynamic parameter (`//...`), allowing attackers to redirect users to any external domain.';
  }

  // 2. Dynamic scheme or host: `https://:domain/...`, `https://$1/...`, `:target`, `$1`
  if (/^https?:\/\/(?::[A-Za-z_][A-Za-z0-9_]*|\$\d)/.test(dest)) {
    return 'Destination injects a captured URL parameter directly into the hostname, enabling arbitrary external redirects.';
  }

  // 3. Entire destination is a raw parameter or splat (e.g. `/:next` -> `:next` or `/*` -> `$1`)
  if (/^(?::[A-Za-z_][A-Za-z0-9_]*|\$\d+)$/.test(dest)) {
    return 'Destination is an unvalidated captured parameter — crafted URLs like `//evil.com` can trigger an open redirect.';
  }

  // 4. Query condition feeding directly into redirect destination
  const queryConds = rule.conditions?.filter((c) => c.type === 'query' && c.value?.startsWith(':'));
  if (queryConds && queryConds.length > 0) {
    for (const q of queryConds) {
      if (q.value && dest.includes(q.value)) {
        return `Query parameter "${q.key}" (${q.value}) is forwarded directly into the redirect target without allowlist validation.`;
      }
    }
  }

  return null;
}

/**
 * Checks whether an earlier rule `earlier` strictly shadows `later`.
 */
function shadowsRule(earlier: RouteRule, later: RouteRule): boolean {
  if (earlier.id === later.id) return false;
  // Conditional earlier rules don't unconditionally shadow later ones
  if (hasConditionalGuard(earlier)) return false;

  const earlierCompiled = compilePattern(earlier);
  const laterCompiled = compilePattern(later);
  if (!earlierCompiled || !laterCompiled) return false;

  // Same exact source string
  if (earlier.source.trim() === later.source.trim() && !earlier.isRegex && !later.isRegex) {
    return true;
  }

  // Catch-all (`/*`) before anything else
  if (earlierCompiled.isCatchAll) {
    return true;
  }

  // Synthesize a sample path matching `later` and test if `earlier` intercepts it
  const sample = synthesizeSamplePath(later);
  if (!sample) return false;

  const parsed = parseInputUrl(sample);
  const hit = matchRule(earlier, parsed);
  if (!hit.matched) return false;

  // If `earlier` matches `later`'s sample AND is less specific or equally specific (broader wildcard),
  // then `later` is completely shadowed.
  if (earlierCompiled.specificity <= laterCompiled.specificity) {
    return true;
  }

  // Also catch prefix wildcards like `/blog/*` before `/blog/featured`
  if (earlier.source.endsWith('*') && later.source.startsWith(earlier.source.slice(0, -1))) {
    return true;
  }

  // Also catch duplicate exact paths differing only by trailing slash
  if (earlierCompiled.isExact && laterCompiled.isExact) {
    return true;
  }

  return false;
}

/**
 * Static analyzer returning categorized diagnostics for a parsed routing config.
 */
export function analyzeConfig(parseResult: ParseResult): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const { rules, errors, warnings } = parseResult;
  let idCounter = 1;
  const nextId = (prefix: string) => `${prefix}-${idCounter++}`;

  // 0. Surface parser errors & warnings first
  for (const err of errors) {
    diagnostics.push({
      id: nextId('parse'),
      severity: 'error',
      category: 'parse-error',
      title: 'Syntax Error',
      message: err.message,
      line: err.line,
    });
  }

  for (const warn of warnings) {
    diagnostics.push({
      id: nextId('warn'),
      severity: 'warning',
      category: 'invalid-status',
      title: 'Config Warning',
      message: warn.message,
      line: warn.line,
    });
  }

  // 1. Validate regex compilation & status codes
  for (const rule of rules) {
    const compiled = compilePattern(rule);
    if (!compiled) {
      const tooLong = rule.source.trim().length > MAX_PATTERN_LENGTH;
      const unsafe = Boolean(rule.isRegex && isUnsafeRegex(rule.source.trim()));
      diagnostics.push({
        id: nextId('regex'),
        severity: 'error',
        category: 'regex-warning',
        title: tooLong
          ? 'Pattern Too Long'
          : unsafe
            ? 'Unsafe Regex Blocked (ReDoS Risk)'
            : 'Invalid Pattern / Regex',
        message: tooLong
          ? `Pattern exceeds maximum allowed length of ${MAX_PATTERN_LENGTH} characters.`
          : unsafe
            ? `Regex "${rule.source}" was blocked due to potential catastrophic backtracking (ReDoS). Simplify nested quantifiers or ambiguous repeated alternations.`
            : `Could not compile pattern "${rule.source}". Check parentheses, escapes, or syntax.`,
        line: rule.line,
        endLine: rule.endLine,
        ruleId: rule.id,
      });
    }

    if (rule.statusCode < 200 || rule.statusCode >= 600) {
      diagnostics.push({
        id: nextId('status'),
        severity: 'error',
        category: 'invalid-status',
        title: 'Invalid HTTP Status Code',
        message: `Status code ${rule.statusCode} is not a valid HTTP status.`,
        line: rule.line,
        endLine: rule.endLine,
        ruleId: rule.id,
      });
    }

    // 2. Open Redirect security audit
    const openRedirectMsg = detectOpenRedirect(rule);
    if (openRedirectMsg) {
      diagnostics.push({
        id: nextId('open'),
        severity: 'warning',
        category: 'open-redirect',
        title: 'Open Redirect Risk',
        message: openRedirectMsg,
        line: rule.line,
        endLine: rule.endLine,
        ruleId: rule.id,
        suggestion: 'Restrict destination to relative paths starting with a single `/` or validate against a strict hostname allowlist.',
      });
    }

    // 2b. Missing leading slash footgun (declarative paths)
    const srcTrimmed = rule.source.trim();
    if (
      !rule.isRegex &&
      srcTrimmed &&
      !srcTrimmed.startsWith('/') &&
      !/^https?:\/\//i.test(srcTrimmed)
    ) {
      diagnostics.push({
        id: nextId('slash'),
        severity: 'warning',
        category: 'invalid-status',
        title: 'Missing Leading Slash',
        message: `Source pattern "${srcTrimmed}" should start with "/" for reliable matching across platforms.`,
        line: rule.line,
        endLine: rule.endLine,
        ruleId: rule.id,
        suggestion: `Change "${srcTrimmed}" to "/${srcTrimmed}".`,
      });
    }

    const destTrimmed = rule.destination.trim();
    if (
      destTrimmed &&
      !openRedirectMsg &&
      !destTrimmed.startsWith('/') &&
      !/^https?:\/\//i.test(destTrimmed) &&
      !destTrimmed.startsWith('$')
    ) {
      diagnostics.push({
        id: nextId('dest-slash'),
        severity: 'warning',
        category: 'invalid-status',
        title: 'Relative Destination Missing Slash',
        message: `Destination "${destTrimmed}" does not start with "/" or a URL scheme.`,
        line: rule.line,
        endLine: rule.endLine,
        ruleId: rule.id,
        suggestion: `Prefix "${destTrimmed}" with "/" (or an explicit https:// origin).`,
      });
    }
  }

  // 3. Shadowed / Unreachable Rule Detection
  const shadowedRuleIds = new Set<string>();
  for (let j = 1; j < rules.length; j++) {
    const later = rules[j];
    for (let i = 0; i < j; i++) {
      const earlier = rules[i];
      if (shadowsRule(earlier, later)) {
        shadowedRuleIds.add(later.id);
        const isExactDup = earlier.source.trim() === later.source.trim();
        diagnostics.push({
          id: nextId('shadow'),
          severity: isExactDup ? 'error' : 'warning',
          category: isExactDup ? 'duplicate-rule' : 'shadowed-rule',
          title: isExactDup ? 'Duplicate Rule (Unreachable)' : 'Shadowed / Dead Rule',
          message: isExactDup
            ? `Rule "${later.source}" is completely shadowed by an identical earlier rule on line ${earlier.line}.`
            : `Rule "${later.source}" → "${later.destination}" is unreachable because broader rule "${earlier.source}" on line ${earlier.line} matches first.`,
          line: later.line,
          endLine: later.endLine,
          relatedLines: [earlier.line],
          ruleId: later.id,
          suggestion: `Move line ${later.line} above line ${earlier.line}, or narrow the pattern on line ${earlier.line}.`,
        });
        break; // Report the first blocking rule
      }
    }
  }

  // 4. Directed Graph Construction for Cycle & Chain Detection
  const edges = new Map<string, string>(); // rule.id -> next rule.id
  const ruleById = new Map<string, RouteRule>();
  for (const r of rules) ruleById.set(r.id, r);

  for (const rule of rules) {
    // Only redirects or non-terminating rewrites (e.g. nginx `last`) feed back into routing
    const feedsBack = rule.kind === 'redirect' || (rule.kind === 'rewrite' && !rule.stopProcessing);
    if (!feedsBack) continue;

    const sample = synthesizeSamplePath(rule);
    if (!sample) continue;
    const parsedSample = parseInputUrl(sample);
    const matchRes = matchRule(rule, parsedSample);
    if (!matchRes.matched) continue;

    const { url: dest } = applyDestination(rule.destination, matchRes.params, '');
    if (dest.startsWith('//') || /^https?:\/\//i.test(dest)) continue;

    const nextParsed = parseInputUrl(dest);
    // Find first matching rule in config order for the destination
    for (const candidate of rules) {
      const candMatch = matchRule(candidate, nextParsed);
      if (candMatch.matched) {
        edges.set(rule.id, candidate.id);
        break;
      }
    }
  }

  // DFS Cycle Detection
  const reportedCycleKeys = new Set<string>();
  const globalVisited = new Set<string>();

  for (const rule of rules) {
    if (globalVisited.has(rule.id)) continue;
    const stack: string[] = [];
    const stackIndex = new Map<string, number>();

    let curr: string | undefined = rule.id;
    while (curr) {
      if (stackIndex.has(curr)) {
        const cycleStart = stackIndex.get(curr)!;
        const cycleIds = stack.slice(cycleStart);
        const cycleRules = cycleIds.map((id) => ruleById.get(id)!).filter(Boolean);
        const cycleLines = cycleRules.map((r) => r.line).sort((a, b) => a - b);
        const key = cycleLines.join(',');

        if (!reportedCycleKeys.has(key) && cycleRules.length > 0) {
          reportedCycleKeys.add(key);
          const primary = cycleRules.find((r) => r.line === cycleLines[0]) ?? cycleRules[0];
          const primaryIdx = cycleRules.indexOf(primary);
          const orderedRules = [
            ...cycleRules.slice(primaryIdx),
            ...cycleRules.slice(0, primaryIdx),
          ];
          const pathDesc =
            orderedRules.length === 1
              ? `${orderedRules[0].source} → ${orderedRules[0].destination}`
              : [...orderedRules.map((r) => r.source), orderedRules[0].source].join(' → ');

          diagnostics.push({
            id: nextId('loop'),
            severity: 'error',
            category: 'infinite-loop',
            title:
              orderedRules.length === 1
                ? 'Self-Referencing Infinite Loop'
                : `Infinite Redirect Loop (${orderedRules.length} rules)`,
            message: `Cycle detected: ${pathDesc}. Browsers will abort with ERR_TOO_MANY_REDIRECTS.`,
            line: primary.line,
            endLine: primary.endLine,
            relatedLines: cycleLines.filter((l) => l !== primary.line),
            ruleId: primary.id,
            suggestion:
              orderedRules.length === 1
                ? `Remove or change the destination on line ${primary.line} so it does not match its own source pattern.`
                : `Break the cycle between lines ${cycleLines.join(', ')} by pointing directly to the final destination.`,
          });
        }
        break;
      }

      if (globalVisited.has(curr)) break;

      stackIndex.set(curr, stack.length);
      stack.push(curr);
      globalVisited.add(curr);
      curr = edges.get(curr);
    }
  }

  // 5. Redirect Chain Detection (3+ sequential hops, non-loop)
  const reportedChainStarts = new Set<string>();
  for (const rule of rules) {
    if (shadowedRuleIds.has(rule.id)) continue;
    const chain: RouteRule[] = [rule];
    const seen = new Set<string>([rule.id]);
    let nextIdPtr = edges.get(rule.id);

    while (nextIdPtr && !seen.has(nextIdPtr)) {
      const nextRule = ruleById.get(nextIdPtr);
      if (!nextRule || nextRule.kind !== 'redirect') break;
      seen.add(nextIdPtr);
      chain.push(nextRule);
      nextIdPtr = edges.get(nextIdPtr);
    }

    if (chain.length >= 3 && !reportedChainStarts.has(rule.id)) {
      const lineKey = chain.map((r) => r.line).sort((a, b) => a - b).join(',');
      if (!reportedCycleKeys.has(lineKey)) {
        reportedChainStarts.add(rule.id);
        diagnostics.push({
          id: nextId('chain'),
          severity: 'info',
          category: 'redirect-chain',
          title: `Multi-Hop Redirect Chain (${chain.length} hops)`,
          message: `Requests to "${chain[0].source}" bounce through ${chain.length} redirects before landing on "${chain[chain.length - 1].destination}".`,
          line: chain[0].line,
          endLine: chain[0].endLine,
          relatedLines: chain.slice(1).map((r) => r.line),
          ruleId: chain[0].id,
          suggestion: `Collapse this chain by redirecting "${chain[0].source}" directly to "${chain[chain.length - 1].destination}" to save latency and crawl budget.`,
        });
      }
    }
  }

  const severityOrder: Record<Diagnostic['severity'], number> = {
    error: 0,
    warning: 1,
    info: 2,
  };

  return diagnostics.sort((a, b) => {
    const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.line - b.line;
  });
}
