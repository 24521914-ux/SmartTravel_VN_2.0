import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
const base = process.env.B2_FRONTEND_URL ?? 'http://127.0.0.1:5175';
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.error('PAGE',error.message); });
page.on('console', m => { if(m.type()==='error') console.error(m.text()); });

let releaseApi;
const apiGate = new Promise(resolve => { releaseApi = resolve; });
let releaseTaxonomy;
const taxonomyGate = new Promise(resolve => { releaseTaxonomy = resolve; });
const snapshot = { schemaVersion: 1, generatedAt: new Date().toISOString(), locale: 'vi', items: [{ place_id: 'snapshot-landmark', id: 'snapshot-landmark', name: 'Saved public landmark' }] };
try {
  await page.route('**/data/b2/places-preview.json', route => route.fulfill({ json: snapshot }));
  await page.route('**/data/osm-places.json', route => route.fulfill({ json: { items: [] } }));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/places')) {
      await apiGate;
      return route.fulfill({ json: { items: [{ place_id: 'live-landmark', name: 'Live public landmark' }], next_cursor: 'page-2' } });
    }
    if (['categories', 'destinations', 'geographic-units'].some(kind => url.pathname.endsWith('/' + kind))) await taxonomyGate;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto(`${base}/kham-pha`, { waitUntil: 'domcontentloaded' });
  const started = Date.now();
  await expect(page.locator('[data-place-id="snapshot-landmark"]').first()).toBeVisible({ timeout: 2000 });
  const elapsed = Date.now() - started;
  console.log(`PASS snapshot cards visible in ${elapsed}ms with API and taxonomy pending`);
  await expect(page.getByRole('status').filter({ hasText: 'Saved places' }).or(page.getByRole('status').filter({ hasText: 'D\u1eef li\u1ec7u \u0111\u00e3 l\u01b0u' }))).toBeVisible();
  releaseApi();
  await expect(page.locator('[data-place-id="live-landmark"]').first()).toBeVisible({ timeout: 3000 });
  await expect(page.locator('[data-place-id="snapshot-landmark"]')).toHaveCount(0);
  console.log('PASS API replaces snapshot before taxonomy resolves');
  releaseTaxonomy();
  // Only anonymous deployment snapshots enter IndexedDB, never authenticated API responses.
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('smarttravel-public-b2-v1', 1);
    request.onsuccess = () => {
      const db = request.result;
      const row = db.transaction('previews').objectStore('previews').get('places:vi');
      row.onsuccess = () => { db.close(); resolve(row.result?.value?.items?.[0]?.place_id); };
    };
  }))).toBe('snapshot-landmark');
  console.log('PASS IndexedDB contains public snapshot only, API response is never persisted');
  assert.deepEqual(errors, []);
  const checkContext = await browser.newContext();
  const checkPage = await checkContext.newPage();
  let releaseLateSnapshot;
  const lateSnapshot = new Promise(resolve => { releaseLateSnapshot = resolve; });
  await checkPage.route('**/data/b2/places-preview.json', async route => { await lateSnapshot; return route.fulfill({ json: snapshot }); });
  await checkPage.route('**/data/osm-places.json', route => route.fulfill({ json: { items: [] } }));
  await checkPage.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: { items: url.pathname.endsWith('/places') && !url.searchParams.has('q') ? [{ place_id: 'live-first', name: 'Current public landmark' }] : [], next_cursor: null } });
  });
  await checkPage.goto(`${base}/kham-pha`, { waitUntil: 'domcontentloaded' });
  await expect(checkPage.locator('[data-place-id="live-first"]').first()).toBeVisible();
  await checkPage.locator('#destination-search').fill('no-results');
  await checkPage.locator('#destination-search').press('Enter');
  await expect(checkPage.locator('[data-place-id="live-first"]')).toHaveCount(0);
  releaseLateSnapshot();
  await checkPage.waitForResponse(response => response.url().endsWith('/data/b2/places-preview.json'));
  await expect(checkPage.locator('[data-place-id="snapshot-landmark"]')).toHaveCount(0);
  console.log('PASS late snapshot cannot restore default cards after a new filtered empty API result');
  await checkContext.close();

  const offlineContext = await browser.newContext();
  const offlinePage = await offlineContext.newPage();
  await offlinePage.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get() { throw new Error('Storage blocked'); } }); });
  await offlinePage.route('**/data/b2/places-preview.json', route => route.fulfill({ json: snapshot }));
  await offlinePage.route('**/data/osm-places.json', route => route.fulfill({ json: { items: [] } }));
  await offlinePage.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ status: 400, json: { code: 'UNAVAILABLE' } }));
  await offlinePage.goto(`${base}/kham-pha`, { waitUntil: 'domcontentloaded' });
  await expect(offlinePage.locator('[data-place-id="snapshot-landmark"]').first()).toBeVisible();
  await expect(offlinePage.locator('#diem-den')).toHaveAttribute('aria-busy', 'false');
  await expect(offlinePage.locator('.ev-preview-status')).toContainText(/Server unavailable|Ch\u01b0a k\u1ebft n\u1ed1i/);
  console.log('PASS API failure and blocked IndexedDB retain valid snapshot cards');
  await offlineContext.close();
} catch(error) { console.error((await page.locator('body').innerText()).slice(0,2500)); throw error; } finally { releaseApi(); releaseTaxonomy(); await browser.close(); }

