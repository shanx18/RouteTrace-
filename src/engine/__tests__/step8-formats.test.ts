import { describe, expect, it } from 'vitest';
import {
  canonicalAstToRules,
  parseExtendedFormat,
  rulesToCanonicalAst,
  translateWithCanonicalAst,
} from '../canonicalAst';
import { parseNetlify } from '../parsers/netlify';

describe('STEP 8: Canonical Rule AST & 4 Extra Formats', () => {
  it('round-trips Apache .htaccess (Redirect, RedirectMatch, RewriteCond + RewriteRule)', () => {
    const raw = [
      'Redirect 301 /old /new',
      'RedirectMatch 302 ^/blog/(.*)$ /articles/$1',
      'RewriteCond %{HTTP_HOST} ^old\\.example\\.com$ [NC]',
      'RewriteRule ^legacy/(.*)$ /modern/$1 [R=301,L,NC,QSA]',
    ].join('\n');

    const parsed = parseExtendedFormat('htaccess', raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ast).toHaveLength(3);
    expect(parsed.ast[0]).toMatchObject({ source: '/old', destination: '/new', statusCode: 301, kind: 'redirect' });
    expect(parsed.ast[1]).toMatchObject({ source: '^/blog/(.*)$', destination: '/articles/$1', statusCode: 302, isRegex: true });
    expect(parsed.ast[2].conditions?.[0]?.type).toBe('host');
    expect(parsed.notes.some((n) => n.startsWith('Line 3:'))).toBe(true);

    const serialized = translateWithCanonicalAst('htaccess', parsed.ast, 'htaccess');
    expect(serialized.output).toContain('Redirect 301 /old /new');
    expect(serialized.notes.some((n) => /^Line \d+:/.test(n))).toBe(true);

    const reparsed = parseExtendedFormat('htaccess', serialized.output);
    expect(reparsed.ast.length).toBe(3);
    expect(reparsed.ast[0].source).toBe('/old');
    expect(reparsed.ast[0].destination).toBe('/new');
  });

  it('round-trips Cloudflare Bulk Redirects CSV and emits line-numbered lossy notes for unsupported rules', () => {
    const raw = [
      'source_url,target_url,status_code,preserve_query_string,include_subdomains,subpath_matching,preserve_path_suffix',
      '/old,/new,301,TRUE,FALSE,FALSE,FALSE',
      '/blog/*,/news/,302,FALSE,FALSE,TRUE,TRUE',
    ].join('\n');

    const parsed = parseExtendedFormat('cloudflare-csv', raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ast).toHaveLength(2);
    expect(parsed.ast[0].flags).toContain('preserve_query_string');

    const serialized = translateWithCanonicalAst('cloudflare-csv', parsed.ast, 'cloudflare-csv');
    expect(serialized.output).toContain('source_url,target_url,status_code,preserve_query_string,include_subdomains,subpath_matching,preserve_path_suffix');

    const reparsed = parseExtendedFormat('cloudflare-csv', serialized.output);
    expect(reparsed.ast).toHaveLength(2);
    expect(reparsed.ast[0].statusCode).toBe(301);

    // Lossy note for Netlify rewrite (200) -> Cloudflare CSV
    const netlifyRules = parseNetlify('/old /new 301\n/docs/* /app/:splat 200').rules;
    const cf = translateWithCanonicalAst('netlify', netlifyRules, 'cloudflare-csv');
    expect(cf.lossyCount).toBe(1);
    expect(cf.notes.some((n) => n.startsWith('Line 2:'))).toBe(true);
  });

  it('round-trips Shopify CSV and warns with line numbers on non-301 / rewrite / regex rules', () => {
    const raw = [
      'Redirect from,Redirect to',
      '/old-product,/products/new',
      '/sale,/collections/deals',
    ].join('\n');

    const parsed = parseExtendedFormat('shopify-csv', raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ast).toHaveLength(2);
    expect(parsed.ast[0]).toMatchObject({ source: '/old-product', destination: '/products/new', statusCode: 301 });

    const serialized = translateWithCanonicalAst('shopify-csv', parsed.ast, 'shopify-csv');
    expect(serialized.output).toContain('Redirect from,Redirect to');
    const reparsed = parseExtendedFormat('shopify-csv', serialized.output);
    expect(reparsed.ast).toHaveLength(2);

    const netlifyRules = parseNetlify('/tmp /dest 302\n/spa/* /index.html 200').rules;
    const shopify = translateWithCanonicalAst('netlify', netlifyRules, 'shopify-csv');
    expect(shopify.lossyCount).toBe(2);
    expect(shopify.notes.some((n) => n.startsWith('Line 1:'))).toBe(true);
    expect(shopify.notes.some((n) => n.startsWith('Line 2:'))).toBe(true);
  });

  it('round-trips WordPress Redirection CSV and warns with line numbers on internal rewrites', () => {
    const raw = [
      'source,target,code,type,regex',
      '/old-post,/new-post,301,url,0',
      '^/archive/(.*),/news/$1,302,url,1',
    ].join('\n');

    const parsed = parseExtendedFormat('wordpress-csv', raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ast).toHaveLength(2);
    expect(parsed.ast[1].isRegex).toBe(true);

    const serialized = translateWithCanonicalAst('wordpress-csv', parsed.ast, 'wordpress-csv');
    expect(serialized.output).toContain('source,target,code,type,regex');
    const reparsed = parseExtendedFormat('wordpress-csv', serialized.output);
    expect(reparsed.ast).toHaveLength(2);
    expect(reparsed.ast[1].isRegex).toBe(true);

    const netlifyRules = parseNetlify('/app/* /index.html 200').rules;
    const wp = translateWithCanonicalAst('netlify', netlifyRules, 'wordpress-csv');
    expect(wp.lossyCount).toBe(1);
    expect(wp.notes.some((n) => n.startsWith('Line 1:'))).toBe(true);
  });

  it('translates Netlify <-> extra formats and htaccess -> Next.js preserving 308/307 accuracy', () => {
    const netlifyRules = parseNetlify('/a /b 301').rules;
    expect(translateWithCanonicalAst('netlify', netlifyRules, 'htaccess').output).toContain('Redirect 301 /a /b');
    expect(translateWithCanonicalAst('netlify', netlifyRules, 'cloudflare-csv').output).toContain('/a,/b,301');
    expect(translateWithCanonicalAst('netlify', netlifyRules, 'shopify-csv').output).toContain('/a,/b');
    expect(translateWithCanonicalAst('netlify', netlifyRules, 'wordpress-csv').output).toContain('/a,/b,301,url,0');

    const htaccess = parseExtendedFormat('htaccess', 'Redirect 301 /perm /target\nRedirect 302 /temp /other');
    const nextjs = translateWithCanonicalAst('htaccess', htaccess.ast, 'nextjs');
    expect(nextjs.output).toContain('permanent: true');
    expect(nextjs.output).toContain('permanent: false');
    expect(nextjs.notes.some((n) => n.includes('308'))).toBe(true);
    expect(nextjs.notes.some((n) => n.includes('307'))).toBe(true);

    // Bidirectional AST conversion helpers
    const ast = rulesToCanonicalAst(netlifyRules, 'netlify');
    const back = canonicalAstToRules(ast, 'netlify');
    expect(back[0].source).toBe('/a');
    expect(back[0].destination).toBe('/b');
  });

  it('sanitizes formula-injection payloads in all 3 CSV serializers', () => {
    const evilRules = parseNetlify('=CMD() /safe 301').rules;
    const cf = translateWithCanonicalAst('netlify', evilRules, 'cloudflare-csv').output;
    const shopify = translateWithCanonicalAst('netlify', evilRules, 'shopify-csv').output;
    const wp = translateWithCanonicalAst('netlify', evilRules, 'wordpress-csv').output;

    expect(cf).toContain("'=CMD()");
    expect(shopify).toContain("'=CMD()");
    expect(wp).toContain("'=CMD()");
  });
});
