import { expect, test, type Page } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:4173';

const VIEWPORTS = [
  { name: 'android-360x780', width: 360, height: 780, modes: ['light', 'dark'] as const },
  { name: 'iphone15-390x844', width: 390, height: 844, modes: ['light', 'dark'] as const },
  { name: 'desktop-1280x800', width: 1280, height: 800, modes: ['light', 'dark'] as const },
  { name: 'desktop-1440x900', width: 1440, height: 900, modes: ['light', 'dark'] as const },
];

const EXPECTED_ASSETS = [
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/og-image.png',
  '/manifest.webmanifest',
];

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
    clientWidth: document.documentElement.clientWidth,
    rootScrollWidth: document.getElementById('root')?.scrollWidth ?? 0,
    rootClientWidth: document.getElementById('root')?.clientWidth ?? 0,
  }));
  expect(metrics.scrollWidth, `${label}: doc overflow`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.rootScrollWidth, `${label}: root overflow`).toBeLessThanOrEqual(
    metrics.rootClientWidth + 1,
  );
}

async function attachErrorCollectors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const localHttpErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!/fonts\.googleapis\.com|fonts\.gstatic\.com|ERR_BLOCKED_BY_ORB|ERR_TUNNEL/i.test(text)) {
        consoleErrors.push(text);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400 && res.url().startsWith(BASE_URL)) {
      localHttpErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return { consoleErrors, pageErrors, localHttpErrors };
}

