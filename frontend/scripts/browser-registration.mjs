import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const frontendUrl = process.env.P02_FRONTEND_URL ?? 'http://127.0.0.1:5179';
const browser = await chromium.launch();

try {
  // Scenario 1: NOT_REQUIRED (header + policy false) -> switches to login, retains email, clears password
  {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let registrations = 0;
    let signIns = 0;
    await page.route('**/api/v1/auth/policy', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({
          email_verification_required: false,
          verification_mode: 'NONE',
          resend_cooldown_seconds: 60,
          mfa_supported: false,
          social_providers: { google: { enabled: false, client_id: null }, facebook: { enabled: false, app_id: null } },
        }),
      });
    });
    await page.route('**/api/v1/auth/register', async route => {
      registrations++;
      assert.equal(route.request().postDataJSON().email, 'registration@example.invalid');
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        headers: { 'X-Email-Verification-Required': 'false' },
        body: JSON.stringify({ status: 'ACCEPTED', request_id: crypto.randomUUID(), version: 1 }),
      });
    });
    await page.route('**/api/v1/auth/login', async route => {
      signIns++;
      assert.deepEqual(route.request().postDataJSON(), { email: 'registration@example.invalid', password: 'synthetic-password-123' });
      await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'UNAUTHORIZED', message: 'Synthetic response' }) });
    });
    await page.goto(`${frontendUrl}/tai-khoan`);
    await page.locator('.auth-mode-pill-tabs').getByRole('button').nth(1).click();
    await page.locator('[name=display_name]').fill('Registration test');
    await page.locator('[name=email]').fill('registration@example.invalid');
    await page.locator('[name=password]').fill('synthetic-password-123');
    await page.locator('[name=confirm_password]').fill('synthetic-password-123');
    await page.locator('.auth-form-body button[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('[name=confirm_password]'));
    assert.equal(await page.locator('[name=email]').inputValue(), 'registration@example.invalid');
    assert.equal(await page.locator('[name=password]').inputValue(), '');
    assert.equal(await page.locator('[name=password]').getAttribute('type'), 'password');
    assert.equal(signIns, 0, 'Registration must not log in automatically');
    await page.locator('[name=password]').fill('synthetic-password-123');
    const response = page.waitForResponse(r => r.url().endsWith('/auth/login'));
    await page.locator('.auth-form-body button[type=submit]').click();
    await response;
    assert.equal(registrations, 1);
    assert.equal(signIns, 1);
    assert.deepEqual(errors, []);
    await page.close();
  }

  // Scenario 2: REQUIRED on the exact same FE build (header wins even if policy said false) -> opens verify-email
  {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/v1/auth/policy', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({
          email_verification_required: false,
          verification_mode: 'NONE',
          resend_cooldown_seconds: 60,
          mfa_supported: false,
          social_providers: { google: { enabled: false, client_id: null }, facebook: { enabled: false, app_id: null } },
        }),
      });
    });
    await page.route('**/api/v1/auth/register', async route => {
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        headers: { 'X-Email-Verification-Required': 'true' },
        body: JSON.stringify({ status: 'ACCEPTED', request_id: crypto.randomUUID(), version: 1 }),
      });
    });
    await page.goto(`${frontendUrl}/tai-khoan`);
    await page.locator('.auth-mode-pill-tabs').getByRole('button').nth(1).click();
    await page.locator('[name=display_name]').fill('Required Mode Test');
    await page.locator('[name=email]').fill('required-mode@example.invalid');
    await page.locator('[name=password]').fill('synthetic-password-123');
    await page.locator('[name=confirm_password]').fill('synthetic-password-123');
    await page.locator('.auth-form-body button[type=submit]').click();
    await page.locator('[name=token]').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
  }

  // Scenario 3: UNKNOWN (policy unavailable + missing register header) -> neutral panel with 3 explicit actions
  {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/v1/auth/policy', async route => {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'UNAVAILABLE', message: 'Policy down' }) });
    });
    await page.route('**/api/v1/auth/register', async route => {
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ACCEPTED', request_id: crypto.randomUUID(), version: 1 }),
      });
    });
    await page.goto(`${frontendUrl}/tai-khoan`);
    await page.locator('.auth-mode-pill-tabs').getByRole('button').nth(1).click();
    await page.locator('[name=display_name]').fill('Unknown Policy Test');
    await page.locator('[name=email]').fill('unknown-policy@example.invalid');
    await page.locator('[name=password]').fill('synthetic-password-123');
    await page.locator('[name=confirm_password]').fill('synthetic-password-123');
    await page.locator('.auth-form-body button[type=submit]').click();
    const panel = page.getByTestId('auth-policy-unknown-panel');
    await panel.waitFor();
    const panelText = await panel.textContent();
    assert.ok(panelText && panelText.includes('chưa xác định được'), 'UNKNOWN state must display neutral guidance');
    await panel.getByRole('button', { name: /Thử đăng nhập/ }).click();
    await page.waitForFunction(() => !document.querySelector('[name=confirm_password]'));
    assert.deepEqual(errors, []);
    await page.close();
  }

  console.log('PASS: single FE build handles NOT_REQUIRED, REQUIRED (header override), and UNKNOWN registration policies (3/3 stub scenarios).');
} finally {
  await browser.close();
}
