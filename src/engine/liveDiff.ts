import type { ProbeResult, TraceResult } from './types';

export type LiveDiffFlag =
  | 'http-to-https'
  | 'www-redirect'
  | 'trailing-slash'
  | 'cdn-extra-hop'
  | 'status-mismatch'
  | 'final-url-mismatch';

export interface LiveDiffHopPair {
  step: number;
  localUrl: string | null;
  localStatus: number | null;
  liveUrl: string | null;
  liveStatus: number | null;
  matches: boolean;
}

export interface LiveDiffReport {
  matches: boolean;
  flags: LiveDiffFlag[];
  summary: string;
  notes: string[];
  hopPairs: LiveDiffHopPair[];
}

function safeParseUrl(raw: string): URL | null {
  try {
    if (/^https?:\/\//i.test(raw)) return new URL(raw);
    if (raw.startsWith('//')) return new URL(`https:${raw}`);
    return new URL(raw.startsWith('/') ? raw : `/${raw}`, 'https://routetrace.local');
  } catch {
    return null;
  }
}

function normalizePathSearch(raw: string): string {
  const parsed = safeParseUrl(raw);
  if (!parsed) return raw.trim();
  return `${parsed.pathname}${parsed.search}`;
}

function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

function isRelativeUrl(raw: string): boolean {
  return raw.startsWith('/') && !raw.startsWith('//');
}

function urlsEquivalent(localUrl: string, liveUrl: string): boolean {
  if (isRelativeUrl(localUrl)) {
    return normalizePathSearch(localUrl) === normalizePathSearch(liveUrl);
  }
  const a = safeParseUrl(localUrl);
  const b = safeParseUrl(liveUrl);
  if (!a || !b) return localUrl.trim() === liveUrl.trim();
  return (
    a.protocol === b.protocol &&
    a.host.toLowerCase() === b.host.toLowerCase() &&
    `${a.pathname}${a.search}` === `${b.pathname}${b.search}`
  );
}

/**
 * Compare a local simulated TraceResult against a live server-side ProbeResult
 * and highlight real-world deployment differences (TLS upgrades, www redirects,
 * trailing-slash normalization, CDN extra hops, and status/destination drift).
 */
export function diffLiveVsLocal(
  localTrace: TraceResult,
  liveProbe: ProbeResult,
): LiveDiffReport {
  const flags = new Set<LiveDiffFlag>();
  const notes: string[] = [];

  if (liveProbe.error) {
    return {
      matches: false,
      flags: [],
      summary: `Live probe could not complete: ${liveProbe.error}`,
      notes: [liveProbe.error],
      hopPairs: [],
    };
  }

  // Inspect live redirect hops for infrastructure-level transforms
  for (let i = 0; i < liveProbe.hops.length; i++) {
    const hop = liveProbe.hops[i];
    if (!hop.location) continue;
    const fromUrl = safeParseUrl(hop.url);
    let toUrl: URL | null = null;
    try {
      toUrl = new URL(hop.location, hop.url);
    } catch {
      toUrl = null;
    }
    if (!fromUrl || !toUrl) continue;

    // HTTP -> HTTPS upgrade (evaluated independently from trailing-slash normalization)
    if (
      fromUrl.protocol === 'http:' &&
      toUrl.protocol === 'https:' &&
      fromUrl.host.toLowerCase() === toUrl.host.toLowerCase()
    ) {
      flags.add('http-to-https');
      notes.push(`Live edge forced HTTP → HTTPS upgrade (${fromUrl.href} → ${toUrl.href}).`);
    }

    // www <-> non-www redirect
    if (
      fromUrl.host.toLowerCase() !== toUrl.host.toLowerCase() &&
      stripWww(fromUrl.host) === stripWww(toUrl.host)
    ) {
      flags.add('www-redirect');
      notes.push(`Live host canonicalized ${fromUrl.host} → ${toUrl.host}.`);
    }

    // Trailing slash redirect on same host
    if (
      fromUrl.host.toLowerCase() === toUrl.host.toLowerCase() &&
      fromUrl.search === toUrl.search &&
      fromUrl.pathname !== toUrl.pathname &&
      fromUrl.pathname.replace(/\/+$/, '') === toUrl.pathname.replace(/\/+$/, '')
    ) {
      flags.add('trailing-slash');
      notes.push(`Live server normalized trailing slash (${fromUrl.pathname} → ${toUrl.pathname}).`);
    }
  }

  // CDN / extra hop detection (skip when local trace stopped at external origin boundary)
  if (
    localTrace.outcome !== 'external-redirect' &&
    liveProbe.hops.length > localTrace.hops.length
  ) {
    flags.add('cdn-extra-hop');
    notes.push(
      `Live server executed ${liveProbe.hops.length} ${liveProbe.hops.length === 1 ? 'hop' : 'hops'} vs ${localTrace.hops.length} simulated locally (likely CDN, edge, or host rule).`,
    );
  }

  // Final status comparison
  if (liveProbe.finalStatus !== localTrace.finalStatus) {
    flags.add('status-mismatch');
    notes.push(
      `Final HTTP status differs: local simulated ${localTrace.finalStatus}, live returned ${liveProbe.finalStatus}.`,
    );
  }

  // Final URL comparison
  const finalUrlsMatch = urlsEquivalent(localTrace.finalUrl, liveProbe.finalUrl);
  if (!finalUrlsMatch) {
    flags.add('final-url-mismatch');
    notes.push(
      `Final URL differs: local simulated "${localTrace.finalUrl}", live landed on "${liveProbe.finalUrl}".`,
    );
  }

  // Aligned hop pairs
  const maxLen = Math.max(localTrace.hops.length, liveProbe.hops.length);
  const hopPairs: LiveDiffHopPair[] = [];
  for (let i = 0; i < maxLen; i++) {
    const localHop = localTrace.hops[i] ?? null;
    const liveHop = liveProbe.hops[i] ?? null;
    const localUrl = localHop ? localHop.inputUrl : null;
    const localStatus = localHop ? localHop.statusCode : null;
    const liveUrl = liveHop ? liveHop.url : null;
    const liveStatus = liveHop ? liveHop.status : null;
    const pairMatches =
      localUrl !== null &&
      liveUrl !== null &&
      localStatus === liveStatus &&
      urlsEquivalent(localUrl, liveUrl);

    hopPairs.push({
      step: i + 1,
      localUrl,
      localStatus,
      liveUrl,
      liveStatus,
      matches: pairMatches,
    });
  }

  const flagList = Array.from(flags);
  const matches =
    !flags.has('status-mismatch') &&
    !flags.has('final-url-mismatch') &&
    !flags.has('cdn-extra-hop');

  const summary = matches
    ? flagList.length === 0
      ? 'Exact match — live server chain matches your local simulation.'
      : 'Final result matches local simulation (with edge normalization noted below).'
    : 'Config drift detected — live server behavior differs from your local simulation.';

  return {
    matches,
    flags: flagList,
    summary,
    notes,
    hopPairs,
  };
}
