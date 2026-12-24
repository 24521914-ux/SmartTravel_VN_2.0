import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const browser = await chromium.launch();
const errors = [];
const places = Array.from({ length: 16 }, (_, i) => ({
  place_id: 'place-' + i, name: 'Museum ' + i, rating_avg: i === 0 ? 5 : 4,
  review_count: 20, price_min: 10000 + i, latitude: 11, longitude: 106,
}));
const response = {
  recommendation_request_id: 'ranking-id',
  results: [{ place_id: 'outside', rank: 1 }, { place_id: 'place-15', rank: 2 }],
};
try {
  for (const enabled of [true, false]) {
    process.env.VITE_AI_ENABLED = String(enabled);
    const server = await createServer({ server: { port: 5195, host: '127.0.0.1' } });
    await server.listen();
    try {
      for (const scenario of enabled ? ['auto', 'locked', 'sort', 'filtered', 'stale', 'deferred', 'timeout', 'late'] : ['disabled']) {
        const page = await browser.newPage();
        page.on('pageerror', err => errors.push(err.message));
        const ready = Promise.withResolvers();
        let calls = 0;
        await page.route(url => url.pathname.startsWith('/data/'), route => route.fulfill({ json: { items: [] } }));
        await page.route(url => url.pathname.startsWith('/api/'), async route => {
          const path = new URL(route.request().url()).pathname;
          if (path.endsWith('/recommendations/rank')) {
            calls++;
            if (scenario === 'stale' && calls === 2) {
              return route.fulfill({ json: { ...response, results: [{ place_id: 'place-8', rank: 1 }] } });
            }
            await ready.promise;
            if (scenario === 'deferred') return route.fulfill({ status: 503, json: { code: 'FEATURE_DEFERRED' } });
            return route.fulfill({ json: response });
          }
          return route.fulfill({ json: { items: path.endsWith('/places') ? places : [], next_cursor: null } });
        });
        await page.goto(server.resolvedUrls.local[0] + (['filtered', 'stale'].includes(scenario) ? 'goi-y?min_rating=4.5' : 'goi-y'), { waitUntil: 'domcontentloaded' });
        const first = page.locator('#rec-results [data-place-id]').first();
        const sort = page.locator('#rec-results select');
        await expect(first).toHaveAttribute('data-place-id', 'place-0', { timeout: 20000 });
        assert.equal(calls, Number(enabled));
        if (scenario === 'stale') {
          await page.locator('#rec-results button[aria-label*="4.5"]').first().click();
          await expect(first).toHaveAttribute('data-place-id', 'place-8');
        }
        if (scenario === 'locked') await first.dispatchEvent('pointerdown');
        if (scenario === 'sort') await sort.selectOption('price');
        if (scenario === 'late') await page.waitForTimeout(3100);
        if (scenario === 'timeout') await expect(page.locator('#rec-results [role=status]')).toBeEmpty({ timeout: 9500 });
        ready.resolve();
        if (['locked', 'late'].includes(scenario)) {
          const apply = page.locator('#rec-results [role=status] button');
          await expect(apply).toBeVisible();
          await expect(first).toHaveAttribute('data-place-id', 'place-0');
          await apply.click();
        }
        await expect(page.locator('#rec-results [role=status]')).toBeEmpty();
        await expect(first).toHaveAttribute('data-place-id', ['auto', 'locked', 'late'].includes(scenario) ? 'place-15' : scenario === 'stale' ? 'place-8' : 'place-0');
        if (scenario === 'filtered') await expect(page.locator('#rec-results [data-place-id]')).toHaveCount(1);
        assert.deepEqual(errors, []);
        console.log('PASS', scenario);
        await page.close();
      }
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}
