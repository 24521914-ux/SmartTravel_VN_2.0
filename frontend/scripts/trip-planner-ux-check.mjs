import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

/**
 * Comprehensive Đợt 3 two-tier Trip UX verification (mocked API, zero external dependencies).
 */
const BASE = (process.env.TRIP_UX_TEST_URL ?? 'http://127.0.0.1:5179').replace(/\/$/, '');

const MOCK_USER = {
  user_id: 'user-ux-1',
  email: 'traveler@smarttravel.vn',
  display_name: 'Minh Anh',
  roles: ['USER'],
  version: 1,
};

const MOCK_DESTINATIONS = [
  { destination_id: 'dest-dn', id: 'dest-dn', name: 'Đà Nẵng', status: 'ACTIVE' },
  { destination_id: 'dest-ha', id: 'dest-ha', name: 'Hội An', status: 'ACTIVE' },
];

const MOCK_CATEGORIES = [
  { category_id: 'cat-heritage', id: 'cat-heritage', name: 'Di sản' },
  { category_id: 'cat-beach', id: 'cat-beach', name: 'Biển đảo' },
];

const MOCK_PLACES = Array.from({ length: 6 }, (_, i) => ({
  place_id: `place-${i + 1}`,
  id: `place-${i + 1}`,
  name: `Điểm đến ${i + 1}`,
  address: `Đường số ${i + 1}, Hải Châu, Đà Nẵng`,
  category_id: MOCK_CATEGORIES[i % 2].category_id,
  destination_id: MOCK_DESTINATIONS[i % 2].destination_id,
  latitude: 16.05 + i * 0.01,
  longitude: 108.2 + i * 0.01,
  image_url: '/images/editorial/da-nang.webp',
  version: 1,
}));

const authInit = () => {
  localStorage.setItem(
    'smarttravel.auth',
    JSON.stringify({
      access_token: 'mock-valid-access-token',
      refresh_token: 'mock-valid-refresh-token',
      token_type: 'Bearer',
      expires_in: 3600,
    }),
  );
};

function makeState(initialTrips = []) {
  return {
    trips: structuredClone(initialTrips),
    daysByTrip: new Map(),
    itemsByDay: new Map(),
    legsByDay: new Map(),
    destsByTrip: new Map(),
    transfersByTrip: new Map(),
    failNextCreateTrip: false,
    failNextNotePatch: false,
    conflictNextNotePatch: false,
    orderPutCount: 0,
    snapshotRefreshCount: 0,
    warnings: [],
    activeInflightSummaries: 0,
    maxInflightSummaries: 0,
    tripPostCount: 0,
  };
}

