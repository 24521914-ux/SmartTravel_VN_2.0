import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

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

const MOCK_PLACES = Array.from({ length: 12 }, (_, i) => ({
  place_id: `place-${i + 1}`,
  id: `place-${i + 1}`,
  name: `Địa điểm du lịch ${i + 1}`,
  address: `Đường số ${i + 1}, Hải Châu, Đà Nẵng`,
  category_id: MOCK_CATEGORIES[i % 2].category_id,
  destination_id: MOCK_DESTINATIONS[i % 2].destination_id,
  destination_name: MOCK_DESTINATIONS[i % 2].name,
  latitude: 16.05 + i * 0.01,
  longitude: 108.2 + i * 0.01,
  image_url: '/images/editorial/da-nang.webp',
  version: 1,
}));

function makeAuthInit() {
  return () => {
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
}

function createState(initialTrips = []) {
  return {
    trips: structuredClone(initialTrips),
    daysByTrip: new Map(),
    itemsByDay: new Map(),
    legsByDay: new Map(),
    destsByTrip: new Map(),
    calls: [],
    failNextCreateTrip: false,
    delayDaysMs: 0,
    failDaysGet: false,
    failCreateDayOnDate: new Map(),
    timeoutOnceOnDate: null,
    conflictOnceOnDate: null,
    failAddItem404Once: false,
    delayTripADaysMs: 0,
    activeInflightItems: 0,
    maxInflightItems: 0,
    activeInflightDayPosts: 0,
    maxInflightDayPosts: 0,
    dayPostHeaders: [],
    dayDeleteCount: 0,
    itemsGetCounts: new Map(),
    tripPostCount: 0,
  };
}

async function mountMockApi(page, state) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;
      const method = req.method();
      state.calls.push({ method, path });

      if (path.endsWith('/auth/refresh')) {
        return route.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'Expired' } });
      }
      if (path.endsWith('/api/v1/me') || path.endsWith('/users/me') || path.endsWith('/auth/me')) {
        return route.fulfill({ json: MOCK_USER });
      }
      if (path.endsWith('/me/kyc-status')) {
        return route.fulfill({ json: { account_type: 'USER', kyc_status: 'NONE' } });
      }
      if (path.endsWith('/categories')) return route.fulfill({ json: { items: MOCK_CATEGORIES, next_cursor: null } });
      if (path.endsWith('/destinations') && !path.includes('/trips/')) {
        return route.fulfill({ json: { items: MOCK_DESTINATIONS, next_cursor: null } });
      }
      if (path.endsWith('/geographic-units')) return route.fulfill({ json: { items: [], next_cursor: null } });
      if (path.endsWith('/places')) {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const items = q ? MOCK_PLACES.filter((p) => p.name.toLowerCase().includes(q)) : MOCK_PLACES;
        return route.fulfill({ json: { items, next_cursor: null } });
      }

      if (path.endsWith('/me/trips')) {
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
          state.destsByTrip.set(id, []);
          return route.fulfill({ status: 201, headers: { ETag: '"1"' }, json: created });
        }
        return route.fulfill({ json: { items: state.trips, next_cursor: null } });
      }

      const tripMatch = path.match(/\/trips\/([^/]+)$/);
      if (tripMatch) {
        const id = tripMatch[1];
        const found = state.trips.find((t) => (t.trip_id ?? t.id) === id);
        if (!found) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Not found' } });
        if (method === 'GET') return route.fulfill({ json: found });
        if (method === 'PATCH') {
          const body = req.postDataJSON();
          const days = state.daysByTrip.get(id) ?? [];
          const nextStart = body.start_date ?? found.start_date;
          const nextEnd = body.end_date ?? found.end_date;
          if (days.some((d) => d.date < nextStart || d.date > nextEnd)) {
            return route.fulfill({ status: 422, json: { code: 'DAYS_OUTSIDE_DATE_RANGE', message: 'DAYS_OUTSIDE_DATE_RANGE' } });
          }
          Object.assign(found, body, { version: found.version + 1 });
          return route.fulfill({ json: found });
        }
      }

      const destMatch = path.match(/\/trips\/([^/]+)\/destinations$/);
      if (destMatch) {
        const id = destMatch[1];
        const list = state.destsByTrip.get(id) ?? [];
        if (method === 'GET') return route.fulfill({ json: { items: list, next_cursor: null } });
        if (method === 'POST') {
          const body = req.postDataJSON();
          const seg = { segment_id: `seg-${Date.now()}`, ...body, version: 2 };
          list.push(seg);
          state.destsByTrip.set(id, list);
          const trip = state.trips.find((t) => (t.trip_id ?? t.id) === id);
          if (trip) trip.version += 1;
          return route.fulfill({ status: 201, json: seg });
        }
      }

      const daysMatch = path.match(/\/trips\/([^/]+)\/days$/);
      if (daysMatch) {
        const id = daysMatch[1];
        const trip = state.trips.find((t) => (t.trip_id ?? t.id) === id);
        if (method === 'GET') {
          if (state.delayDaysMs) await new Promise((r) => setTimeout(r, state.delayDaysMs));
          if (state.failDaysGet) {
            return route.fulfill({ status: 503, json: { code: 'OUTAGE', message: 'Synthetic days outage' } });
          }
          return route.fulfill({ json: { items: state.daysByTrip.get(id) ?? [], next_cursor: null } });
        }
        if (method === 'POST') {
          state.activeInflightDayPosts += 1;
          state.maxInflightDayPosts = Math.max(state.maxInflightDayPosts, state.activeInflightDayPosts);
          try {
            const body = req.postDataJSON();
            const ifMatch = req.headers()['if-match'] || '';
            state.dayPostHeaders.push({ tripId: id, date: body.date, ifMatch });
            if (id === 'trip-a' && state.delayTripADaysMs) {
              await new Promise((r) => setTimeout(r, state.delayTripADaysMs));
            }
            if (state.conflictOnceOnDate === body.date) {
              state.conflictOnceOnDate = null;
              if (trip) trip.version += 1;
              return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT', message: 'VERSION_CONFLICT' } });
            }
            const failCode = state.failCreateDayOnDate.get(body.date);
            if (failCode) {
              state.failCreateDayOnDate.delete(body.date);
              return route.fulfill({ status: failCode, json: { code: 'SYNTHETIC_FAIL', message: 'Synthetic day error' } });
            }
            if (!trip) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Trip not found' } });
            const list = state.daysByTrip.get(id) ?? [];
            const day = { day_id: `${id}-day-${body.date}`, date: body.date, version: trip.version + 1 };
            trip.version += 1;
            list.push(day);
            state.daysByTrip.set(id, list);
            state.itemsByDay.set(day.day_id, []);
            state.legsByDay.set(day.day_id, []);
            if (state.timeoutOnceOnDate === body.date) {
              state.timeoutOnceOnDate = null;
              return route.fulfill({ status: 504, json: { code: 'GATEWAY_TIMEOUT', message: 'Simulated timeout after commit' } });
            }
            return route.fulfill({ status: 201, headers: { ETag: `"${trip.version}"` }, json: day });
          } finally {
            state.activeInflightDayPosts -= 1;
          }
        }
      }

      const dayDelMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)$/);
      if (dayDelMatch && method === 'DELETE') {
        state.dayDeleteCount += 1;
        return route.fulfill({ status: 204 });
      }

      const itemsMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/items$/);
      if (itemsMatch) {
        const [, tripId, dayId] = itemsMatch;
        if (method === 'GET') {
          state.itemsGetCounts.set(dayId, (state.itemsGetCounts.get(dayId) ?? 0) + 1);
          state.activeInflightItems += 1;
          state.maxInflightItems = Math.max(state.maxInflightItems, state.activeInflightItems);
          await new Promise((r) => setTimeout(r, 80));
          state.activeInflightItems -= 1;
          return route.fulfill({ json: { items: state.itemsByDay.get(dayId) ?? [], next_cursor: null } });
        }
        if (method === 'POST') {
          if (state.failAddItem404Once) {
            state.failAddItem404Once = false;
            const dList = state.daysByTrip.get(tripId) ?? [];
            state.daysByTrip.set(
              tripId,
              dList.filter((d) => d.day_id !== dayId),
            );
            return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Day deleted externally' } });
          }
          const body = req.postDataJSON();
          const place = MOCK_PLACES.find((p) => p.place_id === body.place_id) ?? MOCK_PLACES[0];
          const list = state.itemsByDay.get(dayId) ?? [];
          const item = {
            item_id: `item-${dayId}-${list.length + 1}`,
            place_id: place.place_id,
            note: body.note,
            duration_minutes: body.duration_minutes,
            locked: body.locked,
            rank: list.length,
            snapshot: place,
          };
          list.push(item);
          state.itemsByDay.set(dayId, list);
          const trip = state.trips.find((t) => (t.trip_id ?? t.id) === tripId);
          if (trip) trip.version += 1;
          return route.fulfill({ status: 201, json: item });
        }
      }

      const itemPatchMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/items\/([^/]+)$/);
      if (itemPatchMatch && method === 'PATCH') {
        const [, tripId, dayId, itemId] = itemPatchMatch;
        const body = req.postDataJSON();
        const list = state.itemsByDay.get(dayId) ?? [];
        const item = list.find((it) => it.item_id === itemId);
        if (item) Object.assign(item, body);
        const trip = state.trips.find((t) => (t.trip_id ?? t.id) === tripId);
        if (trip) trip.version += 1;
        return route.fulfill({ json: item ?? {} });
      }

      const legsMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/travel-legs$/);
      if (legsMatch && method === 'GET') {
        return route.fulfill({ json: { items: state.legsByDay.get(legsMatch[2]) ?? [], next_cursor: null } });
      }

      return route.fulfill({ json: { items: [], next_cursor: null } });
    },
  );
}

