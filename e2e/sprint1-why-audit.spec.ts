import { expect, test, type Locator, type Page } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:4174';

const NETLIFY_ALL_REASONS = `/old /new 301
/app/* /index.html 200
/api/* https://api.example.com/:splat 200
/loop-a /loop-b 301
/loop-b /loop-a 301
/About /team 301
/about/ /team-slash 301
/docs/guide /help 301
/search q=old /legacy 301
/blog /articles 301
/* /fallback.html 200
/blog/:slug /posts/:slug 301`;

const NETLIFY_NO_CATCHALL = `/old /new 301
/About /team 301
/about/ /team-slash 301
/docs/guide /help 301
/search q=old /legacy 301`;

const VERCEL_CONFIG = `{
  "redirects": [
    { "source": "/old", "destination": "/new", "permanent": true },
    { "source": "/loop-a", "destination": "/loop-b", "permanent": true },
    { "source": "/loop-b", "destination": "/loop-a", "permanent": true },
    { "source": "/Pricing", "destination": "/plans", "permanent": true },
    { "source": "/docs/:slug/", "destination": "/guides/:slug", "permanent": true },
    { "source": "/promo", "destination": "/sale", "permanent": false, "has": [{ "type": "query", "key": "mode", "value": "legacy" }] },
    { "source": "/blog", "destination": "/articles", "permanent": true }
  ],
  "rewrites": [
    { "source": "/app/:path*", "destination": "/shell" },
    { "source": "/api/:path*", "destination": "https://backend.example.com/:path*" },
    { "source": "/:path*", "destination": "/index.html" }
  ]
}`;

const NEXTJS_CONFIG = `module.exports = {
  async redirects() {
    return [
      { source: '/old', destination: '/new', permanent: true },
      { source: '/loop-a', destination: '/loop-b', permanent: false },
      { source: '/loop-b', destination: '/loop-a', permanent: false },
      { source: '/Team', destination: '/about', permanent: true },
      { source: '/guides/:slug/', destination: '/docs/:slug', permanent: true },
      { source: '/promo', destination: '/sale', permanent: false, has: [{ type: 'query', key: 'code', value: 'SAVE' }] },
      { source: '/blog', destination: '/articles', permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: '/docs/:slug', destination: '/content/:slug' },
      { source: '/api/:path*', destination: 'https://api.example.com/:path*' },
      { source: '/:path*', destination: '/index.html' },
    ];
  },
};`;

const NGINX_CONFIG = `server {
  location = /old { return 301 /new; }
  location = /loop-a { return 301 /loop-b; }
  location = /loop-b { return 301 /loop-a; }
  location = /About { return 301 /team; }
  location = /about/ { return 301 /team-slash; }
  location = /docs/guide { return 301 /help; }
  rewrite ^/blog/(.*)$ /posts/$1 break;
  location /api/ {
    proxy_pass https://api.example.com/;
  }
  location / {
    try_files $uri /index.html;
  }
}`;

async function setTheme(page: Page, target: 'dark' | 'light') {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if ((target === 'dark') !== isDark) {
    await page.getByRole('button', { name: /Switch to (light|dark) mode/i }).first().click();
    await page.waitForFunction(
      (expectDark) => document.documentElement.classList.contains('dark') === expectDark,
      target === 'dark',
    );
  }
}

async function assertThemeCanvasColor(page: Page, theme: 'dark' | 'light') {
  const expected = theme === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)';
  const colors = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
  }));
  expect(colors.body, `body bg in ${theme} mode`).toBe(expected);
  expect(
    colors.html === expected || colors.html === 'rgba(0, 0, 0, 0)',
    `html bg in ${theme} mode got ${colors.html}`,
  ).toBe(true);
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth, `${label}: doc overflow`).toBeLessThanOrEqual(metrics.innerWidth);
}

