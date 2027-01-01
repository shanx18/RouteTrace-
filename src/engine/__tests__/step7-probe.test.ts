import { describe, expect, it, vi } from 'vitest';
import {
  createRateLimiter,
  isBlockedIp,
  probeUrlChain,
  validateProbeTarget,
} from '../../../probe.mjs';
import { diffLiveVsLocal } from '../liveDiff';
import { traceUrl } from '../matcher';
import { parseNetlify } from '../parsers/netlify';
import { decodeShareState, encodeShareState } from '../../utils/share';

const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

describe('STEP 7: SSRF-Hardened probe.mjs & Live vs Local Diff', () => {
  describe('isBlockedIp', () => {
    it('blocks all private, loopback, CGNAT, link-local, metadata, reserved, multicast, and mapped IPv4/IPv6 ranges', () => {
      const blocked = [
        // IPv4
        '0.0.0.0',
        '0.1.2.3',
        '10.0.0.1',
        '10.255.255.254',
        '100.64.0.1',
        '100.127.255.255',
        '127.0.0.1',
        '127.255.255.254',
        '169.254.169.254',
        '169.254.0.1',
        '172.16.0.1',
        '172.31.255.254',
        '192.0.0.1',
        '192.0.2.1',
        '192.168.1.1',
        '198.18.0.1',
        '198.51.100.1',
        '203.0.113.1',
        '224.0.0.1',
        '240.0.0.1',
        '255.255.255.255',
        // IPv6
        '::',
        '::1',
        '[::1]',
        'fc00::1',
        'fd12:3456:789a::1',
        'fe80::1',
        'fe80::1%eth0',
        'ff02::1',
        '2001:db8::1',
        '64:ff9b::127.0.0.1',
        '2002:7f00:0001::',
        // IPv4-mapped IPv6 (dotted AND hex!)
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '::ffff:10.0.0.5',
        '::ffff:7f00:1',
        '::ffff:a9fe:a9fe',
        // Invalid / malformed (fail closed)
        '',
        'not-an-ip',
      ];

      for (const ip of blocked) {
        expect(isBlockedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
      }
    });

    it('allows legitimate public IPv4, IPv6, and public IPv4-mapped IPv6 addresses', () => {
      const allowed = [
        '93.184.216.34',
        '1.1.1.1',
        '8.8.8.8',
        '2606:2800:220:1:248:1893:25c8:1946',
        '::ffff:93.184.216.34',
      ];

      for (const ip of allowed) {
        expect(isBlockedIp(ip), `Expected ${ip} to be allowed`).toBe(false);
      }
    });
  });

  describe('validateProbeTarget', () => {
    it('rejects bad schemes, non-standard ports, embedded credentials, local/metadata hostnames, and private DNS', async () => {
      const badUrls = [
        'ftp://example.com/',
        'file:///etc/passwd',
        'javascript:alert(1)',
        'http://example.com:8080/',
        'https://example.com:8443/',
        'https://user:pass@example.com/',
        'http://localhost/',
        'http://sub.localhost/',
        'http://printer.local/',
        'http://service.internal/',
        'http://metadata.google.internal/computeMetadata/v1/',
        'http://metadata.goog/',
        'http://127.0.0.1/',
        'http://[::1]/',
        'http://[::ffff:7f00:1]/',
        'http://0x7f000001/',
        'http://2130706433/',
        'http://example.com/\n',
      ];

      for (const url of badUrls) {
        const res = await validateProbeTarget(url, publicDns);
        expect(res.ok, `Expected ${url} to be rejected`).toBe(false);
      }

      // Reject when DNS returns a mix of public + private IPs (rebinding / split-horizon)
      const mixedDns = await validateProbeTarget('https://evil.example/', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ]);
      expect(mixedDns.ok).toBe(false);

      // Accept valid public target
      const valid = await validateProbeTarget('https://example.com/blog', publicDns);
      expect(valid).toMatchObject({
        ok: true,
        hostname: 'example.com',
        pinnedIp: '93.184.216.34',
        family: 4,
      });
    });
  });

  describe('probeUrlChain', () => {
    it('blocks a multi-hop redirect pointing to a private metadata IP', async () => {
      const requestFn = vi.fn(async (target) => {
        if (target.hostname === 'public.example') {
          return { status: 302, location: 'http://169.254.169.254/latest/meta-data/' };
        }
        throw new Error('Should never connect to private IP!');
      });

      const result = await probeUrlChain('https://public.example/start', {
        dnsLookup: publicDns,
        requestFn,
      });

      expect(result.hops).toHaveLength(1);
      expect(result.error).toContain('Blocked');
      expect(requestFn).toHaveBeenCalledTimes(1);
    });

    it('falls back from HEAD to GET only on HTTP 405', async () => {
      const methods: string[] = [];
      const requestFn = vi.fn(async (_target, method) => {
        methods.push(method);
        if (method === 'HEAD') return { status: 405 };
        return { status: 200 };
      });

      const result = await probeUrlChain('https://example.com/page', {
        dnsLookup: publicDns,
        requestFn,
      });

      expect(methods).toEqual(['HEAD', 'GET']);
      expect(result.finalStatus).toBe(200);
      expect(result.error).toBeUndefined();
    });

    it('detects redirect loops and caps chains at 10 hops', async () => {
      const loopRes = await probeUrlChain('https://example.com/a', {
        dnsLookup: publicDns,
        requestFn: async (target) => {
          if (target.url.endsWith('/a')) return { status: 302, location: '/b' };
          return { status: 302, location: '/a' };
        },
      });
      expect(loopRes.error).toContain('loop');

      let count = 0;
      const capRes = await probeUrlChain('https://example.com/0', {
        dnsLookup: publicDns,
        maxHops: 10,
        requestFn: async () => {
          count++;
          return { status: 302, location: `/${count}` };
        },
      });
      expect(capRes.hops).toHaveLength(10);
      expect(capRes.error).toContain('Max hop limit');
    });

    it('enforces per-IP sliding-window rate limit', () => {
      let time = 1_000;
      const limiter = createRateLimiter({ max: 2, windowMs: 60_000, now: () => time });

      expect(limiter.check('1.2.3.4').allowed).toBe(true);
      expect(limiter.check('1.2.3.4').allowed).toBe(true);
      const blocked = limiter.check('1.2.3.4');
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

      // Different IP is unaffected
      expect(limiter.check('5.6.7.8').allowed).toBe(true);

      // After window expires, requests are allowed again
      time += 60_001;
      expect(limiter.check('1.2.3.4').allowed).toBe(true);
    });
  });

  describe('diffLiveVsLocal', () => {
    it('detects exact match, http->https, www redirect, trailing-slash, CDN extra hop, and status/URL drift', () => {
      const rules = parseNetlify('/old /new 301').rules;
      const local = traceUrl('https://example.com/old', rules);

      const exact = diffLiveVsLocal(local, {
        targetUrl: 'https://example.com/old',
        hops: [
          { url: 'https://example.com/old', status: 301, location: 'https://example.com/new' },
          { url: 'https://example.com/new', status: 200 },
        ],
        finalUrl: 'https://example.com/new',
        finalStatus: 200,
      });
      expect(exact.matches).toBe(true);
      expect(exact.flags).toEqual([]);

      const edgeDiff = diffLiveVsLocal(local, {
        targetUrl: 'http://example.com/old',
        hops: [
          { url: 'http://example.com/old', status: 301, location: 'https://example.com/old' },
          { url: 'https://example.com/old', status: 301, location: 'https://www.example.com/old' },
          { url: 'https://www.example.com/old', status: 308, location: 'https://www.example.com/old/' },
          { url: 'https://www.example.com/old/', status: 404 },
        ],
        finalUrl: 'https://www.example.com/old/',
        finalStatus: 404,
      });

      expect(edgeDiff.matches).toBe(false);
      expect(edgeDiff.flags).toContain('http-to-https');
      expect(edgeDiff.flags).toContain('www-redirect');
      expect(edgeDiff.flags).toContain('trailing-slash');
      expect(edgeDiff.flags).toContain('cdn-extra-hop');
      expect(edgeDiff.flags).toContain('status-mismatch');
      expect(edgeDiff.flags).toContain('final-url-mismatch');
    });

    it('round-trips the live tab cleanly through #share= links', () => {
      const encoded = encodeShareState({
        platform: 'netlify',
        config: '/old /new 301',
        url: 'https://example.com/old',
        tab: 'live',
      });
      expect(decodeShareState(`#share=${encoded}`)?.tab).toBe('live');
    });
  });
});