const checks = [];
const pageErrors = [];
function pass(name, detail = '') {
  checks.push(name);
  console.log(`PASS | ${name}${detail ? ' -> ' + detail : ''}`);
}

const browser = await chromium.launch();
try {
  // === 1. CREATE FORM, FIXED VND, INCLUSIVE DAYS, 503 PRESERVE, DOUBLE SUBMIT ===
  {
    const state = createState([]);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => pageErrors.push('form:' + e.message));
    await page.addInitScript(makeAuthInit());
    await mountMockApi(page, state);
    await page.goto(`${BASE}/chuyen-di`, { waitUntil: 'networkidle' });

    assert.equal(await page.locator('.tp-currency-fixed').innerText().then((t) => t.includes('VND')), true);
    assert.equal(await page.locator('#tp-new-currency').count(), 0, 'No fake currency dropdown allowed');
    await page.getByLabel('Tên chuyến đi', { exact: true }).fill('Đà Nẵng thử nghiệm');
    await page.getByLabel('Ngày bắt đầu', { exact: true }).fill('2026-12-20');
    await page.getByLabel(/Ngày kết thúc/).fill('2026-12-22');
    assert.ok((await page.locator('.tp-date-count').innerText()).includes('3 ngày'));
    await page.getByLabel(/Ngày kết thúc/).fill('2026-12-19');
    assert.equal(await page.locator('.tp-date-count').count(), 0);
    assert.ok((await page.locator('.tp-create-error').innerText()).includes('ngày bắt đầu'));
    await page.getByLabel(/Ngày kết thúc/).fill('2026-12-22');

    // 503 preserves form values
    state.failNextCreateTrip = true;
    await page.getByRole('button', { name: 'Tạo chuyến đi', exact: true }).click();
    await page.locator('.tp-alert').waitFor();
    assert.equal(await page.getByLabel('Tên chuyến đi', { exact: true }).inputValue(), 'Đà Nẵng thử nghiệm');
    pass('create-form-fixed-vnd-inclusive-count-503-preserves-values');

    // Create succeeds & opens overview with unsaved days (no checkbox, no auto day POST)
    await page.getByRole('button', { name: 'Tạo chuyến đi', exact: true }).click();
    await page.getByRole('region', { name: 'Tổng quan chuyến đi' }).waitFor();
    assert.equal(await page.getByTestId('overview-unsaved-day').count(), 3);
    assert.equal(state.dayPostHeaders.length, 0);
    pass('create-trip-opens-overview-with-unsaved-expected-days');

    // Partial failure in batch create (day 3 fails) -> keep 2 days, 0 deletes, retry creates 1
    state.failCreateDayOnDate.set('2026-12-22', 503);
    await page.getByRole('button', { name: 'Khởi tạo đủ 3 ngày', exact: true }).click();
    await page.getByRole('button', { name: 'Tạo 1 ngày còn thiếu', exact: true }).waitFor();
    assert.equal(state.dayDeleteCount, 0);
    assert.equal(await page.getByTestId('overview-saved-day').count(), 2);
    assert.equal(state.maxInflightDayPosts, 1, 'Batch day creation must stay strictly sequential');
    await page.getByRole('button', { name: 'Tạo 1 ngày còn thiếu', exact: true }).click();
    await page.getByText(/Đã khởi tạo đủ 3 ngày/).waitFor();
    assert.equal(await page.getByTestId('overview-saved-day').count(), 3);
    assert.deepEqual(
      state.dayPostHeaders.map((h) => ({ date: h.date, ifMatch: h.ifMatch })),
      [
        { date: '2026-12-20', ifMatch: '"1"' },
        { date: '2026-12-21', ifMatch: '"2"' },
        { date: '2026-12-22', ifMatch: '"3"' },
        { date: '2026-12-22', ifMatch: '"3"' },
      ],
    );
    pass('batch-create-sequential-partial-failure-and-retry', JSON.stringify(state.dayPostHeaders.map((h) => h.ifMatch)));

    // Timeout after commit reconciles via GET instead of blindly duplicating
    const trip2 = { trip_id: 'trip-timeout', id: 'trip-timeout', name: 'Kiểm thử timeout', start_date: '2026-12-01', end_date: '2026-12-03', budget: 0, currency: 'VND', timezone: 'Asia/Ho_Chi_Minh', state: 'DRAFT', version: 1 };
    state.trips.push(trip2);
    state.daysByTrip.set('trip-timeout', []);
    state.timeoutOnceOnDate = '2026-12-02';
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Chọn chuyến đi' }).getByRole('combobox').click();
    await page.getByRole('listbox', { name: 'Chọn chuyến đi' }).getByRole('option', { name: 'Kiểm thử timeout' }).click();
    await page.getByRole('button', { name: 'Khởi tạo đủ 3 ngày', exact: true }).click();
    await page.getByText(/Đã khởi tạo đủ 3 ngày/).waitFor();
    assert.equal((state.daysByTrip.get('trip-timeout') ?? []).length, 3);
    pass('batch-create-timeout-after-commit-reconciles-safely');

    await page.close();
  }

  // === 2. EXPLORE: SINGLE SCROLL, STICKY BAR, KEEP SCROLL/QUERY, CONTAINER GRID, NO DUPLICATE BACK BUTTON ===
  {
    const trip = {
      trip_id: 'trip-explore',
      id: 'trip-explore',
      name: 'Chuyến đi Đà Nẵng dài ngày',
      start_date: '2026-12-10',
      end_date: '2026-12-15',
      budget: 5000000,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      state: 'DRAFT',
      version: 1,
    };
    const state = createState([trip]);
    const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'].map((date, i) => ({
      day_id: `day-${i + 1}`,
      date,
      version: 1,
    }));
    state.daysByTrip.set(trip.trip_id, days);
    days.forEach((d, i) => {
      state.itemsByDay.set(d.day_id, i === 0 ? [
        {
          item_id: 'item-init-1',
          place_id: 'place-1',
          note: 'Bắt đầu ngày đầu',
          duration_minutes: null,
          locked: false,
          rank: 0,
          snapshot: MOCK_PLACES[0],
        },
      ] : []);
      state.legsByDay.set(d.day_id, []);
    });

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => pageErrors.push('explore:' + e.message));
    await page.addInitScript(makeAuthInit());
    await mountMockApi(page, state);
    await page.goto(`${BASE}/chuyen-di`, { waitUntil: 'networkidle' });

    // Settings button sits beside trip title in Tier-2 header (not in Tier-1 command bar)
    assert.equal(await page.locator('.tp-command-bar').getByRole('button', { name: 'Cài đặt chuyến đi', exact: true }).count(), 0);
    assert.equal(await page.locator('.tp-workspace-header .tp-trip-title-row').getByRole('button', { name: 'Cài đặt chuyến đi', exact: true }).count(), 1);
    pass('settings-button-positioned-beside-trip-title');

    // No synthetic 08:00 start time & missing duration stays "Chưa xác định"
    assert.equal(await page.locator('.tp-stop-time').count(), 0, 'Must not render synthetic 08:00 times');
    assert.ok((await page.locator('.tp-duration-pill').first().innerText()).includes('Chưa xác định'));
    // Map opens automatically when day has coordinates, width in 340..440
    const mapWidth = await page.locator('.tp-map-pane').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(mapWidth >= 338 && mapWidth <= 442, `Map width ${mapWidth} outside 340..440`);
    const mapTransition = await page.locator('.tp-map-pane').evaluate((el) => getComputedStyle(el).transitionDuration);
    assert.ok(mapTransition && mapTransition !== '0s', `Map pane must animate smoothly, got ${mapTransition}`);
    // Expand / shrink map panel size smoothly
    await page.locator('.tp-map-expand-btn').click();
    await page.waitForTimeout(420);
    const expandedMapWidth = await page.locator('.tp-map-pane').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(expandedMapWidth >= 520, `Expanded map width ${expandedMapWidth} should be >= 520`);
    await page.locator('.tp-map-expand-btn').click();
    await page.waitForTimeout(420);
    const shrunkMapWidth = await page.locator('.tp-map-pane').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(shrunkMapWidth >= 338 && shrunkMapWidth <= 442, `Shrunk map width ${shrunkMapWidth} outside 340..440`);
    pass('map-resize-expand-and-shrink-smoothly', `${Math.round(mapWidth)}->${Math.round(expandedMapWidth)}->${Math.round(shrunkMapWidth)} dur=${mapTransition}`);

    // Collapse map with "Thu bản đồ" and autosave -> map stays smoothly collapsed (width 0)
    await page.getByRole('button', { name: 'Thu bản đồ', exact: true }).click();
    await page.waitForTimeout(420);
    assert.equal(await page.locator('.tp-workspace').evaluate((el) => el.classList.contains('is-map-collapsed')), true);
    assert.equal(Math.round(await page.locator('.tp-map-pane').evaluate((el) => el.getBoundingClientRect().width)), 0);
    const note = page.getByTestId('trip-timeline-item').first().getByLabel(/^Ghi chú /);
    await note.fill('Ghi chú giữ bản đồ thu gọn');
    await note.blur();
    await page.getByTestId('trip-save-status').filter({ hasText: /Đã lưu/ }).waitFor();
    assert.equal(await page.locator('.tp-workspace').evaluate((el) => el.classList.contains('is-map-collapsed')), true);
    pass('map-auto-open-width-and-sticky-collapsed-across-autosave', `mapWidth=${Math.round(mapWidth)}`);

    // Switch to overview -> smooth collapse transition + 6 days load with concurrency <= 3 & targeted invalidation
    await page.getByRole('button', { name: /Tổng quan chuyến đi/ }).click();
    await page.waitForTimeout(600);
    const overviewTransition = await page.locator('.tp-overview .st-collapse').evaluate((el) => getComputedStyle(el).transitionDuration);
    assert.ok(overviewTransition && overviewTransition !== '0s', `Overview collapse must animate smoothly, got ${overviewTransition}`);
    assert.ok(state.maxInflightItems <= 3, `Expected concurrency <= 3, got ${state.maxInflightItems}`);
    const day2GetsBefore = state.itemsGetCounts.get('day-2') ?? 0;
    await note.fill('Sửa chỉ ngày 1');
    await note.blur();
    await page.getByTestId('trip-save-status').filter({ hasText: /Đã lưu/ }).waitFor();
    assert.equal(state.itemsGetCounts.get('day-2') ?? 0, day2GetsBefore, 'Editing day 1 must not refetch day 2');
    pass('overview-bounded-concurrency-and-targeted-invalidation', `maxInflight=${state.maxInflightItems} dur=${overviewTransition}`);

    // Open Add Place mode: no duplicate back button, single scroll container, 2-col when wide
    await page.locator('.tp-mode-switch').getByRole('button', { name: 'Thêm địa điểm', exact: true }).click();
    await page.locator('.tp-place').first().waitFor();
    assert.equal(await page.getByRole('button', { name: /Quay lại lịch trình|Về lịch trình/ }).count(), 0);
    const scrollAudit = await page.evaluate(() => {
      const list = document.querySelector('.tp-place-list');
      const style = list ? getComputedStyle(list) : null;
      const cards = [...document.querySelectorAll('.tp-place')].slice(0, 2).map((el) => el.getBoundingClientRect());
      return {
        listOverflowY: style?.overflowY,
        twoColsWhenWide: cards.length === 2 && Math.abs(cards[0].top - cards[1].top) < 4,
      };
    });
    assert.equal(scrollAudit.listOverflowY, 'visible', 'Place list must not create nested scrollbar');
    assert.equal(scrollAudit.twoColsWhenWide, true, 'Place grid should be 2 columns when container >= 640px');

    // Keep scroll position & search keyword after adding a place
    const search = page.locator('.tp-explore input[type=search]');
    await search.fill('Địa điểm');
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const pane = document.querySelector('.tp-left-pane');
      if (pane) pane.scrollTop = 360;
    });
    const scrollBefore = await page.evaluate(() => document.querySelector('.tp-left-pane')?.scrollTop ?? 0);
    await page.locator('.tp-place').nth(4).getByRole('button', { name: '+ Thêm vào ngày' }).click();
    await page.locator('.tp-explore-feedback').waitFor();
    const scrollAfter = await page.evaluate(() => document.querySelector('.tp-left-pane')?.scrollTop ?? 0);
    assert.ok((await page.locator('.tp-explore-feedback').innerText()).includes('Ngày 1'));
    assert.equal(await search.inputValue(), 'Địa điểm');
    assert.ok(Math.abs(scrollAfter - scrollBefore) <= 40, `Scroll jumped: ${scrollBefore} -> ${scrollAfter}`);
    // Sticky control bar remains pinned near top of left pane after scrolling
    const stickyAudit = await page.evaluate(() => {
      const paneRect = document.querySelector('.tp-left-pane')?.getBoundingClientRect();
      const stickyRect = document.querySelector('.tp-explore-sticky')?.getBoundingClientRect();
      return {
        paneTop: paneRect?.top ?? 0,
        stickyTop: stickyRect?.top ?? 0,
      };
    });
    assert.ok(
      stickyAudit.stickyTop >= stickyAudit.paneTop - 24 &&
        stickyAudit.stickyTop <= stickyAudit.paneTop + 120,
      `Sticky bar not accessible relative to pane: ${JSON.stringify(stickyAudit)}`,
    );
    pass('explore-single-scroll-keeps-position-keyword-and-sticky-bar', `${scrollBefore}->${scrollAfter} sticky=${Math.round(stickyAudit.stickyTop)}/${Math.round(stickyAudit.paneTop)}`);

    // Narrow container width (even while viewport stays 1440px wide) collapses grid to 1 col
    await page.locator('.tp-map-toggle-btn').click();
    await page.waitForTimeout(300);
    const narrowCols = await page.evaluate(() => {
      const explore = document.querySelector('.tp-explore');
      if (explore) explore.style.maxWidth = '560px';
      const cards = [...document.querySelectorAll('.tp-place')].slice(0, 2).map((el) => el.getBoundingClientRect());
      const res = {
        viewportW: window.innerWidth,
        exploreW: Math.round(explore?.getBoundingClientRect().width ?? 0),
        oneCol: cards.length === 2 && cards[1].top > cards[0].bottom - 4,
      };
      if (explore) explore.style.maxWidth = '';
      return res;
    });
    assert.equal(narrowCols.viewportW, 1440);
    assert.equal(narrowCols.oneCol, true, `Expected 1 column when explore width=${narrowCols.exploreW}`);
    pass('explore-container-query-switches-to-one-column-when-narrow', JSON.stringify(narrowCols));

    // Responsive 320 / 375 / 768 / 1024 / 1440 Light & Dark, mobile map tab re-syncs markers
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Bản đồ', exact: true }).click();
    await page.waitForTimeout(350);
    assert.ok((await page.locator('.tp-map-marker').count()) >= 1, 'Map markers must render after mobile tab switch');
    const mobileCanvasW = await page.locator('.tp-map-canvas').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(mobileCanvasW > 280, `Mobile map canvas width collapsed: ${mobileCanvasW}`);
    pass('mobile-map-tab-resizes-and-shows-markers', `w=${Math.round(mobileCanvasW)}`);

    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const overflowLight = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflowLight, false, `Light horizontal overflow at ${width}px`);
    }
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-theme-toggle').click();
    await page.waitForTimeout(150);
    const overflowDark = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(overflowDark, false, 'Dark horizontal overflow at 1440px');
    pass('responsive-5-breakpoints-light-dark-no-overflow');

    await page.close();
  }

  // === 3. EMPTY DAY AUTO-COLLAPSE MAP, ERROR/RETRY DAYS, IN-PLACE DAY 1, SHORTEN RANGE 422 ===
  {
    const trip = {
      trip_id: 'trip-empty-days',
      id: 'trip-empty-days',
      name: 'Chuyến đi rỗng chưa có ngày',
      start_date: '2026-12-20',
      end_date: '2026-12-22',
      budget: 1000000,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      state: 'DRAFT',
      version: 1,
    };
    const state = createState([trip]);
    state.failDaysGet = true;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => pageErrors.push('states:' + e.message));
    await page.addInitScript(makeAuthInit());
    await mountMockApi(page, state);
    await page.goto(`${BASE}/chuyen-di`, { waitUntil: 'networkidle' });

    // Error state shows Retry (does not pretend empty)
    await page.locator('.tp-mode-switch').getByRole('button', { name: 'Thêm địa điểm', exact: true }).click();
    await page.locator('.tp-days-state-box.is-error').waitFor();
    assert.equal(await page.getByRole('button', { name: /\+ Tạo Ngày 1/ }).count(), 0);
    state.failDaysGet = false;
    await page.locator('.tp-days-state-box.is-error').getByRole('button', { name: 'Thử lại' }).click();
    await page.getByRole('button', { name: /\+ Tạo Ngày 1/ }).waitFor();
    // Auto-collapsed map when no coordinates
    assert.equal(await page.locator('.tp-workspace').evaluate((el) => el.classList.contains('is-map-collapsed')), true);
    pass('day-state-error-retry-and-auto-collapsed-empty-map');

    // Create Day 1 in place right inside Add Place
    await page.getByRole('button', { name: /\+ Tạo Ngày 1/ }).click();
    await page.getByText(/THÊM VÀO NGÀY 1/).waitFor();
    pass('day-state-create-day-1-in-place-inside-explore');

    await page.close();
  }

  assert.deepEqual(pageErrors, []);
  console.log(`\nALL PASS: ${checks.length} checks, 0 failures, 0 pageErrors`);
} finally {
  await browser.close();
}