async function assertNoOverlapInWhySection(section: Locator, label: string) {
  const boxes = await section.evaluate((el) => {
    const items = Array.from(
      el.querySelectorAll('button, [data-result-type-pill], [data-near-match-row] > span'),
    ).filter((node) => {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    const overlaps: Array<{ a: string; b: string }> = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
        const a = items[i].getBoundingClientRect();
        const b = items[j].getBoundingClientRect();
        const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ix > 2 && iy > 2) {
          overlaps.push({
            a: (items[i].textContent ?? '').trim().slice(0, 32),
            b: (items[j].textContent ?? '').trim().slice(0, 32),
          });
        }
      }
    }
    return overlaps;
  });
  expect(boxes, `${label}: overlapping controls in [data-why-section]`).toEqual([]);
}

async function pasteConfig(page: Page, platformLabel: string, config: string, isMobile: boolean) {
  await page.getByRole('navigation', { name: 'Target platform' }).getByRole('button', { name: platformLabel }).click();
  if (isMobile) {
    await page.getByRole('button', { name: /^Editor/i }).click();
  }
  const editor = page.locator('.cm-content').first();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(config);
  if (isMobile) {
    await page.getByRole('button', { name: /^Inspector/i }).click();
  }
}

async function ensureWaterfallVisible(page: Page) {
  const wf = page.locator('[data-why-section]');
  if (await wf.count() === 0) {
    const wfBtn = page.locator('button:has(svg.lucide-list-tree)').first();
    if (await wfBtn.isVisible()) {
      await wfBtn.click();
    }
  }
  await wf.waitFor({ state: 'visible' });
}

async function testUrl(page: Page, url: string) {
  const input = page.getByRole('textbox', { name: 'Test request URL' });
  await input.fill(url);
  await input.press('Enter');
  await ensureWaterfallVisible(page);
}

