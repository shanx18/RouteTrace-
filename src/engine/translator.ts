import type { Platform, RouteRule, TranslationResult } from './types';

const DISPLAY_NAMES: Record<Platform, string> = {
  netlify: 'Netlify / Cloudflare',
  vercel: 'Vercel',
  nextjs: 'Next.js',
  nginx: 'Nginx',
};

function convertSourcePattern(source: string, from: Platform, to: Platform, isRegex?: boolean): { pattern: string; lossy: boolean; note?: string } {
  let lossy = false;
  let note: string | undefined;

  // Handle regex sources (e.g. Nginx -> declarative platforms)
  if (isRegex || from === 'nginx') {
    if (to === 'nginx') return { pattern: source, lossy: false };

    let cleaned = source.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/');
    if (cleaned.includes('(.*)')) {
      cleaned = cleaned.replace(/\(\.\*\)/g, to === 'netlify' ? '*' : ':path*');
      lossy = true;
      note = `Converted regex capture (.*) to ${to} wildcard syntax.`;
    }
    if (!cleaned.startsWith('/') && !cleaned.startsWith('http')) {
      cleaned = `/${cleaned}`;
    }
    return { pattern: cleaned, lossy, note };
  }

  if (from === to) return { pattern: source, lossy: false };

  let pattern = source;

  if (to === 'netlify') {
    // :path* -> *
    pattern = pattern.replace(/:([A-Za-z_][A-Za-z0-9_]*)[*+]/g, '*');
  } else if (to === 'vercel' || to === 'nextjs') {
    // Bare catch-all /* or * -> /(.*) on Vercel so bare root `/` is also matched
    if (to === 'vercel' && (pattern === '/*' || pattern === '*')) {
      pattern = '/(.*)';
    } else if (pattern.includes('*') && !/:[A-Za-z_][A-Za-z0-9_]*\*/.test(pattern)) {
      pattern = pattern.replace(/\*/g, ':splat*');
    }
  } else if (to === 'nginx') {
    // Convert declarative path to nginx regex
    let rx = pattern
      .replace(/:([A-Za-z_][A-Za-z0-9_]*)\*/g, '(.*)')
      .replace(/:([A-Za-z_][A-Za-z0-9_]*)\+/g, '(.+)')
      .replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '([^/]+)')
      .replace(/\*/g, '(.*)');
    pattern = `^${rx}$`;
  }

  return { pattern, lossy, note };
}

function convertDestination(dest: string, source: string, from: Platform, to: Platform): string {
  let out = dest;

  if (to === 'netlify') {
    out = out.replace(/:([A-Za-z_][A-Za-z0-9_]*)\*/g, ':splat');
    if (source.includes('*') && !source.includes(':')) {
      out = out.replace(/\$1/g, ':splat');
    }
  } else if (to === 'vercel' || to === 'nextjs') {
    if (source.includes('*') && !/:[A-Za-z_]/.test(source)) {
      out = out.replace(/:splat/g, ':splat*').replace(/\$1/g, ':splat*');
    } else if (from === 'nginx') {
      out = out.replace(/\$1/g, ':path*');
    }
  } else if (to === 'nginx') {
    // Replace :param names with positional $1, $2...
    const params: string[] = [];
    const paramRe = /:([A-Za-z_][A-Za-z0-9_]*)[*+]?/g;
    let m: RegExpExecArray | null;
    while ((m = paramRe.exec(source)) !== null) {
      params.push(m[1]);
    }
    if (params.length === 0 && source.includes('*')) {
      out = out.replace(/:splat/g, '$1');
    } else {
      params.forEach((name, idx) => {
        out = out.replace(new RegExp(`:${name}\\*?`, 'g'), `$${idx + 1}`);
      });
    }
  }

  return out;
}

