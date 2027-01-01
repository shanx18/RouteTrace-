import type { Platform, RouteRule, TranslationResult } from './types';

const DISPLAY_NAMES: Record<Platform, string> = {
  netlify: 'Netlify / Cloudflare',
  vercel: 'Vercel',
  nextjs: 'Next.js',
  nginx: 'Nginx',
};

interface NetlifyRegexTranslation {
  pattern: string;
  destination: string;
  lossy: boolean;
  unsupported?: boolean;
  note?: string;
}

const SIMPLE_GROUP_RE = /^(?:\[(?:\\.|[^\]\\])+\][+*]?|\\d\+|\\w\+|\.\+)$/;

function translateRegexToNetlify(
  source: string,
  destination: string,
  line: number,
): NetlifyRegexTranslation {
  // Strip outer ^ / $ anchors and unescape literal slashes / dots
  let body = source.trim().replace(/^\^/, '').replace(/\$$/, '');
  if (!body) {
    return { pattern: '/', destination, lossy: false };
  }

  // Reject lookarounds, non-capturing, and named groups immediately
  if (/(?<!\\)\(\?/.test(body)) {
    return {
      pattern: source,
      destination,
      lossy: true,
      unsupported: true,
      note: `Unsupported regex syntax on line ${line} (lookaround / non-capturing / named group) — commented out for Netlify _redirects.`,
    };
  }

  // Split into alternating literal & top-level capture group segments
  type Segment = { type: 'literal' | 'group'; value: string };
  const segments: Segment[] = [];
  let buf = '';
  let depth = 0;
  let inCharClass = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const next = body[i + 1];

    if (ch === '\\' && next !== undefined) {
      buf += ch + next;
      i++;
      continue;
    }

    if (ch === '[' && !inCharClass) {
      inCharClass = true;
      buf += ch;
      continue;
    }
    if (ch === ']' && inCharClass) {
      inCharClass = false;
      buf += ch;
      continue;
    }

    if (!inCharClass) {
      if (ch === '|') {
        return {
          pattern: source,
          destination,
          lossy: true,
          unsupported: true,
          note: `Unsupported regex alternation (|) on line ${line} — commented out for Netlify _redirects.`,
        };
      }
      if (ch === '(') {
        if (depth >= 1) {
          return {
            pattern: source,
            destination,
            lossy: true,
            unsupported: true,
            note: `Unsupported nested regex capture group on line ${line} — commented out for Netlify _redirects.`,
          };
        }
        if (buf) segments.push({ type: 'literal', value: buf });
        buf = '';
        depth = 1;
        continue;
      }
      if (ch === ')') {
        if (depth === 0) {
          return {
            pattern: source,
            destination,
            lossy: true,
            unsupported: true,
            note: `Unbalanced parenthesis in regex on line ${line} — commented out for Netlify _redirects.`,
          };
        }
        segments.push({ type: 'group', value: buf });
        buf = '';
        depth = 0;
        continue;
      }
    }

    buf += ch;
  }

  if (depth !== 0 || inCharClass) {
    return {
      pattern: source,
      destination,
      lossy: true,
      unsupported: true,
      note: `Unbalanced regex construct on line ${line} — commented out for Netlify _redirects.`,
    };
  }
  if (buf) segments.push({ type: 'literal', value: buf });

  // Validate literal segments & build output pattern + capture-group map
  const groupMap = new Map<number, string>();
  const relaxedConstraints: string[] = [];
  let usedSplat = false;
  let lossy = false;
  let groupIdx = 0;
  let outPattern = '';

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx];
    const isLast = sIdx === segments.length - 1;

    if (seg.type === 'literal') {
      let lit = seg.value.replace(/\\\//g, '/').replace(/\\\./g, '.');
      if (isLast && lit.endsWith('/?')) {
        lit = lit.slice(0, -2);
        lossy = true;
      }
      // Reject remaining unescaped regex metacharacters in literal segments
      if (/(?<!\\)[[\]{}+*?\\]/.test(lit)) {
        return {
          pattern: source,
          destination,
          lossy: true,
          unsupported: true,
          note: `Unsupported regex syntax on line ${line} ("${seg.value}") — commented out for Netlify _redirects.`,
        };
      }
      outPattern += lit;
      continue;
    }

    groupIdx++;
    const g = seg.value;

    if (g === '.*') {
      if (!isLast || usedSplat) {
        return {
          pattern: source,
          destination,
          lossy: true,
          unsupported: true,
          note: `Unsupported non-trailing wildcard (.*) on line ${line} — commented out for Netlify _redirects.`,
        };
      }
      usedSplat = true;
      groupMap.set(groupIdx, ':splat');
      outPattern += '*';
      lossy = true;
      continue;
    }

    if (SIMPLE_GROUP_RE.test(g)) {
      const paramName = `:param${groupIdx}`;
      groupMap.set(groupIdx, paramName);
      relaxedConstraints.push(g);
      outPattern += paramName;
      lossy = true;
      continue;
    }

    return {
      pattern: source,
      destination,
      lossy: true,
      unsupported: true,
      note: `Unsupported regex capture group (${g}) on line ${line} — commented out for Netlify _redirects.`,
    };
  }

  // Substitute backreferences ($1, $2, ...) and detect any unmapped refs
  const unmappedRefs: string[] = [];
  const outDest = destination.replace(/\$(\d+)/g, (full, numStr: string) => {
    const idx = Number(numStr);
    const replacement = groupMap.get(idx);
    if (replacement) return replacement;
    unmappedRefs.push(full);
    return full;
  });

  if (unmappedRefs.length > 0) {
    return {
      pattern: source,
      destination,
      lossy: true,
      unsupported: true,
      note: `Unmapped regex backreference(s) (${unmappedRefs.join(', ')}) on line ${line} — commented out for Netlify _redirects.`,
    };
  }

  if (!outPattern.startsWith('/') && !outPattern.startsWith('http')) {
    outPattern = `/${outPattern}`;
  }

  let note: string | undefined;
  if (relaxedConstraints.length > 0) {
    note = `Regex constraint(s) (${relaxedConstraints.join(', ')}) on line ${line} are relaxed to named parameter(s) in Netlify _redirects.`;
  } else if (usedSplat) {
    note = `Converted regex capture (.*) on line ${line} to Netlify wildcard syntax.`;
  }

  return { pattern: outPattern, destination: outDest, lossy, note };
}

