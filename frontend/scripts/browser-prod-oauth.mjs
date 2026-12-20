import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

/**
 * Layer 4 browser probe for F-44 (production or local frontend):
 * - Verifies Cross-Origin-Opener-Policy header when COOP_REQUIRED=true (production Cloudflare Pages).
 * - Verifies GET /api/identity/api/v1/auth/policy is consumed cleanly by /tai-khoan.
 * - When Google is enabled in runtime policy, opens GoogleSignInDialog and checks official GIS button iframe renders
 *   without origin_mismatch or page errors across 375/768/1440px viewports.
 */
const origin = (process.env.PROD_SITE_URL ?? process.env.P02_FRONTEND_URL ?? 'https://smarttravel-vn.pages.dev').replace(/\/$/, '');
const requireCoop = (process.env.COOP_REQUIRED ?? 'true').toLowerCase() === 'true';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.setDefaultTimeout(25000);
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', err => pageErrors.push(err.message));
page.on('console', msg => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

try {
  const policyPromise = page.waitForResponse(
    r => r.url().includes('/api/identity/api/v1/auth/policy') && r.request().method() === 'GET',
  );
  const navResp = await page.goto(`${origin}/tai-khoan`, { waitUntil: 'domcontentloaded' });
  assert.ok(navResp && navResp.status() === 200, `GET /tai-khoan expected 200, got ${navResp?.status()}`);
  if (requireCoop) {
    const coop = (navResp.headers()['cross-origin-opener-policy'] ?? '').trim().toLowerCase();
    assert.equal(coop, 'same-origin-allow-popups', `Unexpected COOP header: ${coop}`);
  }

  const policyResp = await policyPromise;
  assert.equal(policyResp.status(), 200, 'GET /auth/policy must return 200');
  const policy = await policyResp.json();
  const googleEnabled = Boolean(policy?.social_providers?.google?.enabled);

  // Responsive check across 375, 768, 1440
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    assert.ok(fits, `Horizontal overflow detected at viewport ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 960 });

  if (googleEnabled) {
    const trigger = page.locator('.auth-google-dialog-trigger');
    await trigger.waitFor();
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const bodyText = await dialog.textContent();
    assert.ok(!bodyText?.includes('Chưa cấu hình VITE_GOOGLE_CLIENT_ID'), 'Google dialog must not report missing config when runtime policy has Google enabled');
    const iframe = dialog.locator('iframe[src*="accounts.google.com/gsi/button"]');
    await iframe.waitFor({ timeout: 15000 });
    const box = await iframe.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, 'Google GIS button iframe must render with non-zero dimensions');
  }

  const gsiOriginMismatch = consoleErrors.filter(e => /origin_mismatch|GSI_LOGGER/i.test(e));
  assert.deepEqual(gsiOriginMismatch, [], `Google GIS console errors: ${gsiOriginMismatch.join('; ')}`);
  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);

  console.log(JSON.stringify({
    suite: 'browser-prod-oauth',
    status: 'PASS',
    origin,
    google_enabled: googleEnabled,
    facebook_enabled: Boolean(policy?.social_providers?.facebook?.enabled),
    coop_verified: requireCoop,
    viewports_checked: [375, 768, 1440],
    page_errors: 0,
  }, null, 2));
} finally {
  await browser.close();
}