export function translateConfig(
  rules: RouteRule[],
  sourcePlatform: Platform,
  targetPlatform: Platform,
): TranslationResult {
  const notes: string[] = [];
  let lossyCount = 0;

  if (rules.length === 0) {
    return {
      sourcePlatform,
      targetPlatform,
      output:
        targetPlatform === 'vercel'
          ? '{\n  "redirects": [],\n  "rewrites": []\n}'
          : targetPlatform === 'nextjs'
            ? 'import type { NextConfig } from "next";\n\nconst nextConfig: NextConfig = {\n  async redirects() {\n    return [];\n  },\n  async rewrites() {\n    return [];\n  },\n};\n\nexport default nextConfig;'
            : targetPlatform === 'nginx'
              ? 'server {\n  listen 80;\n  server_name example.com;\n}'
              : '# No rules to translate',
      notes: ['No active rules detected in the source config.'],
      lossyCount: 0,
    };
  }

  if (sourcePlatform === targetPlatform) {
    notes.push('Source and target platform are the same — output is normalized from parsed rules.');
  }

  const seenNotes = new Set<string>();
  const addNote = (n: string) => {
    if (!seenNotes.has(n)) {
      seenNotes.add(n);
      notes.push(n);
    }
  };

  // Detect Netlify -> Vercel/Next.js precedence inversion (redirects appearing after a rewrite)
  if (
    sourcePlatform === 'netlify' &&
    (targetPlatform === 'vercel' || targetPlatform === 'nextjs')
  ) {
    const firstRewriteIdx = rules.findIndex((r) => r.kind === 'rewrite');
    if (firstRewriteIdx !== -1) {
      const shadowedRedirects = rules
        .slice(firstRewriteIdx + 1)
        .filter((r) => r.kind === 'redirect');
      if (shadowedRedirects.length > 0) {
        const lineList = shadowedRedirects.map((r) => r.line).join(', ');
        lossyCount += shadowedRedirects.length;
        addNote(
          `Rule precedence changed: redirect rule(s) on line(s) ${lineList} appear after a rewrite rule in Netlify _redirects, but ${DISPLAY_NAMES[targetPlatform]} always evaluates redirects before rewrites.`,
        );
      }
    }
  }

  const translated = rules.map((r) => {
    const srcConv = convertSourcePattern(r.source, sourcePlatform, targetPlatform, r.isRegex);
    if (srcConv.lossy) {
      lossyCount++;
      if (srcConv.note) addNote(srcConv.note);
    }
    const dest = convertDestination(r.destination, r.source, sourcePlatform, targetPlatform);

    if (r.force && targetPlatform !== 'netlify') {
      lossyCount++;
      addNote(`Netlify force flag (!) on line ${r.line} has no direct 1:1 equivalent in ${DISPLAY_NAMES[targetPlatform]}.`);
    }
    if (r.conditions?.length && targetPlatform === 'nginx') {
      lossyCount++;
      addNote('Header/query conditions require Nginx `if` or `map` blocks when migrated.');
    }

    return { ...r, source: srcConv.pattern, destination: dest };
  });

  if (targetPlatform === 'netlify') {
    const lines = [
      `# Translated from ${sourcePlatform} by RouteTrace`,
      ...translated.map((r) => {
        const forceSuffix = r.force ? '!' : '';
        return `${r.source}  ${r.destination || '/'}  ${r.statusCode}${forceSuffix}`;
      }),
    ];
    return { sourcePlatform, targetPlatform, output: lines.join('\n'), notes, lossyCount };
  }

  if (targetPlatform === 'vercel') {
    const redirects = translated
      .filter((r) => r.kind === 'redirect')
      .map((r) => {
        const entry: Record<string, unknown> = {
          source: r.source,
          destination: r.destination,
        };
        if (r.statusCode === 308) entry.permanent = true;
        else if (r.statusCode === 307) entry.permanent = false;
        else entry.statusCode = r.statusCode;
        if (r.conditions?.length) {
          entry.has = r.conditions.map((c) => ({
            type: c.type,
            ...(c.key ? { key: c.key } : {}),
            ...(c.value ? { value: c.value } : {}),
          }));
        }
        return entry;
      });

    const rewrites = translated
      .filter((r) => r.kind === 'rewrite')
      .map((r) => ({
        source: r.source,
        destination: r.destination,
      }));

    const statusRules = translated.filter((r) => r.kind === 'status');
    if (statusRules.length > 0) {
      lossyCount += statusRules.length;
      addNote('Status-only rules (404/410) are not directly supported inside vercel.json redirects/rewrites.');
    }

    const payload: Record<string, unknown> = {};
    if (redirects.length > 0) payload.redirects = redirects;
    if (rewrites.length > 0) payload.rewrites = rewrites;

    return {
      sourcePlatform,
      targetPlatform,
      output: JSON.stringify(payload, null, 2),
      notes,
      lossyCount,
    };
  }

  if (targetPlatform === 'nextjs') {
    const redirects = translated.filter((r) => r.kind === 'redirect');
    const rewrites = translated.filter((r) => r.kind === 'rewrite');

    const statusRules = translated.filter((r) => r.kind === 'status');
    if (statusRules.length > 0) {
      lossyCount += statusRules.length;
      addNote('Status-only rules (404/410) should be implemented via Next.js middleware or notFound().');
    }

    const formatObj = (r: RouteRule, isRedirect: boolean) => {
      const props = [
        `        source: ${JSON.stringify(r.source)},`,
        `        destination: ${JSON.stringify(r.destination)},`,
      ];
      if (isRedirect) {
        if (r.statusCode === 308) {
          props.push(`        permanent: true,`);
        } else if (r.statusCode === 301) {
          props.push(`        permanent: true,`);
          lossyCount++;
          addNote('Next.js `permanent: true/false` emits HTTP 308/307 instead of 301/302. Use an explicit `statusCode` (or middleware) if exact 301/302 codes are required.');
        } else if (r.statusCode === 307) {
          props.push(`        permanent: false,`);
        } else if (r.statusCode === 302) {
          props.push(`        permanent: false,`);
          lossyCount++;
          addNote('Next.js `permanent: true/false` emits HTTP 308/307 instead of 301/302. Use an explicit `statusCode` (or middleware) if exact 301/302 codes are required.');
        } else {
          props.push(`        statusCode: ${r.statusCode},`);
        }
      }
      return `      {\n${props.join('\n')}\n      }`;
    };

    const output = `// Translated from ${sourcePlatform} by RouteTrace
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
${redirects.map((r) => formatObj(r, true)).join(',\n')}
    ];
  },
  async rewrites() {
    return [
${rewrites.map((r) => formatObj(r, false)).join(',\n')}
    ];
  },
};

export default nextConfig;`;

    return { sourcePlatform, targetPlatform, output, notes, lossyCount };
  }

  // targetPlatform === 'nginx'
  const rewriteDirectives: string[] = [];
  const locationBlocks: string[] = [];
  const spaFallbacks: string[] = [];

  for (const r of translated) {
    if (r.kind === 'status') {
      rewriteDirectives.push(`  return ${r.statusCode}${r.destination ? ` ${r.destination}` : ''};`);
      continue;
    }

    if (r.kind === 'redirect') {
      const flag = r.statusCode === 301 || r.statusCode === 308 ? 'permanent' : 'redirect';
      if (r.statusCode === 307 || r.statusCode === 308) {
        addNote(`Nginx rewrite uses 301/302; mapped HTTP ${r.statusCode} to \`${flag}\`.`);
      }
      rewriteDirectives.push(`  rewrite ${r.source} ${r.destination} ${flag};`);
      continue;
    }

    // External proxy_pass rewrite
    if (/^https?:\/\//i.test(r.destination)) {
      const hasCapture = /\$\d/.test(r.destination);
      const isPrefixSplat = /^\^(\/[^()]+)\(\.\*\)\$$/.exec(r.source);
      const destEndsWithSplat = /^(https?:\/\/[^/]+)\/\$1$/.exec(r.destination);

      if (isPrefixSplat && destEndsWithSplat) {
        // Safe non-regex prefix location with trailing slash (no $1!)
        const prefix = isPrefixSplat[1].endsWith('/') ? isPrefixSplat[1] : `${isPrefixSplat[1]}/`;
        locationBlocks.push(`  location ${prefix} {\n    proxy_pass ${destEndsWithSplat[1]}/;\n  }`);
      } else if (hasCapture) {
        // Regex location preserving capture groups + query string
        locationBlocks.push(`  location ~ ${r.source} {\n    proxy_pass ${r.destination}$is_args$args;\n  }`);
      } else {
        const cleanPrefix = r.source.replace(/^\^|\$$/g, '').replace(/\(\.\*\)/g, '') || '/';
        locationBlocks.push(`  location ${cleanPrefix} {\n    proxy_pass ${r.destination};\n  }`);
      }
      continue;
    }

    // SPA catch-all 200 rewrite (never emit server-level rewrite ^/(.*)$ /index.html break;!)
    const isCatchAll = r.source === '^/(.*)$' || r.source === '^.*$' || r.source === '/*';
    if (isCatchAll) {
      const fallbackTarget = r.destination.startsWith('/') ? r.destination : `/${r.destination}`;
      spaFallbacks.push(`  location / {\n    try_files $uri $uri/ ${fallbackTarget};\n  }`);
      continue;
    }

    rewriteDirectives.push(`  rewrite ${r.source} ${r.destination} break;`);
  }

  const sections = [...rewriteDirectives, ...locationBlocks, ...spaFallbacks];

  const output = `# Translated from ${sourcePlatform} by RouteTrace
server {
  listen 80;
  server_name example.com;

${sections.join('\n\n')}
}`;

  return { sourcePlatform, targetPlatform, output, notes, lossyCount };
}