function convertSourcePattern(source: string, from: Platform, to: Platform, isRegex?: boolean): { pattern: string; lossy: boolean; note?: string } {
  let lossy = false;
  let note: string | undefined;

  // Handle regex sources (e.g. Nginx regex -> declarative platforms)
  if (isRegex) {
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

function convertDestination(
  dest: string,
  source: string,
  from: Platform,
  to: Platform,
  isRegex?: boolean,
): string {
  let out = dest;

  if (to === 'netlify') {
    out = out.replace(/:([A-Za-z_][A-Za-z0-9_]*)\*/g, ':splat');
    if (source.includes('*') && !source.includes(':')) {
      out = out.replace(/\$1/g, ':splat');
    }
  } else if (to === 'vercel' || to === 'nextjs') {
    if (isRegex && from === 'nginx') {
      out = out.replace(/\$1/g, ':path*');
    } else if (source.includes('*') && !/:[A-Za-z_]/.test(source)) {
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

  const unsupportedLines = new Map<RouteRule, string>();

  const translated = rules.map((r) => {
    // Regex -> Netlify/Cloudflare _redirects (convert simple groups or comment out unsupported)
    if (targetPlatform === 'netlify' && r.isRegex) {
      const rxConv = translateRegexToNetlify(r.source, r.destination, r.line);
      if (rxConv.lossy) {
        lossyCount++;
        if (rxConv.note) addNote(rxConv.note);
      }
      if (rxConv.unsupported) {
        const forceSuffix = r.force ? '!' : '';
        const commented = `# [UNSUPPORTED REGEX] ${r.source}  ${r.destination || '/'}  ${r.statusCode}${forceSuffix}`;
        unsupportedLines.set(r, commented);
        return r;
      }
      return { ...r, source: rxConv.pattern, destination: rxConv.destination };
    }

    const srcConv = convertSourcePattern(r.source, sourcePlatform, targetPlatform, r.isRegex);
    if (srcConv.lossy) {
      lossyCount++;
      if (srcConv.note) addNote(srcConv.note);
    }
    let dest = convertDestination(r.destination, r.source, sourcePlatform, targetPlatform, r.isRegex);
    let pattern = srcConv.pattern;
    let force = r.force;

    // Nginx proxy_pass -> Netlify/Cloudflare: preserve forwarded path with /:splat
    if (
      sourcePlatform === 'nginx' &&
      targetPlatform === 'netlify' &&
      r.flags?.includes('proxy_pass') &&
      /^https?:\/\//i.test(dest) &&
      (pattern.endsWith('/*') || pattern.endsWith('/'))
    ) {
      if (pattern.endsWith('/')) {
        pattern = `${pattern}*`;
      }
      if (!/:splat|:param\d+|\$\d/.test(dest)) {
        const schemeEnd = dest.indexOf('://') + 3;
        const hasPathOrSlash = dest.indexOf('/', schemeEnd) !== -1;
        if (!hasPathOrSlash) {
          const prefix = pattern.replace(/\/?\*$/, '').replace(/\/+$/, '');
          dest = `${dest}${prefix}/:splat`;
          addNote(
            `Line ${r.line}: Preserved Nginx location prefix "${prefix || '/'}" on bare \`proxy_pass\` destination for Netlify wildcard forwarding.`,
          );
        } else {
          dest = `${dest.replace(/\/+$/, '')}/:splat`;
          addNote(
            `Line ${r.line}: Appended \`/:splat\` to Nginx \`proxy_pass\` destination for Netlify wildcard forwarding.`,
          );
        }
      }
    }

    // Next.js rewrite phases -> Netlify/Cloudflare fidelity & forced status for beforeFiles
    if (targetPlatform === 'netlify' && r.kind === 'rewrite') {
      if (r.flags?.includes('beforeFiles')) {
        force = true;
        lossyCount++;
        addNote(
          'Next.js `beforeFiles` rewrite overrides static assets (emitted as `200!`). Note that `beforeFiles` / `afterFiles` / `fallback` rewrite phase semantics differ on Netlify `_redirects`.',
        );
      } else if (r.flags?.includes('afterFiles')) {
        lossyCount++;
        addNote(
          'Next.js `afterFiles` rewrite runs after static files/pages and before dynamic routes — `beforeFiles` / `afterFiles` / `fallback` rewrite phase semantics differ on Netlify `_redirects`.',
        );
      } else if (r.flags?.includes('fallback')) {
        lossyCount++;
        addNote(
          'Next.js `fallback` rewrite runs only after static assets and dynamic routes miss — `beforeFiles` / `afterFiles` / `fallback` rewrite phase semantics differ on Netlify `_redirects`.',
        );
      }
    }

    if (r.force && targetPlatform !== 'netlify') {
      lossyCount++;
      addNote(`Netlify force flag (!) on line ${r.line} has no direct 1:1 equivalent in ${DISPLAY_NAMES[targetPlatform]}.`);
    }
    if (r.conditions?.length && targetPlatform === 'nginx') {
      lossyCount++;
      addNote('Header/query conditions require Nginx `if` or `map` blocks when migrated.');
    }

    return { ...r, source: pattern, destination: dest, force };
  });

  if (targetPlatform === 'netlify') {
    const lines = [
      `# Translated from ${sourcePlatform} by RouteTrace`,
      ...translated.map((r) => {
        const commented = unsupportedLines.get(r);
        if (commented) return commented;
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
          addNote(
            `Line ${r.line}: Next.js \`permanent: true\` emits HTTP 308 instead of 301 (\`permanent\` maps to 308/307 instead of 301/302). Use an explicit \`statusCode\` (or middleware) if exact 301 is required.`,
          );
        } else if (r.statusCode === 307) {
          props.push(`        permanent: false,`);
        } else if (r.statusCode === 302) {
          props.push(`        permanent: false,`);
          lossyCount++;
          addNote(
            `Line ${r.line}: Next.js \`permanent: false\` emits HTTP 307 instead of 302 (\`permanent\` maps to 308/307 instead of 301/302). Use an explicit \`statusCode\` (or middleware) if exact 302 is required.`,
          );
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
        lossyCount++;
        addNote(`Nginx rewrite uses 301/302; mapped HTTP ${r.statusCode} on line ${r.line} to \`${flag}\`.`);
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
    const isCatchAll =
      r.source === '^/(.*)$' ||
      r.source === '^.*$' ||
      r.source === '/*' ||
      r.source === '/(.*)';
    if (isCatchAll) {
      const fallbackTarget = r.destination.startsWith('/') ? r.destination : `/${r.destination}`;
      spaFallbacks.push(`  location / {\n    try_files $uri $uri/ ${fallbackTarget};\n  }`);
      continue;
    }

    rewriteDirectives.push(`  rewrite ${r.source} ${r.destination} break;`);
  }

  const sections: string[] = [];
  if (rewriteDirectives.length > 0) {
    sections.push(rewriteDirectives.join('\n'));
  }
  sections.push(...locationBlocks, ...spaFallbacks);

  const body = sections.length > 0 ? `\n${sections.join('\n\n')}\n` : '';
  const output = `# Translated from ${sourcePlatform} by RouteTrace
server {
  listen 80;
  server_name example.com;
${body}}`;

  return { sourcePlatform, targetPlatform, output, notes, lossyCount };
}
