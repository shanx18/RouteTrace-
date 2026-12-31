import type { TraceHop, TraceResult } from './types';

export interface ReplayStep {
  stepNumber: number;
  title: string;
  line: number | null;
  statusCode: number;
  kind: TraceHop['kind'];
  explanation: string;
  badges: string[];
}

const CATCH_ALL_SOURCES = new Set(['*', '/*', '/(.*)', '/:path*', '/:splat', '^/.*$', '^/(.*)$']);

function extractQuery(url: string): string | null {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return null;
  const hashIndex = url.indexOf('#', qIndex);
  const raw = hashIndex === -1 ? url.slice(qIndex) : url.slice(qIndex, hashIndex);
  return raw.length > 1 ? raw : null;
}

function extractHost(url: string): string | null {
  try {
    if (/^https?:\/\//i.test(url)) return new URL(url).host;
    if (url.startsWith('//')) return new URL(`https:${url}`).host;
  } catch {
    return null;
  }
  return null;
}

function isCatchAllHop(hop: TraceHop, trace: TraceResult, index: number): boolean {
  if (!hop.matchedRule) return false;
  if (index === 0 && trace.matchedRule?.isCatchAll) return true;
  if (trace.isCatchAllMatch) return true;
  const normalized = hop.matchedRule.source.trim();
  if (
    hop.matchedRule.platform === 'nginx' &&
    normalized === '/' &&
    !hop.matchedRule.flags?.includes('location:=')
  ) {
    return true;
  }
  return CATCH_ALL_SOURCES.has(normalized);
}

function isProxyHop(hop: TraceHop, trace: TraceResult, isLast: boolean): boolean {
  if (hop.kind !== 'rewrite') return false;
  if (isLast && trace.resultType === 'proxy') return true;
  return /^https?:\/\//i.test(hop.outputUrl) || hop.outputUrl.startsWith('//');
}

function buildStepTitle(
  hop: TraceHop,
  isCatchAll: boolean,
  isProxy: boolean,
): string {
  switch (hop.kind) {
    case 'loop-detected':
      return 'Infinite loop detected';
    case 'max-hops':
      return 'Max hop limit reached';
    case 'external':
      return 'External origin boundary';
    case 'passthrough':
      return 'Origin passthrough';
    case 'status':
      return `Terminated with HTTP ${hop.statusCode}`;
    case 'rewrite':
      if (isProxy) return 'Proxied to upstream';
      if (isCatchAll) return 'Catch-all rewrite';
      return 'Internal rewrite';
    case 'redirect':
    default:
      if (isCatchAll) return 'Catch-all redirect';
      return `Redirected (HTTP ${hop.statusCode})`;
  }
}

/**
 * Build plain-English step-by-step debugger narration for a TraceResult.
 * Designed to stay standalone so both TraceWaterfall Redirect Replay and
 * Step 5 before/after trace previews can reuse the exact same contract.
 */
export function buildReplaySteps(trace: TraceResult): ReplayStep[] {
  if (!trace || !Array.isArray(trace.hops) || trace.hops.length === 0) {
    return [];
  }

  return trace.hops.map((hop, index) => {
    const isFirst = index === 0;
    const isLast = index === trace.hops.length - 1;
    const isCatchAll = isCatchAllHop(hop, trace, index);
    const isProxy = isProxyHop(hop, trace, isLast);
    const line = hop.matchedRule ? hop.matchedRule.line : null;
    const badges: string[] = [];
    const sentences: string[] = [];

    // Prepend input normalization / hash notices on Step 1
    if (isFirst && trace.normalizedScheme) {
      sentences.push('Scheme-less URL normalized to https://.');
      badges.push('Scheme normalized');
    }
    if (isFirst && trace.ignoredHash) {
      sentences.push(`Hash fragment ${trace.ignoredHash} ignored by server.`);
      badges.push('Hash ignored');
    }

    // Core narration sentence
    if (hop.kind === 'loop-detected') {
      const targetStep = trace.loopStartStep ?? 0;
      const targetLabel = targetStep === 0 ? 'initial URL' : `Step ${targetStep}`;
      const lineRef = line !== null ? ` on line ${line}` : '';
      sentences.push(
        `Infinite loop detected${lineRef} — cycled back to ${targetLabel} (${hop.inputUrl} → ${hop.outputUrl}, ${hop.statusCode}).`,
      );
      badges.push('Loop');
    } else if (hop.kind === 'max-hops') {
      sentences.push(
        `Max hop limit reached after ${index} evaluations (${hop.inputUrl}). Stopped to prevent ERR_TOO_MANY_REDIRECTS.`,
      );
      badges.push('Max hops');
    } else if (hop.kind === 'passthrough') {
      if (index === 0) {
        sentences.push(
          `Step ${hop.step} matched no rule — passed through directly to origin (${hop.outputUrl}, 200).`,
        );
      } else {
        sentences.push(
          `Step ${hop.step} matched no further rule — resolved at origin (${hop.outputUrl}, 200).`,
        );
      }
      badges.push('Passthrough');
    } else if (hop.kind === 'external') {
      const host = extractHost(hop.outputUrl);
      const linePart = line !== null ? `line ${line}` : 'rule';
      sentences.push(
        `Step ${hop.step} matched ${linePart} (${hop.inputUrl} → ${hop.outputUrl}, ${hop.statusCode}). External origin boundary reached${host ? ` (${host})` : ''}.`,
      );
      badges.push('External');
    } else if (hop.kind === 'status') {
      const linePart = line !== null ? `line ${line}` : 'status rule';
      sentences.push(
        `Step ${hop.step} matched ${linePart} and terminated with HTTP ${hop.statusCode}.`,
      );
      badges.push(`HTTP ${hop.statusCode}`);
    } else if (isProxy) {
      const linePart = line !== null ? `line ${line}` : 'proxy rule';
      const host = extractHost(hop.outputUrl);
      sentences.push(
        `Step ${hop.step} matched ${linePart} (${hop.inputUrl} → ${hop.outputUrl}, ${hop.statusCode}). Proxied upstream${host ? ` to ${host}` : ''}.`,
      );
      badges.push('Proxy');
    } else {
      const linePart = line !== null ? `line ${line}` : 'rule';
      sentences.push(
        `Step ${hop.step} matched ${linePart} (${hop.inputUrl} → ${hop.outputUrl}, ${hop.statusCode}).`,
      );
      if (hop.kind === 'rewrite') {
        sentences.push('Browser URL stays unchanged.');
      }
    }

    // Catch-all masking note
    if (isCatchAll) {
      sentences.push('Catch-all rule masked the missing page.');
      badges.push('Catch-all');
    }

    // Forced flag
    if (hop.matchedRule?.force) {
      sentences.push('Force flag (!) overrides existing static files.');
      badges.push('Forced !');
    }

    // Query string preservation (skip passthrough hops where no rule matched)
    if (hop.queryPreserved && hop.kind !== 'passthrough') {
      const query = extractQuery(hop.outputUrl) ?? extractQuery(hop.inputUrl);
      if (query) {
        sentences.push(`Query string preserved (${query}).`);
        badges.push('Query preserved');
      }
    }

    return {
      stepNumber: hop.step,
      title: buildStepTitle(hop, isCatchAll, isProxy),
      line,
      statusCode: hop.statusCode,
      kind: hop.kind,
      explanation: sentences.join(' '),
      badges,
    };
  });
}
