import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
]);

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'];

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// IPv4 CIDRs as [networkUint32, maskUint32]
const BLOCKED_IPV4_CIDRS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, prefix]) => [
  ipv4ToUint32(base),
  prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0,
]);

function ipv4ToUint32(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

function uint32ToIpv4(num) {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

function parseIpv6Hextets(rawIp) {
  let ip = rawIp.trim().toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.includes('.')) {
    const v4Part = ip.slice(lastColon + 1);
    const v4 = ipv4ToUint32(v4Part);
    if (v4 === null) return null;
    const high = ((v4 >>> 16) & 0xffff).toString(16);
    const low = (v4 & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const dblIdx = ip.indexOf('::');
  let groups = [];
  if (dblIdx !== -1) {
    if (ip.indexOf('::', dblIdx + 2) !== -1) return null; // multiple '::'
    const left = ip.slice(0, dblIdx);
    const right = ip.slice(dblIdx + 2);
    const leftParts = left ? left.split(':') : [];
    const rightParts = right ? right.split(':') : [];
    const missing = 8 - (leftParts.length + rightParts.length);
    if (missing < 0) return null;
    groups = [...leftParts, ...Array(missing).fill('0'), ...rightParts];
  } else {
    groups = ip.split(':');
  }

  if (groups.length !== 8) return null;
  const hextets = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    hextets.push(Number.parseInt(g, 16));
  }
  return hextets;
}

function isBlockedIpv4(ip) {
  const num = ipv4ToUint32(ip);
  if (num === null) return true;
  for (const [netAddr, mask] of BLOCKED_IPV4_CIDRS) {
    if (((num & mask) >>> 0) === ((netAddr & mask) >>> 0)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if the given IPv4 or IPv6 address belongs to a private,
 * loopback, link-local, CGNAT, multicast, reserved, documentation, metadata,
 * NAT64, 6to4, or IPv4-mapped blocked range. Fails closed on invalid input.
 */
export function isBlockedIp(rawIp) {
  if (typeof rawIp !== 'string') return true;
  let ip = rawIp.trim();
  if (!ip) return true;

  // Strip surrounding IPv6 brackets and zone identifier
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }

  const family = net.isIP(ip);
  if (family === 4) {
    return isBlockedIpv4(ip);
  }
  if (family !== 6) {
    return true;
  }

  const h = parseIpv6Hextets(ip);
  if (!h) return true;

  const isAllZero = h.every((g) => g === 0);
  if (isAllZero) return true; // ::

  const isLoopback =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 &&
    h[4] === 0 && h[5] === 0 && h[6] === 0 && h[7] === 1;
  if (isLoopback) return true; // ::1

  // Deprecated IPv4-compatible IPv6 (::0.0.0.0/96, e.g. ::127.0.0.1, ::7f00:1)
  const isV4Compat =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
  if (isV4Compat) return true;

  if ((h[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
  if ((h[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((h[0] & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // 2001:db8::/32 (documentation)
  if (h[0] === 0x2002) return true; // 2002::/16 (6to4)
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return true; // 64:ff9b::/96 (NAT64 well-known prefix)
  }
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0x0001) {
    return true; // 64:ff9b:1::/48 (local-use NAT64)
  }
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) {
    return true; // 100::/64 (discard-only)
  }
  if (h[0] === 0x2001 && h[1] === 0x0000) {
    return true; // 2001::/32 (Teredo)
  }
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return true; // ::ffff:0:0:0/96 (IPv4-translated)
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6 — both dotted and hex forms)
  const isV4Mapped =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff;
  if (isV4Mapped) {
    const v4Num = ((h[6] << 16) | h[7]) >>> 0;
    return isBlockedIpv4(uint32ToIpv4(v4Num));
  }

  return false;
}

function isBlockedHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (normalized.endsWith(suffix)) return true;
  }
  return false;
}

async function defaultDnsLookup(hostname) {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

/**
 * Validate a probe URL and resolve its DNS records, rejecting any non-HTTP(S)
 * scheme, non-standard port, embedded credentials, local/metadata hostname,
 * or private/reserved IP address.
 */
export async function validateProbeTarget(rawUrl, dnsLookup = defaultDnsLookup) {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Target URL must be a string.' };
  }
  // Reject ASCII control characters before trimming so trailing CR/LF cannot slip past
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return { ok: false, error: 'Target URL contains invalid control characters.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Target URL must be between 1 and 2048 characters.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include http:// or https://.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `Blocked protocol "${parsed.protocol}". Only http: and https: are allowed.` };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in probe URLs are not allowed.' };
  }

  const allowedPort = parsed.protocol === 'https:' ? '443' : '80';
  if (parsed.port !== '' && parsed.port !== allowedPort) {
    return { ok: false, error: `Blocked non-standard port "${parsed.port}". Only ports 80 and 443 are allowed.` };
  }

  const rawHost = parsed.hostname;
  if (!rawHost) {
    return { ok: false, error: 'Target URL is missing a hostname.' };
  }

  const unbracketed =
    rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;

  if (isBlockedHostname(unbracketed)) {
    return { ok: false, error: `Blocked local or metadata hostname "${unbracketed}".` };
  }

  const literalFamily = net.isIP(unbracketed);
  if (literalFamily === 4 || literalFamily === 6) {
    if (isBlockedIp(unbracketed)) {
      return { ok: false, error: `Blocked private or reserved IP address "${unbracketed}".` };
    }
    return {
      ok: true,
      url: parsed.href,
      hostname: unbracketed,
      pinnedIp: unbracketed,
      family: literalFamily,
    };
  }

  let records;
  try {
    records = await dnsLookup(unbracketed);
  } catch {
    return { ok: false, error: `DNS lookup failed for "${unbracketed}".` };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, error: `DNS returned no addresses for "${unbracketed}".` };
  }

  for (const rec of records) {
    if (!rec || typeof rec.address !== 'string' || isBlockedIp(rec.address)) {
      return {
        ok: false,
        error: `Blocked private or reserved IP resolved for "${unbracketed}".`,
      };
    }
  }

  const first = records[0];
  const pinnedFamily = first.family === 6 || net.isIP(first.address) === 6 ? 6 : 4;

  return {
    ok: true,
    url: parsed.href,
    hostname: unbracketed,
    pinnedIp: first.address,
    family: pinnedFamily,
  };
}

/**
 * Per-IP sliding-window rate limiter with periodic pruning.
 */
export function createRateLimiter({ max = 15, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  let lastPrune = now();

  function prune(current) {
    if (current - lastPrune < windowMs) return;
    lastPrune = current;
    const cutoff = current - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) buckets.delete(key);
      else buckets.set(key, kept);
    }
  }

  return {
    check(key) {
      const current = now();
      prune(current);
      const bucketKey = key || 'unknown';
      const cutoff = current - windowMs;
      const existing = (buckets.get(bucketKey) ?? []).filter((t) => t > cutoff);

      if (existing.length >= max) {
        const oldest = existing[0];
        const retryAfterMs = Math.max(0, oldest + windowMs - current);
        buckets.set(bucketKey, existing);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        };
      }

      existing.push(current);
      buckets.set(bucketKey, existing);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

function defaultRequestFn(target, method, timeoutMs) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(target.url);
    const mod = parsed.protocol === 'https:' ? https : http;
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value);
    };

    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: target.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers: {
          Host: parsed.host,
          'User-Agent': 'RouteTrace-Probe/1.0',
          Accept: '*/*',
        },
        servername: (() => {
          if (parsed.protocol !== 'https:' || net.isIP(target.hostname) !== 0) return undefined;
          const sniHost = target.hostname.replace(/\.+$/, '');
          return sniHost || undefined;
        })(),
        lookup: (_hostname, options, callback) => {
          if (options && typeof options === 'object' && options.all) {
            callback(null, [{ address: target.pinnedIp, family: target.family }]);
          } else {
            callback(null, target.pinnedIp, target.family);
          }
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
        // Immediately abort body download — header-only probe
        res.destroy();
        finish(null, { status, location });
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Probe timed out after ${timeoutMs}ms.`));
    });

    req.on('error', (err) => {
      finish(err);
    });

    req.end();
  });
}

/**
 * Safely trace a public HTTP(S) URL hop-by-hop with manual redirects,
 * per-hop SSRF validation, pinned DNS IP lookup, header-only reads,
 * loop detection, and strict hop/timeout budgets.
 */
export async function probeUrlChain(rawUrl, deps = {}) {
  const {
    dnsLookup = defaultDnsLookup,
    requestFn = defaultRequestFn,
    maxHops = 10,
    perHopTimeoutMs = 5000,
    totalTimeoutMs = 12_000,
    now = () => Date.now(),
  } = deps;

  const startTime = now();
  const hops = [];
  const visited = new Set();
  let currentUrl = typeof rawUrl === 'string' ? rawUrl : '';

  for (let hopIndex = 0; hopIndex < maxHops; hopIndex++) {
    const elapsed = now() - startTime;
    const remaining = totalTimeoutMs - elapsed;
    if (remaining <= 0) {
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: currentUrl,
        finalStatus: hops.length > 0 ? hops[hops.length - 1].status : 0,
        error: `Probe exceeded total timeout of ${totalTimeoutMs}ms.`,
      };
    }

    const validated = await validateProbeTarget(currentUrl, dnsLookup);
    if (!validated.ok) {
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: currentUrl,
        finalStatus: hops.length > 0 ? hops[hops.length - 1].status : 0,
        error: validated.error,
      };
    }

    if (visited.has(validated.url)) {
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: validated.url,
        finalStatus: hops.length > 0 ? hops[hops.length - 1].status : 0,
        error: `Redirect loop detected at ${validated.url}.`,
      };
    }
    visited.add(validated.url);

    const hopTimeout = Math.max(50, Math.min(perHopTimeoutMs, remaining));
    let response;
    try {
      response = await requestFn(validated, 'HEAD', hopTimeout);
      if (response.status === 405) {
        const retryRemaining = totalTimeoutMs - (now() - startTime);
        if (retryRemaining <= 0) {
          throw new Error(`Probe exceeded total timeout of ${totalTimeoutMs}ms.`);
        }
        response = await requestFn(
          validated,
          'GET',
          Math.max(50, Math.min(perHopTimeoutMs, retryRemaining)),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed.';
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: validated.url,
        finalStatus: hops.length > 0 ? hops[hops.length - 1].status : 0,
        error: msg,
      };
    }

    const hop = {
      url: validated.url,
      status: response.status,
      ...(response.location ? { location: response.location } : {}),
    };
    hops.push(hop);

    if (!REDIRECT_STATUSES.has(response.status) || !response.location) {
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: validated.url,
        finalStatus: response.status,
      };
    }

    let nextUrl;
    try {
      nextUrl = new URL(response.location, validated.url).href;
    } catch {
      return {
        targetUrl: rawUrl,
        hops,
        finalUrl: validated.url,
        finalStatus: response.status,
        error: `Invalid redirect Location header "${response.location}".`,
      };
    }

    currentUrl = nextUrl;
  }

  return {
    targetUrl: rawUrl,
    hops,
    finalUrl: currentUrl,
    finalStatus: hops.length > 0 ? hops[hops.length - 1].status : 0,
    error: `Max hop limit (${maxHops}) exceeded.`,
  };
}