test.describe('Sprint 1: "Why Did This URL Go Here?" QA Audit', () => {
  test('1. Empty Workbench starts clean on Desktop (Light & Dark)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Open Workbench' }).first().click();

    await assertThemeCanvasColor(page, 'light');
    await expect(page.getByText('0 rules')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trace & Hops' })).toBeVisible();
    await expect(page.getByText('Paste routing rules to start debugging')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'empty-desktop-light');

    await setTheme(page, 'dark');
    await assertThemeCanvasColor(page, 'dark');
    await assertNoHorizontalOverflow(page, 'empty-desktop-dark');
  });

  test('2. All 6 resultTypes & all 7 near-match reasons across 4 platforms', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Open Workbench' }).first().click();

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(msg.text())) {
        errors.push(msg.text());
      }
    });

    const pill = page.locator('[data-result-type-pill]');

    // Netlify: no catch-all for pure Redirect + Passthrough + case/trailing/double/query
    await pasteConfig(page, 'Netlify', NETLIFY_NO_CATCHALL, false);
    await testUrl(page, '/old');
    await expect(pill).toHaveText('Redirect');

    await testUrl(page, '/about');
    await expect(pill).toHaveText('Passthrough');
    await expect(page.locator('[data-near-matches]')).toContainText('case mismatch');
    await expect(page.locator('[data-near-matches]')).toContainText('trailing slash');

    await testUrl(page, 'https://myapp.com/docs//guide');
    await expect(page.locator('[data-near-matches]')).toContainText('double slash');

    await testUrl(page, '/search?q=new');
    await expect(page.locator('[data-near-matches]')).toContainText('query mismatch');

    // Netlify: Rewrite, Proxy, Loop, Catch-all, hash-ignored, shadowed
    await pasteConfig(page, 'Netlify', NETLIFY_ALL_REASONS, false);
    await testUrl(page, '/app/dashboard');
    await expect(pill).toHaveText('Rewrite');

    await testUrl(page, 'https://myapp.com/api/users');
    await expect(pill).toHaveText('Proxy');

    await testUrl(page, '/loop-a');
    await expect(pill).toHaveText('Loop');

    await testUrl(page, '/random/path');
    await expect(pill).toHaveText('Catch-all');
    await expect(page.locator('[data-near-matches]')).toContainText('catch-all only');

    await testUrl(page, 'https://myapp.com/blog/hello#top');
    await expect(page.locator('[data-near-matches]')).toContainText('hash ignored by server');
    await expect(page.locator('[data-near-matches]')).toContainText('shadowed by earlier rule on line');

    // Toggle collapse / expand & matched line jump
    const toggle = page.locator('[data-why-toggle]');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await page.locator('[data-why-matched-line]').click();
    await expect(page.locator('.rt-cm-jump-a, .rt-cm-jump-b').first()).toBeVisible();

    // Expand first near-match row
    const firstRow = page.locator('[data-near-match-row]').first();
    await firstRow.click();
    await expect(firstRow).toHaveAttribute('aria-expanded', 'true');

    // Vercel
    await pasteConfig(
      page,
      'Vercel',
      JSON.stringify({ redirects: [{ source: '/old', destination: '/new', permanent: true }] }),
      false,
    );
    await testUrl(page, '/old');
    await expect(pill).toHaveText('Redirect');

    await pasteConfig(page, 'Vercel', VERCEL_CONFIG, false);
    await testUrl(page, 'https://myapp.com/api/ping');
    await expect(pill).toHaveText('Proxy');
    await testUrl(page, 'https://myapp.com/blog#top');
    await expect(page.locator('[data-near-matches]')).toContainText('hash ignored by server');

    // Next.js
    await pasteConfig(
      page,
      'Next.js',
      `module.exports = { async redirects() { return [{ source: '/old', destination: '/new', permanent: true }]; } };`,
      false,
    );
    await testUrl(page, '/old');
    await expect(pill).toHaveText('Redirect');

    await pasteConfig(page, 'Next.js', NEXTJS_CONFIG, false);
    await testUrl(page, 'https://myapp.com/api/items');
    await expect(pill).toHaveText('Proxy');
    await testUrl(page, '/loop-a');
    await expect(pill).toHaveText('Loop');

    // Nginx
    await pasteConfig(page, 'Nginx', 'server {\n  location = /old { return 301 /new; }\n}', false);
    await testUrl(page, '/old');
    await expect(pill).toHaveText('Redirect');

    await pasteConfig(page, 'Nginx', NGINX_CONFIG, false);
    await testUrl(page, 'https://myapp.com/api/health');
    await expect(pill).toHaveText('Proxy');
    await testUrl(page, '/random');
    await expect(pill).toHaveText('Catch-all');

    expect(errors).toEqual([]);
  });

  for (const vp of [
    { name: 'mobile-360', width: 360, height: 780 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'desktop-1280', width: 1280, height: 800 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      test(`3. Layout, overflow, overlap & theme check [${vp.name} / ${theme}]`, async ({ page }) => {
        const isMobile = vp.width < 768;
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Open Workbench' }).first().click();
        await setTheme(page, theme);
        await assertThemeCanvasColor(page, theme);

        await pasteConfig(page, 'Netlify', NETLIFY_ALL_REASONS, isMobile);
        await testUrl(page, 'https://myapp.com/blog/post#pricing');
        const why = page.locator('[data-why-section]');
        await why.scrollIntoViewIfNeeded();

        await assertNoHorizontalOverflow(page, `${vp.name}-${theme}`);
        await assertNoOverlapInWhySection(why, `${vp.name}-${theme}`);

        await page.locator('[data-near-match-row]').first().click();
        await assertNoHorizontalOverflow(page, `${vp.name}-${theme}-expanded`);
        await assertNoOverlapInWhySection(why, `${vp.name}-${theme}-expanded`);

        await page.screenshot({ path: `e2e/screenshots/sprint1-${vp.name}-${theme}.png` });
      });
    }
  }
});
