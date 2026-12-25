import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadP02Secrets } from './p02-secrets.mjs';

const base = process.env.P02_FRONTEND_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../backend/infra/.local/p03/trip-timeline/', import.meta.url);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
let tripId, token, checks = 0;
const mark = label => { checks++; console.log(`PASS timeline browser: ${label}`); };
const button = name => page.getByRole('button', { name, exact: true });
async function api(path, method = 'GET', body, expected = 200) {
  let version;
  if (tripId && method !== 'GET') version = (await api(`/trips/${tripId}`)).version;
  const response = await context.request.fetch(`${base}/api/trip/api/v1${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(version ? { 'If-Match': `"${version}"` } : {}) }, data: body,
  });
  assert.equal(response.status(), expected, `${method} ${path.replace(/[a-f0-9-]{36}/g, '{id}')}`);
  return expected === 204 ? null : response.json();
}
async function confirmed(method, path, trigger, expected = 200) {
  const response = page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === path);
  await trigger();
  const result = await response; assert.equal(result.status(), expected);
  return expected === 204 ? null : result.json();
}
try {
  const login = await context.request.post(`${base}/api/identity/api/v1/auth/login`, { data: {
    email: 'fixture-u1@example.invalid', password: loadP02Secrets().IDENTITY_FIXTURE_PASSWORD,
  } });
  assert.equal(login.status(), 200);
  const pair = await login.json(); token = pair.access_token;
  await context.addInitScript(pair => localStorage.setItem('smarttravel.auth', JSON.stringify(pair)), pair);
  await page.goto(`${base}/chuyen-di`);
  const name = `Timeline browser ${randomUUID()}`;
  await page.getByTestId('trip-create-cta').click();
  await page.locator('#trip-create-name').fill(name);
  await page.locator('#trip-create-start').fill('2026-12-01');
  await page.locator('#trip-create-end').fill('2026-12-04');
  const destinationPicker = page.locator('#trip-create-dest');
  await destinationPicker.click();
  const initialOption = page.getByRole('option').nth(1);
  await expect(initialOption).toBeVisible();
  const initialDestinationLabel = (await initialOption.innerText()).trim();
  await initialOption.click();
  const created = await confirmed('POST', '/api/trip/api/v1/me/trips', () => page.getByTestId('trip-create-submit').click(), 201);
  tripId = created.trip_id;
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  await expect(page.getByTestId('trip-save-status')).toHaveText(/Đã lưu/);
  assert.ok(initialDestinationLabel.length > 0);
  assert.equal(await page.locator('#trip-create-name').count(), 0, 'Creation dialog must close once workspace opens');
  mark('create opens workspace and removes unrelated creation form');
  const root = `/api/trip/api/v1/trips/${tripId}`;
  const days = (await api(`/trips/${tripId}/days`)).items;
  assert.equal(days.length, 4, 'POST /me/trips must auto-create 4 days');
  const day = days[0];
  const itemsPath = `${root}/days/${day.day_id}/items`;
  await page.getByTestId('trip-settings-button').click();
  await page.locator('#trip-settings-budget').fill('1800000');
  const revised = await confirmed('PATCH', root, () => button('Áp dụng thay đổi').click());
  assert.equal(revised.budget, 1800000);
  await confirmed('PATCH', root, () => page.getByTestId('trip-extend-day-cta').click());
  await expect(page.getByRole('tab')).toHaveCount(5);
  await page.getByRole('button', { name: 'Tùy chọn ngày', exact: true }).click();
  assert.equal(await page.getByRole('menuitem', { name: 'Đổi ngày tham quan' }).count(), 0);
  await page.getByRole('menuitem', { name: 'Xóa hết địa điểm trong ngày', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /Ngày 1.*01\/12/ }).click();
  mark('auto-created days, settings button, extend day, and removal of change-day-date');
  await page.getByTestId('trip-add-place-cta').click();
  for (let index = 0; index < 3; index++) {
    await confirmed('POST', itemsPath, () => button('Thêm').and(page.locator(':enabled')).first().click(), 201);
  }
  await page.keyboard.press('Escape');
  const items = page.getByTestId('trip-timeline-item');
  await expect(items).toHaveCount(3);
  await expect(page.getByTestId('travel-leg')).toHaveCount(2);
  mark('add three real Catalog places; two automatic integrated legs without transfer forms');
  const openStopSheet = async index => {
    await items.nth(index).getByRole('button', { name: /^Chi tiết / }).click();
    const sheet = page.getByRole('dialog');
    await sheet.waitFor({ state: 'visible' });
    return sheet;
  };
  const closeStopSheet = async sheet => {
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
  };
  let sheet = await openStopSheet(1);
  const invalidDuration = sheet.getByLabel(/^Thời lượng dự kiến/);
  await invalidDuration.fill('1.5'); await invalidDuration.blur();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await closeStopSheet(sheet);
  await expect(page.getByTestId('trip-save-status')).toHaveText(/Chưa lưu|Thay đổi đang chờ lưu/);
  sheet = await openStopSheet(0);
  const independentNote = sheet.getByLabel(/^Ghi chú điểm dừng/);
  await independentNote.fill('Independent editor save'); await independentNote.blur();
  await expect(page.getByTestId('trip-save-status')).toHaveText(/Chưa lưu|Thay đổi đang chờ lưu/);
  await closeStopSheet(sheet);
  sheet = await openStopSheet(1);
  await sheet.getByLabel(/^Thời lượng dự kiến/).fill('120');
  await sheet.getByLabel(/^Thời lượng dự kiến/).blur();
  await expect(page.getByTestId('trip-save-status')).toHaveText(/Đã lưu/);
  await closeStopSheet(sheet);
  mark('invalid editor draft keeps warning active while another editor saves');
  const originalOrder = await items.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-item-id')));
  await items.first().getByRole('button', { name: /^Đưa .+ xuống$/ }).focus();
  await confirmed('PUT', `${itemsPath}/order`, () => page.keyboard.press('Enter'));
  await expect(items.first()).toHaveAttribute('data-item-id', originalOrder[1]);
  await confirmed('PUT', `${itemsPath}/order`, () => items.nth(1).getByRole('button', { name: /^Đưa .+ lên$/ }).click());
  await expect(items.first()).toHaveAttribute('data-item-id', originalOrder[0]);
  await expect(page.locator('.tp-map-marker')).toHaveCount(3);
  mark('keyboard reorder persists timeline order and synchronizes numbered map markers');
  const first = items.first(), firstId = await first.getAttribute('data-item-id');
  sheet = await openStopSheet(0);
  const note = sheet.getByLabel(/^Ghi chú điểm dừng/), duration = sheet.getByLabel(/^Thời lượng dự kiến/);
  await confirmed('PATCH', `${itemsPath}/${firstId}`, async () => { await note.fill(''); await note.pressSequentially('Persistent timeline note', { delay: 20 }); await note.blur(); });
  await confirmed('PATCH', `${itemsPath}/${firstId}`, async () => { await duration.fill('75'); await duration.blur(); });
  assert.equal((await api(`/trips/${tripId}/days/${day.day_id}/items/${firstId}`)).duration_minutes, 75);
  await confirmed('PATCH', `${itemsPath}/${firstId}`, () => sheet.getByRole('button', { name: 'Khóa điểm dừng', exact: true }).click());
  await expect(note).toBeDisabled();
  await closeStopSheet(sheet);
  await expect(first.getByRole('button', { name: /^Đưa .+ xuống$/ })).toBeDisabled();
  sheet = await openStopSheet(0);
  await confirmed('PATCH', `${itemsPath}/${firstId}`, () => sheet.getByRole('button', { name: 'Mở khóa điểm dừng', exact: true }).click());
  await confirmed('POST', `${root}/snapshots/refresh`, () => sheet.getByRole('button', { name: 'Cập nhật thông tin địa điểm', exact: true }).click(), 202);
  await closeStopSheet(sheet);
  mark('contextual lock protects editing/order; unlock and canonical snapshot refresh');
  const legs = page.getByTestId('travel-leg');
  await confirmed('PATCH', `${root}/days/${day.day_id}/travel-legs/${await legs.first().getAttribute('data-leg-id')}`, async () => {
    await legs.first().getByRole('combobox').click();
    await page.getByRole('listbox').locator('[role="option"][data-value="WALK"]').click();
  });
  mark('duration/note autosave and inline transport mode persist through Gateway');
  let intercept = true;
  await page.route(`**${itemsPath}/${firstId}`, async route => {
    if (route.request().method() === 'PATCH' && intercept) {
      intercept = false;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'TEST_OUTAGE', message: 'Temporary synthetic save outage', traceId: 'timeline-test', fieldErrors: [] }) });
    } else await route.continue();
  });
  sheet = await openStopSheet(0);
  const sNote = sheet.getByLabel(/^Ghi chú điểm dừng/);
  await sNote.fill('Draft survives save outage'); await sNote.blur();
  await expect(sheet.getByRole('button', { name: 'Thử lưu lại', exact: true })).toBeVisible();
  await expect(sNote).toHaveValue('Draft survives save outage');
  await confirmed('PATCH', `${itemsPath}/${firstId}`, () => sheet.getByRole('button', { name: 'Thử lưu lại', exact: true }).click());
  await page.unroute(`**${itemsPath}/${firstId}`);
  assert.equal((await api(`/trips/${tripId}/days/${day.day_id}/items/${firstId}`)).note, 'Draft survives save outage');
  mark('controlled save outage preserves draft; explicit retry persists original intent');
  await api(`/trips/${tripId}/days/${day.day_id}/items/${firstId}`, 'PATCH', { note: 'Newer external revision', duration_minutes: 90 });
  await sNote.fill('Conflicting local draft'); await sNote.blur();
  await expect(sheet.getByRole('button', { name: 'Tải phiên bản mới', exact: true })).toBeVisible();
  await expect(sNote).toHaveValue('Conflicting local draft');
  assert.equal((await api(`/trips/${tripId}/days/${day.day_id}/items/${firstId}`)).note, 'Newer external revision');
  await sheet.getByRole('button', { name: 'Tải phiên bản mới', exact: true }).click();
  await expect(sNote).toHaveValue('Conflicting local draft');
  await confirmed('PATCH', `${itemsPath}/${firstId}`, () => sheet.getByRole('button', { name: 'Thử lưu lại', exact: true }).click());
  const reconciled = await api(`/trips/${tripId}/days/${day.day_id}/items/${firstId}`);
  assert.equal(reconciled.note, 'Conflicting local draft');
  assert.equal(reconciled.duration_minutes, 90, 'Retrying note must preserve remotely updated unedited duration');
  await closeStopSheet(sheet);
  mark('real stale version conflict preserves draft, explicit retry and remotely updated unedited fields');
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(items).toHaveCount(3);
  sheet = await openStopSheet(0);
  await expect(sheet.getByLabel(/^Thời lượng dự kiến/)).toHaveValue('90');
  await closeStopSheet(sheet);
  mark('reload restores selected trip/day and persisted edits');
  const firstMoveId = await items.first().getAttribute('data-item-id');
  await confirmed('POST', `${root}/items/${firstMoveId}/move`, async () => {
    await items.first().getByRole('button', { name: /^Tùy chọn điểm dừng / }).click();
    await page.getByRole('menuitem', { name: 'Chuyển sang ngày…', exact: true }).click();
    await page.getByTestId('move-stop-dialog').getByRole('button', { name: /Ngày 2 · 02\/12/ }).click();
  });
  await expect(items).toHaveCount(2);
  await confirmed('POST', `${root}/items/${firstMoveId}/move`, () => button('Hoàn tác').click());
  await expect(items).toHaveCount(3);
  await api(`/trips/${tripId}/days/ensure`, 'POST', {});
  mark('cross-day move menu, undo toast, and POST /days/ensure');
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL('desktop.png', output)), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(items.first()).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Mobile must not overflow horizontally');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement !== document.body), true);
  await button('Bản đồ').last().click();
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await page.screenshot({ path: fileURLToPath(new URL('mobile.png', output)), fullPage: true });
  await button('Lịch trình').last().click();
  await page.getByRole('button', { name: 'Tùy chọn ngày', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Xóa hết địa điểm trong ngày', exact: true }).click();
  await confirmed('DELETE', itemsPath, () => button('Xóa hết địa điểm').click());
  await expect(items).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Ngày 1.*01\/12/ })).toBeVisible();
  mark('mobile timeline, keyboard focus, interactive Leaflet map, and clear day items');
  assert.deepEqual(errors, []);
} catch (error) {
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL('failure.png', output)), fullPage: true });
  throw error;
} finally {
  if (tripId) await api(`/trips/${tripId}`, 'DELETE', undefined, 204);
  await browser.close();
}
console.log(`Timeline browser: ${checks} groups passed, 0 failures; real Gateway writes plus one controlled save-outage response`);