test.describe('RouteTrace v2 Real-User QA Audit', () => {
  test('1. Upgraded icons, manifest, v2 font metadata & HTTP 200', async ({ page, request }) => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    const headMeta = await page.evaluate(() => {
      const g = (sel: string) =>
        document.querySelector(sel)?.getAttribute('content') ??
        document.querySelector(sel)?.getAttribute('href') ??
        null;
      const fonts = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(
        (l) => l.getAttribute('href') ?? '',
      );
      return {
        hasDarkClass: document.documentElement.classList.contains('dark'),
        canonical: g('link[rel="canonical"]'),
        ogImage: g('meta[property="og:image"]'),
        twCard: g('meta[name="twitter:card"]'),
        hasPlusJakarta: fonts.some((h) => /Plus\+Jakarta\+Sans/i.test(h)),
        hasInstrumentSerif: fonts.some((h) => /Instrument\+Serif/i.test(h)),
        hasJetBrains: fonts.some((h) => /JetBrains\+Mono/i.test(h)),
      };
    });

    expect(headMeta.hasDarkClass).toBe(false);
    expect(headMeta.canonical).toContain('routetrace');
    expect(headMeta.ogImage).toContain('/og-image.png');
    expect(headMeta.twCard).toBe('summary_large_image');
    expect(headMeta.hasPlusJakarta).toBe(true);
    expect(headMeta.hasInstrumentSerif).toBe(true);
    expect(headMeta.hasJetBrains).toBe(true);

    for (const path of EXPECTED_ASSETS) {
      const res = await request.get(`${BASE_URL}${path}`);
      expect(res.status(), path).toBe(200);
    }
  });

  for (const vp of VIEWPORTS) {
    for (const mode of vp.modes) {
      test(`2. v2 Intro, Scrollytelling Acts I-IV, FAQ, Empty Workbench & Samples [${vp.name} / ${mode}]`, async ({
        browser,
      }) => {
        const isMobile = vp.width < 768;
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
        });
        const page = await context.newPage();
        const errors = await attachErrorCollectors(page);

        await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => localStorage.clear());
        await page.reload({ waitUntil: 'domcontentloaded' });

        await setTheme(page, mode);
        await assertThemeCanvasColor(page, mode);
        await assertNoHorizontalOverflow(page, `intro-${vp.name}-${mode}`);

        // v2 typography & Option A warm orange hero/CTA cards
        const introAudit = await page.evaluate(() => {
          const serifEl = document.querySelector('.rt-serif-accent');
          const heroCards = Array.from(document.querySelectorAll('.rt-hero-gradient'));
          const rootCss = getComputedStyle(document.documentElement);
          return {
            hasJakartaVar: /Plus Jakarta Sans/i.test(rootCss.getPropertyValue('--font-sans')),
            hasSerifVar: /Instrument Serif/i.test(rootCss.getPropertyValue('--font-serif-accent')),
            serifItalic: serifEl ? getComputedStyle(serifEl).fontStyle === 'italic' : false,
            heroCardCount: heroCards.length,
            hasGradient: heroCards.length > 0 && /gradient/i.test(getComputedStyle(heroCards[0]).backgroundImage),
          };
        });
        expect(introAudit.hasJakartaVar).toBe(true);
        expect(introAudit.hasSerifVar).toBe(true);
        expect(introAudit.serifItalic).toBe(true);
        expect(introAudit.heroCardCount).toBe(2);
        expect(introAudit.hasGradient).toBe(true);
        await page.screenshot({ path: `e2e/screenshots/v2-intro-hero-${vp.name}-${mode}.png` });

        // Scrollytelling Acts I-IV
        const howSection = page.locator('#how-it-works');
        await howSection.scrollIntoViewIfNeeded();
        if (isMobile) {
          const actBtns = howSection.getByRole('button', { name: /Act (I|II|III|IV)\b/ });
          for (let i = 0; i < 4; i++) {
            await actBtns.nth(i).click();
            await page.waitForTimeout(600);
            await expect(howSection).toContainText(`${i + 1}/4`);
          }
        } else {
          const actItems = howSection.locator('[data-act-index]');
          for (let i = 0; i < 4; i++) {
            await actItems.nth(i).click();
            await page.waitForTimeout(600);
            await expect(howSection).toContainText(`${i + 1}/4`);
          }
        }

        // FAQ accordion (item 0 starts open -> collapse, then expand item 1)
        const faq = page.locator('#faq');
        await faq.scrollIntoViewIfNeeded();
        await expect(faq).toContainText('100% client-side in your browser');
        await faq.getByRole('button', { name: /Does RouteTrace ever upload/i }).click();
        await expect(faq).not.toContainText('100% client-side in your browser');
        await faq.getByRole('button', { name: /Which hosting platforms/i }).click();
        await expect(faq).toContainText('beforeFiles/afterFiles/fallback');

        // Skip demo -> empty Workbench
        await howSection.scrollIntoViewIfNeeded();
        await page.getByRole('button', { name: /Skip demo/i }).click();
        await assertThemeCanvasColor(page, mode);
        await assertNoHorizontalOverflow(page, `empty-${vp.name}-${mode}`);
        await expect(page.getByLabel('Test request URL')).toHaveValue('');
        await expect(page.getByText('Paste routing rules to start debugging')).toBeVisible();
        await page.screenshot({ path: `e2e/screenshots/v2-empty-workbench-${vp.name}-${mode}.png` });

        // Samples portal overlap check
        await page.getByRole('button', { name: /Samples/i }).click();
        const dialog = page.locator('[data-samples-dialog]');
        await expect(dialog).toBeVisible();
        await page.waitForTimeout(240);

        const overlapReport = await page.evaluate(() => {
          const dlgEl = document.querySelector('[data-samples-dialog]');
          if (!dlgEl) return { ok: false, issues: ['missing [data-samples-dialog]'] };
          const dlgRect = dlgEl.getBoundingClientRect();
          const issues: string[] = [];
          for (const el of Array.from(dlgEl.querySelectorAll('span, p, button'))) {
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            if (r.bottom < Math.max(dlgRect.top, 0) + 1 || r.top > Math.min(dlgRect.bottom, window.innerHeight) - 1) {
              continue;
            }
            const cx = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
            const cy = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
            const hit = document.elementFromPoint(cx, cy);
            if (!hit || !dlgEl.contains(hit)) {
              issues.push(`hit miss "${(el.textContent ?? '').trim().slice(0, 20)}"`);
            }
          }
          const txt = (dlgEl as HTMLElement).innerText;
          if (!/sample configs/i.test(txt) || !/5\s*presets/i.test(txt)) {
            issues.push('Missing SAMPLE CONFIGS / 5 presets header');
          }
          return { ok: issues.length === 0, issues };
        });
        expect(overlapReport.ok, JSON.stringify(overlapReport)).toBe(true);
        await page.screenshot({ path: `e2e/screenshots/v2-samples-open-${vp.name}-${mode}.png` });

        // Close on Escape + Backdrop
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await page.getByRole('button', { name: /Samples/i }).click();
        await expect(dialog).toBeVisible();
        await page.mouse.click(12, isMobile ? 12 : Math.round(vp.height / 2));
        await expect(dialog).toBeHidden();

        // Logo returns to Intro
        await page.getByRole('button', { name: /Return to RouteTrace intro page/i }).click();
        await expect(page.getByRole('button', { name: /Open Workbench/i }).first()).toBeVisible();

        expect(errors.consoleErrors).toEqual([]);
        expect(errors.pageErrors).toEqual([]);
        expect(errors.localHttpErrors).toEqual([]);
        await context.close();
      });
    }
  }

  test('3. Mobile GET bar, Phase 0 badges, warning pill wrapping & 3R+1RW=4', async ({ browser }) => {
    for (const [width, height, name] of [
      [360, 780, 'android-360x780'],
      [390, 844, 'iphone15-390x844'],
    ] as const) {
      const ctx = await browser.newContext({ viewport: { width, height } });
      const page = await ctx.newPage();
      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: /Try Sample Config/i }).click();

      await page
        .getByLabel('Test request URL')
        .fill('myapp.com/some/deep/unmatched/page/with/long/path?ref=qa&tab=1#section-heading');
      await expect(page.getByText('Catch-all only')).toBeVisible();
      await expect(page.locator('[data-url-warnings]')).toBeVisible();

      const warnOverflow = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-url-warnings] span')).filter(
          (s) => s.scrollWidth > s.clientWidth + 1,
        ).length,
      );
      expect(warnOverflow, `${name}: warning pill text overflow`).toBe(0);

      const tryDelta = await page.evaluate(() => {
        const chips = Array.from(document.querySelectorAll('[data-try-row] button'));
        const tops = chips.map((c) => c.getBoundingClientRect().top);
        return tops.length ? Math.max(...tops) - Math.min(...tops) : 999;
      });
      expect(tryDelta, `${name}: Try row wrap delta`).toBeLessThanOrEqual(4);

      await page.getByRole('button', { name: /3-hop chain/i }).click();
      await expect(page.getByText(/3R\s*\+\s*1RW\s*=\s*4/)).toBeVisible();
      await ctx.close();
    }
  });

  test('4. Diagnostics jump flash, Translator fidelity & #share= tab/target + stale hash clearing', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Try Sample Config/i }).click();

    // Diagnostics jump flash
    await page.getByRole('button', { name: /Diagnostics/i }).click();
    await page.locator('[role="button"]').filter({ hasText: /Line \d+/ }).first().click();
    await expect(page.locator('.cm-line[class*="rt-cm-jump"]')).toHaveCount(1);

    // Nginx -> Netlify Translator
    await page.getByRole('button', { name: /Samples/i }).click();
    await page.getByRole('menuitem', { name: /Nginx Rewrite Traps/i }).click();
    await page.getByRole('button', { name: /Translator/i }).click();
    await expect(page.getByText('/:splat').first()).toBeVisible();

    // Next.js -> Netlify Translator (200! + beforeFiles)
    await page.getByRole('button', { name: /Samples/i }).click();
    await page.getByRole('menuitem', { name: /Next\.js Redirect Loop/i }).click();
    await expect(page.locator('body')).toContainText('200!');
    await expect(page.locator('body')).toContainText(/beforeFiles/i);

    // Switch target to Vercel & Share
    await page.locator('button', { hasText: 'Vercel' }).last().click();
    await page.getByRole('button', { name: /Share/i }).click();
    await page.waitForFunction(() => window.location.hash.includes('#share='));
    const shareUrl = await page.evaluate(() => window.location.href);

    // Stale #share= hash clears on edit
    await page.getByLabel('Test request URL').fill('https://myapp.com/edited-after-share');
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    await ctx.close();

    // Fresh mobile context skips Intro and restores tab='translator' + translatorTarget='vercel'
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mpage = await mctx.newPage();
    await mpage.goto(shareUrl, { waitUntil: 'domcontentloaded' });
    await expect(mpage.getByRole('button', { name: /Open Workbench/i })).toBeHidden();
    await expect(mpage.locator('body')).toContainText('vercel.json');
    await mpage.getByLabel('Test request URL').fill('https://myapp.com/mobile-edit');
    expect(await mpage.evaluate(() => window.location.hash)).toBe('');
    await mctx.close();
  });
});
