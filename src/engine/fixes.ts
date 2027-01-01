import { parseConfig } from './parsers';
import { traceUrl } from './matcher';
import type {
  Diagnostic,
  ParseResult,
  Platform,
  RouteRule,
  TraceResult,
} from './types';

export type FixKind =
  | 'flatten-chain'
  | 'break-loop'
  | 'hoist-shadowed'
  | 'trailing-slash-twin'
  | 'toggle-status';

export interface SuggestedFix {
  id: string;
  diagnosticId: string | null;
  kind: FixKind;
  title: string;
  explanation: string;
  before: string;
  after: string;
  nextConfig: string | null;
  snippet: string;
  canApply: boolean;
  previewUrl: string;
  beforeTrace: TraceResult;
  afterTrace: TraceResult;
}

function splitLines(text: string): { lines: string[]; eol: string } {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { lines: text.split(/\r\n|\n/), eol };
}

function ruleToPreviewUrl(rule: RouteRule, fallbackUrl?: string): string {
  const src = rule.source.trim();
  if (src.startsWith('/') && !src.includes('*') && !src.includes(':') && !rule.isRegex) {
    return src;
  }
  if (fallbackUrl && fallbackUrl.trim()) {
    return fallbackUrl.trim();
  }
  if (rule.isRegex) {
    // Strip simple regex anchors and capture groups for a concrete preview path
    const cleaned = src
      .replace(/^\^/, '')
      .replace(/\$$/, '')
      .replace(/\(\.\*\)/g, 'example')
      .replace(/\([^)]+\)/g, 'item')
      .replace(/\\/g, '');
    if (cleaned.startsWith('/')) return cleaned;
  }
  if (src.includes('*')) {
    return src.replace(/\*/g, 'sample').replace(/:[a-zA-Z0-9_]+\*?/g, 'sample');
  }
  if (src.includes(':')) {
    return src.replace(/:[a-zA-Z0-9_]+\*?/g, 'sample');
  }
  return src.startsWith('/') ? src : `/${src}`;
}

function findRuleByLine(rules: RouteRule[], line: number, ruleId?: string): RouteRule | undefined {
  if (ruleId) {
    const byId = rules.find((r) => r.id === ruleId);
    if (byId) return byId;
  }
  return rules.find((r) => r.line === line);
}

function verifyAndBuild(
  platform: Platform,
  parseResult: ParseResult,
  nextConfig: string | null,
  previewUrl: string,
): { canApply: boolean; safeNextConfig: string | null; beforeTrace: TraceResult; afterTrace: TraceResult } {
  const beforeTrace = traceUrl(previewUrl, parseResult.rules);
  if (nextConfig === null) {
    return {
      canApply: false,
      safeNextConfig: null,
      beforeTrace,
      afterTrace: beforeTrace,
    };
  }

  const verified = parseConfig(platform, nextConfig);
  const canApply = verified.errors.length <= parseResult.errors.length;
  const afterTrace = canApply ? traceUrl(previewUrl, verified.rules) : beforeTrace;

  return {
    canApply,
    safeNextConfig: canApply ? nextConfig : null,
    beforeTrace,
    afterTrace,
  };
}

function formatNetlifyRule(source: string, destination: string, statusCode: number, force?: boolean): string {
  return `${source} ${destination} ${statusCode}${force ? '!' : ''}`;
}

function formatNginxRewrite(rawLine: string, newDest: string, newFlag?: 'permanent' | 'redirect'): string | null {
  const match = rawLine.match(/^(\s*rewrite\s+\S+\s+)(\S+)(\s+(permanent|redirect|last|break))?(\s*;.*)$/);
  if (!match) return null;
  const flag = newFlag ?? match[4];
  const flagPart = flag ? ` ${flag}` : '';
  return `${match[1]}${newDest}${flagPart}${match[5]}`;
}

function isDynamicRule(r: RouteRule): boolean {
  return (
    Boolean(r.isRegex) ||
    r.source.includes('*') ||
    r.source.includes(':') ||
    r.destination.includes('*') ||
    r.destination.includes(':') ||
    r.destination.includes('$') ||
    Boolean(r.conditions && r.conditions.length > 0)
  );
}

