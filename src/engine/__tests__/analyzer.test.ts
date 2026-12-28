import { describe, expect, it } from 'vitest';
import { parseNetlify } from '../parsers';
import { analyzeConfig } from '../analyzer';

describe('Static conflict analyzer (Step 2A)', () => {
  it('detects shadowed rules below catch-all', () => {
    const diags = analyzeConfig(parseNetlify('/* /index.html 200\n/pricing /plans 301'));
    expect(diags.some((d) => d.category === 'shadowed-rule' && d.line === 2)).toBe(true);
  });

  it('detects direct self-loops and multi-hop cycles', () => {
    const selfLoop = analyzeConfig(parseNetlify('/docs/* /docs/:splat 301'));
    expect(selfLoop.some((d) => d.category === 'infinite-loop')).toBe(true);

    const triCycle = analyzeConfig(parseNetlify('/a /b 301\n/b /c 301\n/c /a 301'));
    expect(triCycle.some((d) => d.category === 'infinite-loop' && d.title.includes('3 rules'))).toBe(true);
  });

  it('flags missing leading slash footguns', () => {
    const diags = analyzeConfig(parseNetlify('about company 301'));
    expect(diags.some((d) => d.title === 'Missing Leading Slash')).toBe(true);
    expect(diags.some((d) => d.title === 'Relative Destination Missing Slash')).toBe(true);
  });

  it('flags open redirect risks', () => {
    const diags = analyzeConfig(parseNetlify('/go/* https://:splat 302'));
    expect(diags.some((d) => d.category === 'open-redirect')).toBe(true);
  });
});