async function mountMockApi(page, state) {
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== BASE) return route.abort();
    const path = url.pathname;
    const method = req.method();
    if (!path.startsWith('/api/')) return route.continue();

    if (path.endsWith('/auth/policy')) return route.fulfill({ json: { email_verification_required: false } });
    if (path.endsWith('/me')) return route.fulfill({ json: MOCK_USER });
    if (path.endsWith('/categories')) return route.fulfill({ json: { items: MOCK_CATEGORIES, next_cursor: null } });
    if (path.endsWith('/destinations') && !path.includes('/trips/')) return route.fulfill({ json: { items: MOCK_DESTINATIONS, next_cursor: null } });
    if (path.endsWith('/geographic-units')) return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path.endsWith('/places')) {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const items = q ? MOCK_PLACES.filter(p => p.name.toLowerCase().includes(q)) : MOCK_PLACES;
      return route.fulfill({ json: { items, next_cursor: null } });
    }

    if (path.endsWith('/me/trips')) {
      if (method === 'GET') return route.fulfill({ json: { items: state.trips, next_cursor: null } });
      if (method === 'POST') {
        state.tripPostCount += 1;
        if (state.failNextCreateTrip) {
          state.failNextCreateTrip = false;
          return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: 'Synthetic outage' } });
        }
        const body = req.postDataJSON();
        const id = `trip-created-${state.tripPostCount}`;
        const created = { trip_id: id, id, ...body, state: 'DRAFT', version: 1 };
        state.trips.unshift(created);
        state.daysByTrip.set(id, []);
        return route.fulfill({ status: 201, json: created });
      }
    }

    const tripMatch = path.match(/\/trips\/([^/]+)$/);
    if (tripMatch) {
      const id = decodeURIComponent(tripMatch[1]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === id);
      if (!trip) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Trip not found' } });
      if (method === 'GET') {
        const headers = state.warnings.length ? { 'X-Trip-Warnings': state.warnings.join(', ') } : {};
        return route.fulfill({ status: 200, headers, json: trip });
      }
      if (method === 'PATCH') {
        Object.assign(trip, req.postDataJSON(), { version: Number(trip.version ?? 1) + 1 });
        return route.fulfill({ json: trip });
      }
      if (method === 'DELETE') {
        state.trips = state.trips.filter(t => (t.trip_id ?? t.id) !== id);
        return route.fulfill({ status: 204, body: '' });
      }
    }

    const snapMatch = path.match(/\/trips\/([^/]+)\/snapshots\/refresh$/);
    if (snapMatch && method === 'POST') {
      state.snapshotRefreshCount += 1;
      return route.fulfill({ status: 202, json: { status: 'QUEUED' } });
    }

    const destMatch = path.match(/\/trips\/([^/]+)\/destinations$/);
    if (destMatch) {
      const id = decodeURIComponent(destMatch[1]);
      const list = state.destsByTrip.get(id) ?? [];
      if (method === 'GET') return route.fulfill({ json: { items: list, next_cursor: null } });
      if (method === 'POST') {
        const seg = { segment_id: `seg-${Date.now()}`, ...req.postDataJSON() };
        list.push(seg);
        state.destsByTrip.set(id, list);
        return route.fulfill({ status: 201, json: seg });
      }
    }

    const transferMatch = path.match(/\/trips\/([^/]+)\/transfers$/);
    if (transferMatch) {
      const id = decodeURIComponent(transferMatch[1]);
      return route.fulfill({ json: { items: state.transfersByTrip.get(id) ?? [], next_cursor: null } });
    }

    const daysMatch = path.match(/\/trips\/([^/]+)\/days$/);
    if (daysMatch) {
      const id = decodeURIComponent(daysMatch[1]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === id);
      const list = state.daysByTrip.get(id) ?? [];
      if (method === 'GET') return route.fulfill({ json: { items: list, next_cursor: null } });
      if (method === 'POST') {
        const body = req.postDataJSON();
        const day = { day_id: `day-${list.length + 1}`, id: `day-${list.length + 1}`, date: body.date };
        list.push(day);
        state.daysByTrip.set(id, list);
        state.itemsByDay.set(day.day_id, []);
        state.legsByDay.set(day.day_id, []);
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ status: 201, json: day });
      }
    }

    const orderMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/items\/order$/);
    if (orderMatch && method === 'PUT') {
      state.orderPutCount += 1;
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === decodeURIComponent(orderMatch[1]));
      const did = decodeURIComponent(orderMatch[2]);
      const ids = req.postDataJSON().item_ids;
      const curr = state.itemsByDay.get(did) ?? [];
      const next = ids.map(id => curr.find(x => (x.item_id ?? x.id) === id)).filter(Boolean);
      state.itemsByDay.set(did, next);
      if (trip) trip.version = Number(trip.version ?? 1) + 1;
      return route.fulfill({ json: { items: next } });
    }

    const itemMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/items\/([^/]+)$/);
    if (itemMatch) {
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === decodeURIComponent(itemMatch[1]));
      const did = decodeURIComponent(itemMatch[2]);
      const iid = decodeURIComponent(itemMatch[3]);
      const curr = state.itemsByDay.get(did) ?? [];
      const target = curr.find(x => (x.item_id ?? x.id) === iid);
      if (!target) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Item missing' } });
      if (method === 'PATCH') {
        if (state.failNextNotePatch) {
          state.failNextNotePatch = false;
          return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: 'Synthetic outage' } });
        }
        if (state.conflictNextNotePatch) {
          state.conflictNextNotePatch = false;
          target.duration_minutes = 95;
          if (trip) trip.version = Number(trip.version ?? 1) + 1;
          return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT', message: 'Conflict' } });
        }
        Object.assign(target, req.postDataJSON());
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ json: target });
      }
      if (method === 'DELETE') {
        state.itemsByDay.set(did, curr.filter(x => (x.item_id ?? x.id) !== iid));
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ status: 204, body: '' });
      }
    }

    const itemsMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/items$/);
    if (itemsMatch) {
      const tid = decodeURIComponent(itemsMatch[1]);
      const did = decodeURIComponent(itemsMatch[2]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === tid);
      const curr = state.itemsByDay.get(did) ?? [];
      if (method === 'GET') {
        state.activeInflightSummaries += 1;
        state.maxInflightSummaries = Math.max(state.maxInflightSummaries, state.activeInflightSummaries);
        await new Promise(r => setTimeout(r, 30));
        state.activeInflightSummaries -= 1;
        return route.fulfill({ json: { items: curr, next_cursor: null } });
      }
      if (method === 'POST') {
        const body = req.postDataJSON();
        const place = MOCK_PLACES.find(p => p.place_id === body.place_id) ?? MOCK_PLACES[0];
        const created = {
          item_id: `item-${curr.length + 1}-${Date.now()}`,
          place_id: place.place_id,
          place_name: place.name,
          snapshot: place,
          duration_minutes: 60,
          note: '',
          locked: false,
        };
        curr.push(created);
        state.itemsByDay.set(did, curr);
        // Auto-build legs between consecutive stops
        const legs = [];
        for (let i = 0; i < curr.length - 1; i++) {
          legs.push({
            leg_id: `leg-${i + 1}`,
            from_item_id: curr[i].item_id,
            to_item_id: curr[i + 1].item_id,
            distance_m: 1500 + i * 400,
            mode: 'DRIVE',
            fallback: true,
            status: 'DONE',
          });
        }
        state.legsByDay.set(did, legs);
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ status: 201, json: created });
      }
    }

    const legPatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/travel-legs\/([^/]+)$/);
    if (legPatch && method === 'PATCH') {
      const did = decodeURIComponent(legPatch[2]);
      const lid = decodeURIComponent(legPatch[3]);
      const legs = state.legsByDay.get(did) ?? [];
      const target = legs.find(l => l.leg_id === lid);
      if (target) Object.assign(target, req.postDataJSON());
      return route.fulfill({ json: target ?? {} });
    }

    const legsMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/travel-legs$/);
    if (legsMatch) {
      const did = decodeURIComponent(legsMatch[2]);
      return route.fulfill({ json: { items: state.legsByDay.get(did) ?? [], next_cursor: null } });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
}

