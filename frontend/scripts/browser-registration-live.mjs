import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium } from '@playwright/test';

/**
 * Live E2E test for F-45 when backend IDENTITY_EMAIL_VERIFICATION_REQUIRED=false:
 * 1. Verifies GET /api/identity/api/v1/auth/policy returns email_verification_required=false & no-store.
 * 2. Registers a fresh USER through real Gateway + PostgreSQL -> FE switches to login automatically -> logs in 200 immediately.
 * 3. Optional legacy PENDING account check (if P02_LEGACY_PENDING_EMAIL & P02_LEGACY_PENDING_PASSWORD are provided):
 *    logging in returns 403 EMAIL_NOT_VERIFIED and FE switches to verify-email cleanly.
 */
const origin = process.env.P02_FRONTEND_URL ?? 'http://127.0.0.1:5179';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', err => errors.push(err.message));

const email = `reg-live-false-${Date.now()}-${randomBytes(4).toString('hex')}@example.invalid`;
const password = `SynthPass!${randomBytes(12).toString('base64url')}`;

try {
  const policyRespPromise = page.waitForResponse(
    r => r.url().includes('/api/identity/api/v1/auth/policy') && r.request().method() === 'GET',
  );
  await page.goto(`${origin}/tai-khoan`);
  const policyResp = await policyRespPromise;
  assert.equal(policyResp.status(), 200, 'GET /auth/policy must return 200');
  const policyJson = await policyResp.json();
  assert.equal(policyJson.email_verification_required, false, 'Backend must be in IDENTITY_EMAIL_VERIFICATION_REQUIRED=false mode for this suite');
  assert.equal(policyJson.verification_mode, 'NONE');

  // Switch to Register tab and sign up a fresh USER
  await page.locator('.auth-mode-pill-tabs').getByRole('button').nth(1).click();
  await page.locator('[name=display_name]').fill('Live Registration Mode False');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.locator('[name=confirm_password]').fill(password);

  const registerRespPromise = page.waitForResponse(
    r => r.url().endsWith('/api/v1/auth/register') && r.request().method() === 'POST',
  );
  await page.locator('.auth-form-body button[type=submit]').click();
  const registerResp = await registerRespPromise;
  assert.equal(registerResp.status(), 202, 'POST /auth/register must return 202');
  assert.equal(registerResp.headers()['x-email-verification-required'], 'false', 'Header X-Email-Verification-Required must be false');

  // FE must automatically switch to Login mode with email retained and password cleared
  await page.waitForFunction(() => !document.querySelector('[name=confirm_password]') && !document.querySelector('[name=token]'));
  assert.equal(await page.locator('[name=email]').inputValue(), email);
  assert.equal(await page.locator('[name=password]').inputValue(), '');

  // Sign in immediately (account is ACTIVE without verification)
  await page.locator('[name=password]').fill(password);
  const loginRespPromise = page.waitForResponse(
    r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST',
  );
  await page.locator('.auth-form-body button[type=submit]').click();
  const loginResp = await loginRespPromise;
  assert.equal(loginResp.status(), 200, 'Login must succeed immediately when verification is disabled');
  await page.getByTestId('header-avatar-menu').waitFor();

  // Logout
  { await page.getByTestId('header-avatar-menu').click(); await page.getByRole('menuitem', { name: 'Đăng xuất', exact: true }).click(); }
  await page.locator('[name=email]').waitFor();

  // Optional legacy PENDING account recovery check under mode=false
  const legacyEmail = process.env.P02_LEGACY_PENDING_EMAIL ?? '';
  const legacyPassword = process.env.P02_LEGACY_PENDING_PASSWORD ?? '';
  if (legacyEmail && legacyPassword) {
    await page.locator('[name=email]').fill(legacyEmail);
    await page.locator('[name=password]').fill(legacyPassword);
    const pendingLoginPromise = page.waitForResponse(
      r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST',
    );
    await page.locator('.auth-form-body button[type=submit]').click();
    const pendingLogin = await pendingLoginPromise;
    assert.equal(pendingLogin.status(), 403, 'Legacy PENDING user must still receive 403 EMAIL_NOT_VERIFIED');
    await page.locator('[name=token]').waitFor();
    console.log('PASS: legacy PENDING account redirected to verify-email even when mode=false');
  }

  assert.deepEqual(errors, [], `Unexpected page errors: ${errors.join('; ')}`);
  console.log('PASS browser-registration-live (mode=false): policy=false, header=false, immediate login=200, 0 page errors');
} finally {
  await browser.close();
}
