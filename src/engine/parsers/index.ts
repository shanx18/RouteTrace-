import type { ParseResult, Platform } from '../types';
import { parseNetlify } from './netlify';
import { parseVercel } from './vercel';
import { parseNextJs } from './nextjs';
import { parseNginx } from './nginx';

export { parseNetlify, parseVercel, parseNextJs, parseNginx };

export function parseConfig(platform: Platform, content: string): ParseResult {
  switch (platform) {
    case 'netlify':
      return parseNetlify(content);
    case 'vercel':
      return parseVercel(content);
    case 'nextjs':
      return parseNextJs(content);
    case 'nginx':
      return parseNginx(content);
  }
}

export const PLATFORM_META: Record<
  Platform,
  { label: string; shortLabel: string; filename: string; language: 'netlify' | 'json' | 'js' | 'nginx' }
> = {
  netlify: {
    label: 'Netlify / Cloudflare',
    shortLabel: 'Netlify',
    filename: '_redirects',
    language: 'netlify',
  },
  vercel: {
    label: 'Vercel',
    shortLabel: 'Vercel',
    filename: 'vercel.json',
    language: 'json',
  },
  nextjs: {
    label: 'Next.js',
    shortLabel: 'Next.js',
    filename: 'next.config.ts',
    language: 'js',
  },
  nginx: {
    label: 'Nginx',
    shortLabel: 'Nginx',
    filename: 'nginx.conf',
    language: 'nginx',
  },
};