const browser = await chromium.launch();
const pageErrors = [];
let passed = 0;
const pass = (name, detail = '') => { passed++; console.log(`PASS | ${name}${detail ? ' -> ' + detail : ''}`); };

try {
  // === 1. 4-state tab classification & sorting + Create Dialog 503 preserves values + KPI <= 6 clicks ===
  {
    const state = makeState([
      { trip_id: 't-future', name: 'Planned Future', start_date: '2027-06-01', end_date: '2027-06-03', state: 'PLANNED', version: 1 },
      { trip_id: 't-ongoing', name: 'Ongoing Now', start_date: '2026-12-23', end_date: '2026-12-26', state: 'PLANNED', version: 1 },
      { trip_id: 't-draft-old', name: 'Overdue Draft', start_date: '2025-01-01', end_date: '2025-01-03', state: 'DRAFT', version: 1 },
      { trip_id: 't-ended', name: 'Planned Ended', start_date: '2025-05-01', end_date: '2025-05-03', state: 'PLANNED', version: 1 },
      { trip_id: 't-done', name: 'Completed Trip', start_date: '2025-08-01', end_date: '2025-08-02', state: 'COMPLETED', version: 1 },
      { trip_id: 't-cancel', name: 'Cancelled Trip', start_date: '2025-03-01', end_date: '2025-03-02', state: 'CANCELLED', version: 1 },
    ]);
    state.warnings = ['BUDGET_EXCEEDED', 'PRICE_UNKNOWN'];

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(authInit);
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push('t1:' + e.message));
    await mountMockApi(page, state);
    await page.goto(`${BASE}/chuyen-di`, { waitUntil: 'networkidle' });

    // Upcoming tab has Ongoing first, then Future
    const upcomingTitles = await page.locator('[data-testid="trip-list-card"] h3').allInnerTexts();
    assert.deepEqual(upcomingTitles, ['Ongoing Now', 'Planned Future'], `Bad upcoming order: ${JSON.stringify(upcomingTitles)}`);
    pass('tier1-upcoming-tab-ongoing-first');

    // Draft tab shows past-due badge
    await page.getByTestId('trip-tab-draft').click();
    const draftText = await page.locator('[data-testid="trip-list-card"]').first().innerText();
    assert.ok(draftText.includes('Overdue Draft') && draftText.includes('Đã quá ngày'));
    pass('tier1-draft-tab-past-due-badge');

    // Past tab has Completed (Aug 2025), Ended (May 2025), Cancelled (Mar 2025) by end_date desc
    await page.getByTestId('trip-tab-past').click();
    const pastTitles = await page.locator('[data-testid="trip-list-card"] h3').allInnerTexts();
    assert.deepEqual(pastTitles, ['Completed Trip', 'Planned Ended', 'Cancelled Trip'], `Bad past order: ${JSON.stringify(pastTitles)}`);
    pass('tier1-past-tab-sorted-end-date-desc');

    // Create Dialog 503 preserves inputs
    state.failNextCreateTrip = true;
    await page.getByTestId('trip-create-cta').click();
    await page.locator('#trip-create-name').fill('Đà Nẵng 3 ngày KPI');
    await page.locator('#trip-create-start').fill('2027-02-10');
    await page.locator('#trip-create-end').fill('2027-02-12');
    await page.getByTestId('trip-create-submit').click();
    await page.getByRole('dialog').getByRole('alert').waitFor();
    assert.equal(await page.locator('#trip-create-name').inputValue(), 'Đà Nẵng 3 ngày KPI');
    pass('create-dialog-503-preserves-values');
    await page.keyboard.press('Escape');

    // KPI <= 6 clicks (excluding typing): create trip -> create day 1 -> add first stop
    let clicks = 0;
    const click = async loc => { clicks += 1; await loc.click(); };
    await click(page.getByTestId('trip-create-cta')); // click 1
    await page.locator('#trip-create-name').fill('KPI Journey');
    await click(page.getByTestId('trip-create-submit')); // click 2
    await page.getByRole('heading', { name: 'KPI Journey', level: 1 }).waitFor();
    assert.equal(await page.getByRole('contentinfo').count(), 0, 'Footer must be hidden in Trip Workspace');
    await click(page.getByRole('button', { name: 'Tạo ngày đầu tiên', exact: true })); // click 3
    await page.getByTestId('trip-add-place-cta').waitFor();
    await click(page.getByTestId('trip-add-place-cta')); // click 4
    await click(page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).first()); // click 5
    await page.getByTestId('trip-timeline-item').first().waitFor();
    assert.ok(clicks <= 6, `KPI exceeded 6 clicks: ${clicks}`);
    pass('kpi-create-trip-day-first-stop-within-6-clicks', `clicks=${clicks}`);

    // Add 2 more stops while Add Place sheet is open, close sheet
    await page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).nth(1).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).nth(2).click();
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');

    // Verify 0 fake 08:00 times and 2 straight-line travel legs
    const timelineText = await page.locator('section[aria-label="Lịch trình trong ngày"]').innerText();
    assert.equal(timelineText.includes('08:00'), false, 'Must not show fake 08:00 times');
    assert.equal(await page.getByTestId('travel-leg').count(), 2);
    assert.ok(timelineText.includes('đường chim bay'));
    pass('no-fake-0800-and-straight-line-legs');

    // X-Trip-Warnings banner on Overview tab
    await page.getByTestId('trip-tab-overview').click();
    await page.getByTestId('trip-warnings-banner').waitFor();
    const warnText = await page.getByTestId('trip-warnings-banner').innerText();
    assert.ok(warnText.includes('vượt ngân sách') && warnText.includes('chưa có giá'));
    assert.ok(state.maxInflightSummaries <= 3);
    pass('overview-trip-warnings-and-bounded-concurrency', `maxInflight=${state.maxInflightSummaries}`);

    // Return to Itinerary, check Map pins without covering popup card
    await page.getByTestId('trip-tab-itinerary').click();
    await page.locator('.leaflet-container').waitFor();
    assert.equal(await page.locator('.tp-map-stop-card').count(), 0, 'Must not render covering popup card');
    assert.equal(await page.locator('.tp-map-marker').count(), 3);
    pass('map-markers-without-covering-popup');

    // Keyboard reorder (Move Down -> focus stays on moved row + aria-live announcement)
    const items = page.getByTestId('trip-timeline-item');
    const id0 = await items.nth(0).getAttribute('data-item-id');
    const downBtn = items.nth(0).getByRole('button', { name: /xuống$/ });
    await downBtn.focus();
    await downBtn.click();
    await page.waitForTimeout(150);
    assert.equal(await items.nth(1).getAttribute('data-item-id'), id0);
    const liveMsg = await page.locator('.sr-only[aria-live="polite"]').innerText();
    assert.ok(liveMsg.includes('vị trí 2 trên 3'), `Expected aria-live message, got: "${liveMsg}"`);
    const focusedInsideMoved = await page.evaluate(
      movedId => Boolean(document.activeElement?.closest(`[data-item-id="${movedId}"]`)),
      id0,
    );
    assert.equal(focusedInsideMoved, true, 'Focus must stay on moved row after reorder');
    pass('keyboard-reorder-focus-retention-and-aria-live', liveMsg);

    // Escape during drag makes 0 PUT /items/order requests
    const ordersBefore = state.orderPutCount;
    const handle = items.nth(0).getByRole('button', { name: /^Kéo sắp xếp / });
    await handle.focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(80);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(state.orderPutCount, ordersBefore, 'Escape cancel drag must trigger 0 API calls');
    pass('dnd-escape-cancel-zero-api-calls');

    // Single right Sheet: Settings -> Stop edit (503 + 409 conflict preserve draft + Lock + Snapshot refresh)
    await page.getByTestId('trip-options-menu').click();
    await page.getByRole('menuitem', { name: 'Cài đặt chuyến đi', exact: true }).click();
    assert.equal(await page.getByRole('dialog').count(), 1);
    await page.keyboard.press('Escape');

    await items.first().getByRole('button', { name: /^Chi tiết / }).click();
    assert.equal(await page.getByRole('dialog').count(), 1);
    await page.waitForTimeout(350);
    const coveredPoints = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const r = dialog.getBoundingClientRect();
      let covered = 0;
      for (let y = r.top + 10; y < Math.min(r.bottom, innerHeight) - 10; y += 40) {
        for (let x = r.left + 10; x < r.right - 10; x += 40) {
          if (document.elementFromPoint(x, y)?.closest('.leaflet-container')) covered++;
        }
      }
      return covered;
    });
    assert.equal(coveredPoints, 0, 'Trip map must never cover the right Sheet');
    pass('sheet-not-covered-by-map');
    const noteField = page.getByLabel('Ghi chú điểm dừng');
    state.failNextNotePatch = true;
    await noteField.fill('Draft survives 503');
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await page.getByRole('button', { name: 'Thử lưu lại', exact: true }).waitFor();
    assert.equal(await noteField.inputValue(), 'Draft survives 503');
    await page.getByRole('button', { name: 'Thử lưu lại', exact: true }).click();
    await page.waitForTimeout(150);

    state.conflictNextNotePatch = true;
    await noteField.fill('Local conflict draft');
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await page.getByRole('button', { name: 'Tải phiên bản mới', exact: true }).waitFor();
    assert.equal(await noteField.inputValue(), 'Local conflict draft');
    await page.getByRole('button', { name: 'Tải phiên bản mới', exact: true }).click();
    await page.getByRole('button', { name: 'Thử lưu lại', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Thử lưu lại', exact: true }).click();
    await page.waitForTimeout(150);
    pass('save-outage-and-3way-conflict-preserve-draft');

    // Lock / Unlock + Snapshot refresh
    await page.getByRole('button', { name: 'Khóa điểm dừng', exact: true }).click();
    await page.waitForTimeout(150);
    assert.equal(await noteField.isDisabled(), true);
    await page.getByRole('button', { name: 'Cập nhật thông tin địa điểm', exact: true }).click();
    await page.waitForTimeout(150);
    assert.ok(state.snapshotRefreshCount >= 1);
    await page.getByRole('button', { name: 'Mở khóa điểm dừng', exact: true }).click();
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    pass('lock-unlock-and-snapshot-refresh');

    // Mobile 390x844: first stop visible without scroll + map tab preserves selection + 5 breakpoints Light/Dark/EN
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const stop1Rect = await items.first().boundingBox();
    assert.ok(stop1Rect && stop1Rect.y >= 0 && stop1Rect.y + stop1Rect.height <= 844, `Stop 1 not visible at 390x844: ${JSON.stringify(stop1Rect)}`);
    pass('mobile-390x844-stop1-visible-no-scroll', `y=${Math.round(stop1Rect.y)} bottom=${Math.round(stop1Rect.y + stop1Rect.height)}`);

    await page.getByRole('group', { name: 'Chuyển góc nhìn' }).getByRole('button', { name: 'Bản đồ', exact: true }).click();
    await page.waitForTimeout(250);
    const mapW = await page.locator('.leaflet-container').evaluate(el => el.getBoundingClientRect().width);
    assert.ok(mapW > 280, `Map width collapsed: ${mapW}`);
    pass('mobile-map-tab-works', `w=${Math.round(mapW)}`);

    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, `Overflow at ${width}`);
    }
    // Switch Dark + EN via Avatar menu
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-theme-toggle').click();
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-locale-toggle').click();
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    await page.waitForTimeout(150);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.ok((await page.getByTestId('trip-tab-overview').innerText()).includes('Overview'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Dark EN overflow');
    pass('responsive-5-breakpoints-light-dark-en');

    await ctx.close();
  }

  // === 2. Reduced-motion reorder check ===
  {
    const state = makeState([
      { trip_id: 't-rm', name: 'RM Trip', start_date: '2027-03-01', end_date: '2027-03-02', state: 'DRAFT', version: 1 },
    ]);
    state.daysByTrip.set('t-rm', [{ day_id: 'd-1', id: 'd-1', date: '2027-03-01' }]);
    state.itemsByDay.set('d-1', [
      { item_id: 'i-1', place_id: 'place-1', place_name: 'Điểm đến 1', snapshot: MOCK_PLACES[0], duration_minutes: 60, locked: false },
      { item_id: 'i-2', place_id: 'place-2', place_name: 'Điểm đến 2', snapshot: MOCK_PLACES[1], duration_minutes: 60, locked: false },
    ]);
    state.legsByDay.set('d-1', []);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(authInit);
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push('rm:' + e.message));
    await mountMockApi(page, state);
    await page.goto(`${BASE}/chuyen-di/t-rm?ngay=d-1`, { waitUntil: 'networkidle' });
    await page.getByTestId('trip-timeline-item').first().waitFor();
    await page.getByTestId('trip-timeline-item').first().getByRole('button', { name: /xuống$/ }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.getByTestId('trip-timeline-item').first().getAttribute('data-item-id'), 'i-2');
    pass('reduced-motion-reorder-clean');
    await ctx.close();
  }

  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join('; ')}`);
  console.log(`ALL PASS: ${passed} checks, 0 failures, 0 pageErrors`);
} finally {
  await browser.close();
}