function getNginxScopeId(lines: string[], targetIdx: number): number {
  let depth = 0;
  let scopeSeq = 0;
  const scopeStack = [0];
  for (let i = 0; i <= targetIdx && i < lines.length; i++) {
    const clean = lines[i].replace(/#.*$/, '');
    for (const ch of clean) {
      if (ch === '{') {
        depth++;
        scopeSeq++;
        scopeStack.push(scopeSeq);
      } else if (ch === '}' && depth > 0) {
        depth--;
        scopeStack.pop();
      }
    }
  }
  return scopeStack[scopeStack.length - 1] ?? 0;
}

function buildFlattenChainFix(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
  diagnostic: Diagnostic,
  sampleUrl?: string,
): SuggestedFix | null {
  const rule = findRuleByLine(parseResult.rules, diagnostic.line, diagnostic.ruleId);
  if (!rule) return null;

  const previewUrl = ruleToPreviewUrl(rule, sampleUrl);
  const currentTrace = traceUrl(previewUrl, parseResult.rules);
  if (currentTrace.outcome === 'loop' || currentTrace.outcome === 'max-hops') return null;
  // Pick the resolved destination from the chain trace
  const finalDest = currentTrace.finalUrl || rule.destination;
  if (!finalDest || finalDest === rule.destination) return null;

  const hasDynamicChain =
    isDynamicRule(rule) ||
    currentTrace.hops.some((h) => h.matchedRule !== null && isDynamicRule(h.matchedRule));

  const { lines, eol } = splitLines(configText);
  const lineIdx = rule.line - 1;
  const originalLine = lines[lineIdx] ?? '';
  let nextConfig: string | null = null;
  let before = originalLine.trim();
  let after = '';
  let snippet = '';

  if (platform === 'netlify' && lineIdx >= 0 && lineIdx < lines.length) {
    const indent = originalLine.match(/^\s*/)?.[0] ?? '';
    const netlifyMatch = originalLine.match(/^(\s*\S+\s+)(\S+)(\s+.*)$/);
    const updatedLine = netlifyMatch
      ? `${netlifyMatch[1]}${finalDest}${netlifyMatch[3]}`
      : `${indent}${formatNetlifyRule(rule.source, finalDest, rule.statusCode, rule.force)}`;
    if (!hasDynamicChain) {
      const nextLines = lines.slice();
      nextLines[lineIdx] = updatedLine;
      nextConfig = nextLines.join(eol);
    }
    after = updatedLine.trim();
    snippet = after;
  } else if (platform === 'nginx' && lineIdx >= 0 && lineIdx < lines.length && (rule.endLine ?? rule.line) === rule.line) {
    const updatedLine = formatNginxRewrite(originalLine, finalDest);
    if (updatedLine) {
      if (!hasDynamicChain) {
        const nextLines = lines.slice();
        nextLines[lineIdx] = updatedLine;
        nextConfig = nextLines.join(eol);
      }
      after = updatedLine.trim();
      snippet = after;
    } else {
      after = `rewrite ${rule.source} ${finalDest} ${rule.statusCode === 301 || rule.statusCode === 308 ? 'permanent' : 'redirect'};`;
      snippet = after;
    }
  } else if (platform === 'vercel' || platform === 'nextjs') {
    const startIdx = Math.max(0, rule.line - 1);
    const endIdx = Math.min(lines.length - 1, (rule.endLine ?? rule.line) - 1);
    const blockLines = lines.slice(startIdx, endIdx + 1);
    before = blockLines.join('\n');
    let replaced = false;
    const updatedBlock = blockLines.map((ln) => {
      if (!replaced && ln.includes('destination') && ln.includes(rule.destination)) {
        replaced = true;
        return ln.replace(rule.destination, finalDest);
      }
      return ln;
    });
    after = updatedBlock.join('\n');
    snippet = after;
    // Keep Vercel/Next.js flatten-chain snippet-only (canApply: false) to avoid fragile substring edits
    nextConfig = null;
  }

  if (!snippet) return null;

  const { canApply, safeNextConfig, beforeTrace, afterTrace } = verifyAndBuild(
    platform,
    parseResult,
    nextConfig,
    previewUrl,
  );

  const explanation = hasDynamicChain
    ? `This chain uses wildcard, parameter, regex, or query conditions (previewed using "${previewUrl}"). Copy the snippet as a starting point and verify dynamic captures before editing.`
    : platform === 'vercel' || platform === 'nextjs'
      ? `Point ${rule.source} directly to ${finalDest} instead of hopping through intermediate rules. Apply the snippet manually in your config to preserve formatting.`
      : `Point ${rule.source} directly to ${finalDest} instead of hopping through intermediate rules.`;

  return {
    id: `fix-flatten-${diagnostic.id}`,
    diagnosticId: diagnostic.id,
    kind: 'flatten-chain',
    title: `Flatten chain on line ${rule.line}`,
    explanation,
    before,
    after,
    nextConfig: safeNextConfig,
    snippet,
    canApply,
    previewUrl,
    beforeTrace,
    afterTrace,
  };
}

function buildBreakLoopFix(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
  diagnostic: Diagnostic,
  sampleUrl?: string,
): SuggestedFix | null {
  const rule = findRuleByLine(parseResult.rules, diagnostic.line, diagnostic.ruleId);
  if (!rule) return null;

  const previewUrl = ruleToPreviewUrl(rule, sampleUrl);
  const { lines, eol } = splitLines(configText);
  const startIdx = Math.max(0, rule.line - 1);
  const endIdx = Math.min(lines.length - 1, (rule.endLine ?? rule.line) - 1);

  if (startIdx >= lines.length) return null;

  const targetSlice = lines.slice(startIdx, endIdx + 1);
  const before = targetSlice.join('\n');

  let nextConfig: string | null = null;
  let after = '';
  let snippet = '';

  if (platform === 'netlify' || platform === 'nginx') {
    const commentedSlice = targetSlice.map((ln) => {
      const indent = ln.match(/^\s*/)?.[0] ?? '';
      return `${indent}# [RouteTrace fix] ${ln.trimStart()}`;
    });
    const nextLines = lines.slice();
    nextLines.splice(startIdx, targetSlice.length, ...commentedSlice);
    nextConfig = nextLines.join(eol);
    after = commentedSlice.join('\n');
    snippet = after;
  } else {
    // Vercel JSON / Next.js configs do not safely allow `#` comments
    after = `// Remove or update this rule so "${rule.source}" no longer cycles back to itself`;
    snippet = after;
  }

  const { canApply, safeNextConfig, beforeTrace, afterTrace } = verifyAndBuild(
    platform,
    parseResult,
    nextConfig,
    previewUrl,
  );

  return {
    id: `fix-loop-${diagnostic.id}`,
    diagnosticId: diagnostic.id,
    kind: 'break-loop',
    title: `Break loop on line ${rule.line}`,
    explanation:
      platform === 'netlify' || platform === 'nginx'
        ? `Comment out the rule on line ${rule.line} to break the infinite redirect cycle.`
        : `Remove or change the destination on line ${rule.line} to break the infinite redirect cycle. Copy the guidance below to edit safely.`,
    before,
    after,
    nextConfig: safeNextConfig,
    snippet,
    canApply,
    previewUrl,
    beforeTrace,
    afterTrace,
  };
}

function buildHoistShadowedFix(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
  diagnostic: Diagnostic,
  sampleUrl?: string,
): SuggestedFix | null {
  const shadowedRule = findRuleByLine(parseResult.rules, diagnostic.line, diagnostic.ruleId);
  const blockerLine = diagnostic.relatedLines?.[0];
  if (!shadowedRule || !blockerLine || blockerLine >= shadowedRule.line) return null;

  const blockerRule = findRuleByLine(parseResult.rules, blockerLine);
  if (!blockerRule) return null;

  const previewUrl = ruleToPreviewUrl(shadowedRule, sampleUrl);
  const { lines, eol } = splitLines(configText);
  const shadowIdx = shadowedRule.line - 1;
  const blockerIdx = blockerRule.line - 1;

  if (shadowIdx < 0 || shadowIdx >= lines.length || blockerIdx < 0 || blockerIdx >= lines.length) {
    return null;
  }

  const isSingleLinePair =
    (shadowedRule.endLine ?? shadowedRule.line) === shadowedRule.line &&
    (blockerRule.endLine ?? blockerRule.line) === blockerRule.line;

  const crossesNginxScope =
    platform === 'nginx' &&
    getNginxScopeId(lines, shadowIdx) !== getNginxScopeId(lines, blockerIdx);

  const shadowText = lines[shadowIdx].trim();
  const blockerText = lines[blockerIdx].trim();
  const before = `${blockerText}\n...\n${shadowText}`;
  const after = `${shadowText}\n${blockerText}`;
  const snippet = after;

  let nextConfig: string | null = null;
  if ((platform === 'netlify' || platform === 'nginx') && isSingleLinePair && !crossesNginxScope) {
    const nextLines = lines.slice();
    const [moved] = nextLines.splice(shadowIdx, 1);
    nextLines.splice(blockerIdx, 0, moved);
    nextConfig = nextLines.join(eol);
  }

  const { canApply, safeNextConfig, beforeTrace, afterTrace } = verifyAndBuild(
    platform,
    parseResult,
    nextConfig,
    previewUrl,
  );

  return {
    id: `fix-hoist-${diagnostic.id}`,
    diagnosticId: diagnostic.id,
    kind: 'hoist-shadowed',
    title: `Hoist line ${shadowedRule.line} above line ${blockerRule.line}`,
    explanation: crossesNginxScope
      ? `Cannot auto-hoist across Nginx location/block boundaries. Review scope order manually before moving "${shadowedRule.source}" above "${blockerRule.source}".`
      : `Move the more specific rule (${shadowedRule.source}) above the broader rule (${blockerRule.source}) so it matches first.`,
    before,
    after,
    nextConfig: safeNextConfig,
    snippet,
    canApply,
    previewUrl,
    beforeTrace,
    afterTrace,
  };
}

function buildTrailingSlashTwinFixes(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
): SuggestedFix[] {
  const existingSources = new Set(parseResult.rules.map((r) => r.source.trim()));
  const { lines, eol } = splitLines(configText);
  const out: SuggestedFix[] = [];

  for (const rule of parseResult.rules) {
    if (out.length >= 2) break;
    if (rule.kind !== 'redirect' && rule.kind !== 'rewrite') continue;
    if (rule.isRegex) continue;
    const src = rule.source.trim();
    if (!src.startsWith('/') || src === '/' || src.includes('*') || src.includes(':')) continue;

    const twinSource = src.endsWith('/') ? src.slice(0, -1) : `${src}/`;
    if (existingSources.has(twinSource)) continue;
    existingSources.add(twinSource);

    const lineIdx = rule.line - 1;
    const originalLine = lines[lineIdx] ?? '';
    const before = originalLine.trim();
    let after = '';
    let snippet = '';
    let nextConfig: string | null = null;

    if (platform === 'netlify' && lineIdx >= 0 && lineIdx < lines.length) {
      const indent = originalLine.match(/^\s*/)?.[0] ?? '';
      const twinLine = `${indent}${formatNetlifyRule(twinSource, rule.destination, rule.statusCode, rule.force)}`;
      const nextLines = lines.slice();
      nextLines.splice(lineIdx + 1, 0, twinLine);
      nextConfig = nextLines.join(eol);
      after = `${originalLine.trim()}\n${twinLine.trim()}`;
      snippet = twinLine.trim();
    } else if (platform === 'nginx') {
      const escapedTwin = twinSource.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const flag = rule.statusCode === 301 || rule.statusCode === 308 ? 'permanent' : 'redirect';
      const twinLine = `rewrite ^${escapedTwin}$ ${rule.destination} ${flag};`;
      after = `${before}\n${twinLine}`;
      snippet = twinLine;
    } else if (platform === 'vercel') {
      const twinObj = `{ "source": "${twinSource}", "destination": "${rule.destination}", "permanent": ${rule.statusCode === 301 || rule.statusCode === 308} }`;
      after = twinObj;
      snippet = twinObj;
    } else {
      const twinObj = `{ source: '${twinSource}', destination: '${rule.destination}', permanent: ${rule.statusCode === 301 || rule.statusCode === 308} }`;
      after = twinObj;
      snippet = twinObj;
    }

    const { canApply, safeNextConfig, beforeTrace, afterTrace } = verifyAndBuild(
      platform,
      parseResult,
      nextConfig,
      twinSource,
    );

    out.push({
      id: `fix-slash-${rule.id}`,
      diagnosticId: null,
      kind: 'trailing-slash-twin',
      title: `Add trailing-slash twin for ${src}`,
      explanation: `Add a matching rule for ${twinSource} so requests with or without a trailing slash behave identically.`,
      before,
      after,
      nextConfig: safeNextConfig,
      snippet,
      canApply,
      previewUrl: twinSource,
      beforeTrace,
      afterTrace,
    });
  }

  return out;
}

function buildStatusToggleFixes(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
  sampleUrl?: string,
): SuggestedFix[] {
  const { lines, eol } = splitLines(configText);
  const redirects = parseResult.rules.filter((r) => r.kind === 'redirect');
  if (redirects.length === 0) return [];

  // Prioritize the rule matching the user's current test URL when present
  let ordered = redirects;
  if (sampleUrl && sampleUrl.trim()) {
    const matchedLine = traceUrl(sampleUrl.trim(), parseResult.rules).matchedRule?.line;
    if (matchedLine) {
      ordered = [...redirects].sort((a, b) =>
        a.line === matchedLine ? -1 : b.line === matchedLine ? 1 : a.line - b.line,
      );
    }
  }

  const out: SuggestedFix[] = [];
  for (const rule of ordered) {
    if (out.length >= 2) break;
    const lineIdx = rule.line - 1;
    const originalLine = lines[lineIdx] ?? '';
    const previewUrl = ruleToPreviewUrl(rule, sampleUrl);
    let nextConfig: string | null = null;
    let before = originalLine.trim();
    let after = '';
    let snippet = '';
    let title = '';
    let explanation = '';

    if (platform === 'netlify' && lineIdx >= 0 && lineIdx < lines.length) {
      const targetCode =
        rule.statusCode === 301
          ? 302
          : rule.statusCode === 302
            ? 301
            : rule.statusCode === 308
              ? 307
              : rule.statusCode === 307
                ? 308
                : null;
      if (!targetCode) continue;
      const indent = originalLine.match(/^\s*/)?.[0] ?? '';
      const updatedLine = `${indent}${formatNetlifyRule(rule.source, rule.destination, targetCode, rule.force)}`;
      const nextLines = lines.slice();
      nextLines[lineIdx] = updatedLine;
      nextConfig = nextLines.join(eol);
      after = updatedLine.trim();
      snippet = after;
      title = `Switch line ${rule.line} status ${rule.statusCode} → ${targetCode}`;
      explanation =
        targetCode === 301 || targetCode === 308
          ? `Change temporary HTTP ${rule.statusCode} to permanent HTTP ${targetCode} so browsers and search engines cache the destination.`
          : `Change permanent HTTP ${rule.statusCode} to temporary HTTP ${targetCode} so browsers do not aggressively cache while testing.`;
    } else if (platform === 'nginx' && lineIdx >= 0 && lineIdx < lines.length && (rule.endLine ?? rule.line) === rule.line) {
      const isPerm = rule.flags?.includes('permanent') || rule.statusCode === 301;
      const targetFlag: 'permanent' | 'redirect' = isPerm ? 'redirect' : 'permanent';
      const updatedLine = formatNginxRewrite(originalLine, rule.destination, targetFlag);
      if (!updatedLine) continue;
      const nextLines = lines.slice();
      nextLines[lineIdx] = updatedLine;
      nextConfig = nextLines.join(eol);
      after = updatedLine.trim();
      snippet = after;
      title = `Switch line ${rule.line} rewrite ${isPerm ? 'permanent → redirect' : 'redirect → permanent'}`;
      explanation = isPerm
        ? 'Change Nginx `permanent` (HTTP 301) to `redirect` (HTTP 302) for temporary routing.'
        : 'Change Nginx `redirect` (HTTP 302) to `permanent` (HTTP 301) for permanent SEO routing.';
    } else if (platform === 'vercel' || platform === 'nextjs') {
      const startIdx = Math.max(0, rule.line - 1);
      const endIdx = Math.min(lines.length - 1, (rule.endLine ?? rule.line) - 1);
      const blockLines = lines.slice(startIdx, endIdx + 1);
      before = blockLines.join('\n');
      const isPerm =
        rule.permanent === true || rule.statusCode === 308 || rule.statusCode === 301;
      const targetPerm = !isPerm;
      let replaced = false;
      const updatedBlock = blockLines.map((ln) => {
        if (!replaced && /['"]?permanent['"]?\s*:\s*(true|false)/.test(ln)) {
          replaced = true;
          return ln.replace(/(['"]?permanent['"]?\s*:\s*)(true|false)/, `$1${targetPerm}`);
        }
        return ln;
      });
      if (!replaced) continue;
      after = updatedBlock.join('\n');
      snippet = after;
      const nextLines = lines.slice();
      nextLines.splice(startIdx, blockLines.length, ...updatedBlock);
      nextConfig = nextLines.join(eol);
      title = `Toggle line ${rule.line} permanent: ${isPerm} → ${targetPerm}`;
      explanation =
        platform === 'nextjs'
          ? `Toggle \`permanent\` to \`${targetPerm}\`. Note: Next.js \`permanent: true\` emits HTTP 308 and \`permanent: false\` emits HTTP 307 (not 301/302).`
          : `Toggle \`permanent\` to \`${targetPerm}\` (${targetPerm ? 'HTTP 308' : 'HTTP 307'}).`;
    } else {
      continue;
    }

    const { canApply, safeNextConfig, beforeTrace, afterTrace } = verifyAndBuild(
      platform,
      parseResult,
      nextConfig,
      previewUrl,
    );

    out.push({
      id: `fix-status-${rule.id}`,
      diagnosticId: null,
      kind: 'toggle-status',
      title,
      explanation,
      before,
      after,
      nextConfig: safeNextConfig,
      snippet,
      canApply,
      previewUrl,
      beforeTrace,
      afterTrace,
    });
  }

  return out;
}

/**
 * Generate safe, line-aware one-click fix suggestions with before/after diff
 * previews and simulated traces. Every `canApply: true` fix is re-parsed with
 * `parseConfig` to guarantee zero new syntax errors.
 */
export function suggestFixes(
  platform: Platform,
  configText: string,
  parseResult: ParseResult,
  diagnostics: Diagnostic[],
  sampleUrl?: string,
): SuggestedFix[] {
  if (!configText.trim() || parseResult.rules.length === 0) return [];

  const fixes: SuggestedFix[] = [];

  for (const d of diagnostics) {
    if (d.category === 'redirect-chain') {
      const fix = buildFlattenChainFix(platform, configText, parseResult, d, sampleUrl);
      if (fix) fixes.push(fix);
    } else if (d.category === 'infinite-loop') {
      const fix = buildBreakLoopFix(platform, configText, parseResult, d, sampleUrl);
      if (fix) fixes.push(fix);
    } else if (d.category === 'shadowed-rule') {
      const fix = buildHoistShadowedFix(platform, configText, parseResult, d, sampleUrl);
      if (fix) fixes.push(fix);
    }
  }

  fixes.push(...buildTrailingSlashTwinFixes(platform, configText, parseResult));
  fixes.push(...buildStatusToggleFixes(platform, configText, parseResult, sampleUrl));

  return fixes;
}
