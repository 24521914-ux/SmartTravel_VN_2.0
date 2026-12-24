import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadP02Secrets } from './p02-secrets.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const secrets = loadP02Secrets();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const browserErrors = [];
page.on('pageerror', e => browserErrors.push(e.message));
page.on('requestfailed', request => console.error('Browser request failed:', new URL(request.url()).pathname, request.failure()?.errorText));
page.on('response', response => { if(response.status()>=400)console.error('Browser HTTP:',response.status(),new URL(response.url()).pathname); });
const waitIdle = async () => {
  await page.waitForFunction(() => !document.querySelector('.travel-status')?.textContent?.includes('Đang xử lý'), { timeout: 30_000 });
  const alert = page.locator('[role=alert]');
  const error = await alert.count() ? await alert.textContent() : '';
  assert.equal(error, '', error);
};
async function navigate(name) {
  if (name === 'Thông báo') {
    await page.getByRole('banner').getByRole('button', { name: 'Thông báo', exact: true }).click();
    await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
    await waitIdle();
    return;
  }
  const primaryNames = new Set(['Khám phá', 'Gợi ý', 'Chuyến đi', 'Bộ sưu tập']);
  if (primaryNames.has(name)) {
    const button = page.locator('header nav').getByRole('button', { name, exact: true });
    if (await button.isVisible()) await button.click();
    else {
      await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
      await page.locator('#mobile-navigation-sheet').getByRole('button', { name, exact: true }).click();
    }
  } else {
    const avatar = page.getByTestId('header-avatar-menu');
    if (await avatar.isVisible()) {
      await avatar.click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    } else if (name === 'Tài khoản') {
      await page.getByRole('banner').getByRole('button', { name: 'Đăng nhập tài khoản', exact: true }).click();
    } else {
      await page.getByRole('contentinfo').getByRole('button', { name, exact: true }).click();
    }
  }
  if (name === 'Tài khoản') await page.locator('.account-panel-container').waitFor();
  else if (name !== 'Khám phá') await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
  await waitIdle();
}
try {
  await page.goto(`${process.env.P02_FRONTEND_URL ?? 'http://127.0.0.1:5173'}/kham-pha`);
  await waitIdle();
  await navigate('Tài khoản');
  await page.getByLabel('Email', { exact: true }).first().fill(process.env.P02_USER_EMAIL ?? 'fixture-u1@example.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.P02_USER_PASSWORD ?? secrets.IDENTITY_FIXTURE_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByTestId('header-avatar-menu').waitFor();
  await waitIdle();
  await navigate('Khám phá');
  await page.getByRole('button', { name: 'Xem chi tiết', exact: true }).first().click();
  await waitIdle();
  await page.getByRole('heading', { name: 'Đánh giá', exact: true }).waitFor();
  await page.getByRole('button', { name: /^(Lưu yêu thích|Đã lưu yêu thích)$/ }).click(); await waitIdle();
  await navigate('Gợi ý');
  await page.locator('#rec-results [data-place-id]').first().waitFor({ timeout: 20_000 });
  await navigate('Bộ sưu tập');
  const suffix = Date.now();
  await page.getByRole('button', { name: 'Tạo bộ sưu tập', exact: true }).first().click();
  const createColDialog = page.getByRole('dialog');
  await createColDialog.getByLabel('Tên bộ sưu tập', { exact: true }).fill(`Browser smoke ${suffix}`);
  await createColDialog.getByRole('button', { name: 'Tạo bộ sưu tập', exact: true }).click();
  await createColDialog.waitFor({ state: 'hidden' });
  await waitIdle();
  await page.getByRole('heading', { name: `Browser smoke ${suffix}`, exact: true }).waitFor();
  await navigate('Chuyến đi');
  await page.getByRole('button', { name: 'Tạo chuyến đi', exact: true }).first().click();
  const createTripDialog = page.getByRole('dialog');
  await createTripDialog.getByLabel('Tên chuyến đi', { exact: true }).fill(`Browser journey ${suffix}`);
  await createTripDialog.getByLabel('Ngày bắt đầu', { exact: true }).fill('2026-12-01');
  await createTripDialog.getByLabel('Ngày kết thúc', { exact: true }).fill('2026-12-02');
  await createTripDialog.getByLabel('Ngân sách cả chuyến (VND)', { exact: true }).fill('2000000');
  await createTripDialog.getByRole('button', { name: 'Tạo chuyến đi', exact: true }).click();
  await createTripDialog.waitFor({ state: 'hidden' });
  await waitIdle();
  await page.getByRole('heading', { name: `Browser journey ${suffix}`, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Tạo ngày đầu tiên', exact: true }).click(); await waitIdle();
  await page.getByRole('button', { name: /Ngày 1.*01\/12/ }).waitFor();
  await page.getByTestId('trip-add-place-cta').click();
  const addPlaceSheet = page.getByRole('dialog');
  await addPlaceSheet.getByRole('button', { name: 'Thêm', exact: true }).first().click(); await waitIdle();
  await page.keyboard.press('Escape');
  await addPlaceSheet.waitFor({ state: 'hidden' });
  await page.getByTestId('trip-timeline-item').first().waitFor();
  await page.getByTestId('trip-timeline-item').first().getByRole('button', { name: /^Chi tiết / }).click();
  const stopSheet = page.getByRole('dialog');
  await stopSheet.getByRole('button', { name: 'Khóa điểm dừng', exact: true }).click(); await waitIdle();
  await stopSheet.getByRole('button', { name: 'Mở khóa điểm dừng', exact: true }).click(); await waitIdle();
  await page.keyboard.press('Escape');
  await stopSheet.waitFor({ state: 'hidden' });
  await navigate('Thông báo'); await navigate('Tài khoản');
  await page.getByRole('tab', { name: 'Hồ sơ cá nhân', exact: true }).click();
  await page.getByLabel('Tên hiển thị', { exact: true }).fill('Integration browser traveler');
  await page.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click(); await waitIdle();
  await page.getByRole('tab', { name: 'Sở thích & Quyền riêng tư', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu sở thích', exact: true }).click(); await waitIdle();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile viewport must not overflow');
  const output = resolve(root, '../backend/infra/.local/p02/frontend-browser'); mkdirSync(output, { recursive: true });
  await page.screenshot({ path: resolve(output, 'mobile-account.png'), fullPage: true });
  { await page.getByTestId('header-avatar-menu').click(); await page.getByRole('menuitem', { name: 'Đăng xuất', exact: true }).click(); }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('banner').getByRole('button', { name: 'Đăng nhập tài khoản', exact: true }).waitFor();
  assert.deepEqual(browserErrors, []);
  console.log('PASS real browser: login, catalog detail/favorite, recommendation ranking, collection/trip/day/item creation, item lock/unlock, notifications, profile/preferences, mobile overflow, logout');
} catch (e) { console.error(`FAIL browser smoke: ${e.message}`); process.exitCode = 1; }
finally { await browser.close(); }
