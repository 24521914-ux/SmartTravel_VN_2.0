import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = (process.env.LANDING_TEST_URL ?? 'http://127.0.0.1:5179').replace(/\/$/, '');
const SCREENSHOT_DIR = process.env.LANDING_SCREENSHOT_DIR || '';
const TEMPLATE_MANIFEST = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '../src/features/trips/template-stops.json'), 'utf8'),
);
if (SCREENSHOT_DIR) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

const MOCK_PROVINCES = [
  { geographic_unit_id: 'prov-hn', id: 'prov-hn', level: 'PROVINCE', name: 'Hà Nội', name_vi: 'Hà Nội', name_en: 'Hanoi' },
  { geographic_unit_id: 'prov-dn', id: 'prov-dn', level: 'PROVINCE', name: 'Đà Nẵng', name_vi: 'Đà Nẵng', name_en: 'Da Nang' },
  { geographic_unit_id: 'prov-nb', id: 'prov-nb', level: 'PROVINCE', name: 'Ninh Bình', name_vi: 'Ninh Bình', name_en: 'Ninh Binh' },
  { geographic_unit_id: 'prov-qn', id: 'prov-qn', level: 'PROVINCE', name: 'Quảng Ninh', name_vi: 'Quảng Ninh', name_en: 'Quang Ninh' },
  { geographic_unit_id: 'dist-ha', id: 'dist-ha', level: 'DISTRICT', parent_id: 'prov-dn', name: 'Hội An', name_vi: 'Hội An', name_en: 'Hoi An' },
];

const MOCK_DESTINATIONS = [
  { destination_id: 'dest-nb', id: 'dest-nb', name: 'Ninh Bình', name_vi: 'Ninh Bình', name_en: 'Ninh Binh', status: 'ACTIVE', geographic_unit_ids: ['prov-nb'] },
  { destination_id: 'dest-ha', id: 'dest-ha', name: 'Phố cổ Hội An', name_vi: 'Phố cổ Hội An', name_en: 'Hoi An Old Town', status: 'ACTIVE', geographic_unit_ids: ['dist-ha'] },
];

const MOCK_CATEGORIES = [
  { category_id: 'cat-heritage', id: 'cat-heritage', name: 'Di sản & Văn hóa', name_vi: 'Di sản & Văn hóa', name_en: 'Heritage & Culture' },
  { category_id: 'cat-nature', id: 'cat-nature', name: 'Thiên nhiên', name_vi: 'Thiên nhiên', name_en: 'Nature' },
  { category_id: 'cat-food', id: 'cat-food', name: 'Ẩm thực', name_vi: 'Ẩm thực', name_en: 'Cuisine' },
];

const IMAGES = [
  '/images/editorial/ha-long.webp',
  '/images/editorial/hoi-an.webp',
  '/images/editorial/ninh-binh.webp',
  '/images/editorial/da-nang.webp',
  '/images/editorial/da-lat.webp',
  '/images/editorial/hue.webp',
  '/images/editorial/ha-noi.webp',
  '/images/editorial/ho-chi-minh.webp',
  '/images/editorial/marble-mountains.webp',
];

const MOCK_PLACES_PAGE_1 = Array.from({ length: 12 }, (_, i) => ({
  place_id: `place-${i + 1}`,
  id: `place-${i + 1}`,
  external_id: `osm-place-${i + 1}`,
  name: [
    'Vịnh Hạ Long', 'Phố cổ Hội An', 'Tam Cốc - Bích Động', 'Bãi biển Mỹ Khê',
    'Hồ Xuân Hương Đà Lạt', 'Đại Nội Huế', 'Hồ Hoàn Kiếm Hà Nội', 'Dinh Độc Lập Hồ Chí Minh',
    'Ngũ Hành Sơn Đà Nẵng', 'Văn Miếu Quốc Tử Giám', 'Cầu Rồng Đà Nẵng', 'Đồi chè Cầu Đất Đà Lạt',
  ][i],
  name_en: [
    'Ha Long Bay', 'Hoi An Old Town', 'Tam Coc', 'My Khe Beach',
    'Xuan Huong Lake', 'Imperial City Hue', 'Hoan Kiem Lake', 'Independence Palace',
    'Marble Mountains', 'Temple of Literature', 'Dragon Bridge', 'Cau Dat Tea Hill',
  ][i],
  address: [
    'Quảng Ninh', 'Hội An, Đà Nẵng', 'Ninh Bình', 'Đà Nẵng',
    'Đà Lạt, Lâm Đồng', 'Huế', 'Hà Nội', 'Hồ Chí Minh',
    'Đà Nẵng', 'Hà Nội', 'Đà Nẵng', 'Đà Lạt',
  ][i],
  description: 'Điểm đến du lịch tiêu biểu của Việt Nam với cảnh quan đặc sắc và trải nghiệm bản địa phong phú.',
  category_id: MOCK_CATEGORIES[i % 3].category_id,
  category_name: MOCK_CATEGORIES[i % 3].name,
  category_name_en: MOCK_CATEGORIES[i % 3].name_en,
  geographic_unit_id: ['prov-qn', 'prov-dn', 'prov-nb', 'prov-dn', 'prov-dn', 'prov-dn', 'prov-hn', 'prov-hn', 'prov-dn', 'prov-hn', 'prov-dn', 'prov-dn'][i],
  image_url: IMAGES[i % IMAGES.length],
  rating_avg: i === 11 ? null : Number((4.5 + (i % 5) * 0.1).toFixed(1)),
  review_count: i === 11 ? 0 : 12 + i * 3,
  price_min: i === 10 ? 0 : i === 11 ? null : 50000 * (i + 1),
  price_max: i === 10 ? 0 : i === 11 ? null : 150000 * (i + 1),
  currency: 'VND',
  latitude: 16.0 + i * 0.2,
  longitude: 108.0 + i * 0.1,
  version: 1,
}));

const MOCK_PLACES_PAGE_2 = [
  {
    place_id: 'place-13',
    id: 'place-13',
    external_id: 'osm-place-13',
    name: 'Tràng An Ninh Bình',
    name_en: 'Trang An Ninh Binh',
    address: 'Ninh Bình',
    description: 'Quần thể danh thắng Tràng An được UNESCO công nhận.',
    category_id: 'cat-nature',
    category_name: 'Thiên nhiên',
    category_name_en: 'Nature',
    geographic_unit_id: 'prov-nb',
    image_url: '/images/editorial/ninh-binh.webp',
    rating_avg: 4.8,
    review_count: 45,
    price_min: 250000,
    price_max: 250000,
    currency: 'VND',
    latitude: 20.25,
    longitude: 105.92,
    version: 1,
  },
];

const MOCK_REVIEWS = [
  { review_id: 'rev-1', content: 'Cảnh sắc tuyệt đẹp vào sáng sớm, thuyền trôi rất êm và không khí trong lành.', rating: 5, author_name: 'Nguyễn Ngọc Lan' },
  { review_id: 'rev-2', content: 'Phố cổ lên đèn lung linh, đồ ăn địa phương ngon và người dân thân thiện.', rating: 4.5, author_name: 'Trần Quang Minh' },
];

async function setupMockApi(page, {
  rejectStaleBearer = false,
  authenticatedUser = null,
  trips = [],
  placesOverride = null,
  allowLogin = false,
  delayPlacesMs = 0,
  onTripPost = null,
  serverSkippedOnCreate = null,
} = {}) {
  let loggedIn = Boolean(authenticatedUser);
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request();
    const reqUrl = new URL(req.url());
    const authHeader = req.headers()['authorization'];

    if (reqUrl.pathname.endsWith('/auth/policy')) {
      return route.fulfill({ json: { email_verification_required: false } });
    }
    if (allowLogin && reqUrl.pathname.endsWith('/auth/login') && req.method() === 'POST') {
      loggedIn = true;
      return route.fulfill({
        json: {
          access_token: 'mock-login-access-token',
          refresh_token: 'mock-login-refresh-token',
          token_type: 'Bearer',
          expires_in: 3600,
        },
      });
    }
    if (reqUrl.pathname.endsWith('/auth/refresh')) {
      return route.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'Expired' } });
    }
    if (rejectStaleBearer && authHeader && authHeader.includes('stale-token')) {
      return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: 'Stale bearer' } });
    }
    if (reqUrl.pathname.endsWith('/api/v1/me') || reqUrl.pathname.endsWith('/users/me') || reqUrl.pathname.endsWith('/auth/me')) {
      if (loggedIn) {
        return route.fulfill({
          json: authenticatedUser ?? { user_id: 'user-login-1', email: 'guest@smarttravel.vn', display_name: 'Khách Đăng Nhập', roles: ['USER'], version: 1 },
        });
      }
      return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: 'Guest' } });
    }
    if (reqUrl.pathname.endsWith('/me/kyc-status')) {
      return route.fulfill({ json: { account_type: 'USER', kyc_status: 'NONE' } });
    }
    if (reqUrl.pathname.endsWith('/me/trips')) {
      if (req.method() === 'POST') {
        const payload = req.postDataJSON();
        const idemKey = req.headers()['idempotency-key'] ?? '';
        await new Promise(r => setTimeout(r, 80));
        onTripPost?.(payload, idemKey);
        const requestedCount = Array.isArray(payload.days)
          ? payload.days.reduce((sum, d) => sum + (Array.isArray(d.items) ? d.items.length : 0), 0)
          : 0;
        const skipped = serverSkippedOnCreate ?? [];
        return route.fulfill({
          status: 201,
          json: {
            trip_id: 'trip-created-1',
            id: 'trip-created-1',
            ...payload,
            requested_count: requestedCount,
            added_count: Math.max(0, requestedCount - skipped.length),
            skipped_places: skipped,
            state: 'DRAFT',
            version: 1,
          },
        });
      }
      return route.fulfill({ json: { items: trips, next_cursor: null } });
    }
    if (/\/trips\/[^/]+$/.test(reqUrl.pathname) && req.method() === 'GET') {
      const id = reqUrl.pathname.split('/').pop();
      const found = trips.find(t => (t.trip_id ?? t.id) === id) ?? {
        trip_id: id,
        id,
        name: 'Chuyến đi đã lưu',
        start_date: '2026-08-10',
        end_date: '2026-08-12',
        state: 'DRAFT',
        version: 1,
      };
      return route.fulfill({ json: found });
    }
    if (/\/trips\/[^/]+\/(days|destinations|transfers)$/.test(reqUrl.pathname)) {
      if (req.method() === 'POST') {
        return route.fulfill({ status: 201, json: { id: 'seg-1', version: 2 } });
      }
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (reqUrl.pathname.endsWith('/places')) {
      if (delayPlacesMs > 0) await new Promise(r => setTimeout(r, delayPlacesMs));
      if (placesOverride) {
        return route.fulfill({ json: { items: placesOverride, next_cursor: null } });
      }
      const q = (reqUrl.searchParams.get('q') || '').toLowerCase();
      const cat = reqUrl.searchParams.get('categoryId') || '';
      const geo = reqUrl.searchParams.get('geographicUnitId') || '';
      const cursor = reqUrl.searchParams.get('cursor') || '';
      if (cursor === 'cursor-page-2') {
        return route.fulfill({ json: { items: MOCK_PLACES_PAGE_2, next_cursor: null } });
      }
      const all = [...MOCK_PLACES_PAGE_1, ...MOCK_PLACES_PAGE_2];
      const filtered = all.filter(p => {
        if (q && !`${p.name} ${p.name_en} ${p.address}`.toLowerCase().includes(q)) return false;
        if (cat && p.category_id !== cat) return false;
        if (geo && p.geographic_unit_id !== geo) return false;
        return true;
      });
      const isUnfiltered = !q && !cat && !geo;
      return route.fulfill({
        json: {
          items: isUnfiltered ? MOCK_PLACES_PAGE_1 : filtered,
          next_cursor: isUnfiltered ? 'cursor-page-2' : null,
        },
      });
    }
    if (reqUrl.pathname.includes('/places/') && reqUrl.pathname.endsWith('/reviews')) {
      return route.fulfill({ json: { items: MOCK_REVIEWS } });
    }
    if (/\/places\/place-\d+$/.test(reqUrl.pathname)) {
      const id = reqUrl.pathname.split('/').pop();
      const found = [...MOCK_PLACES_PAGE_1, ...MOCK_PLACES_PAGE_2].find(p => p.place_id === id) || MOCK_PLACES_PAGE_1[0];
      return route.fulfill({ json: found });
    }
    if (reqUrl.pathname.endsWith('/categories')) return route.fulfill({ json: { items: MOCK_CATEGORIES } });
    if (reqUrl.pathname.endsWith('/destinations')) return route.fulfill({ json: { items: MOCK_DESTINATIONS } });
    if (reqUrl.pathname.endsWith('/geographic-units')) return route.fulfill({ json: { items: MOCK_PROVINCES } });
    return route.fulfill({ json: { items: [] } });
  });
}

async function saveShot(page, name) {
  if (!SCREENSHOT_DIR) return;
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`), fullPage: false });
}

const checks = [];
const pageErrors = [];
function check(name, condition, detail = '') {
  assert.ok(condition, `${name}${detail ? ' -> ' + detail : ''}`);
  checks.push(name);
  console.log(`PASS | ${name}${detail ? ' -> ' + detail : ''}`);
}

const browser = await chromium.launch();
try {
  // === 1. DESKTOP (1440x900) COMPACT HERO, EMBEDDED SEARCH, SINGLE GUIDE & NAV ===
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => pageErrors.push(e.message));
  await setupMockApi(page);

  await page.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);

  await saveShot(page, 'landing-1440-light');

  check('desktop-1440-no-overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  // Header nav: strictly 4 items, no "Bản đồ", no overlap with H1
  const headerAudit = await page.evaluate(() => {
    const header = document.querySelector('header');
    const h1 = document.getElementById('journey-title');
    const primaryLabels = [...document.querySelectorAll('header nav button')].map(el => el.textContent?.trim());
    const headerRect = header?.getBoundingClientRect();
    const h1Rect = h1?.getBoundingClientRect();
    return {
      primaryLabels,
      hasMapInNav: primaryLabels.includes('Bản đồ'),
      headerBottom: headerRect ? Math.round(headerRect.bottom) : 0,
      h1Top: h1Rect ? Math.round(h1Rect.top) : 0,
    };
  });
  check('header-primary-order-without-map',
    !headerAudit.hasMapInNav &&
    JSON.stringify(headerAudit.primaryLabels) === JSON.stringify(['Khám phá', 'Gợi ý', 'Chuyến đi', 'Bộ sưu tập']),
    JSON.stringify(headerAudit.primaryLabels));
  check('header-does-not-overlap-hero-title', headerAudit.headerBottom <= headerAudit.h1Top,
    `headerBottom=${headerAudit.headerBottom} h1Top=${headerAudit.h1Top}`);
  check('header-no-legacy-more-dropdown', (await page.locator('.more-toggle').count()) === 0);

  // Compact page height (much shorter than old 4862px)
  const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  check('compact-landing-height', docHeight < 3600, `scrollHeight=${docHeight}`);

  // Embedded search bar inside hero with #destination-search + Primary button
  check('hero-embedded-destination-search', await page.locator('#destination-search').isVisible());
  check('hero-playfair-accent-present', await page.locator('#journey-title em').isVisible());
  check('hero-line-rise-visible-opacity-1', await page.locator('.ev-line-rise').evaluate(el => Number(getComputedStyle(el).opacity) === 1));

  // Featured spot opens detail & back returns to landing
  await page.getByRole('button', { name: /Phố cổ Hội An/i }).first().click();
  await page.waitForTimeout(300);
  check('hero-featured-opens-detail', await page.getByRole('button', { name: /Quay lại/i }).first().isVisible());
  await page.getByRole('button', { name: /Quay lại/i }).first().click();
  await page.waitForTimeout(250);
  check('place-detail-back-returns-to-landing', await page.locator('.explore-voyage').isVisible());

  // Direct /ban-do route works
  await page.goto(BASE + '/ban-do', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  check('direct-map-route-still-works',
    new URL(page.url()).pathname === '/ban-do' &&
    !(await page.locator('h1:has-text("Không tìm thấy trang")').count()));
  await page.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Category pill filters places
  await page.locator('.explore-categories button').nth(1).click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();
  check('category-pill-filters-places', (await page.locator('.explore-categories button').nth(1).getAttribute('aria-pressed')) === 'true');
  await page.locator('.explore-categories button').first().click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Load more expands grid in-place
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor();
  const initialGridCards = await page.locator('#diem-den .place-card').count();
  await page.locator('.journey-more button').click();
  await page.waitForTimeout(300);
  const expandedGridCards = await page.locator('#diem-den .place-card').count();
  check('load-more-expands-grid-in-place',
    new URL(page.url()).pathname === '/kham-pha' && expandedGridCards > initialGridCards,
    `${initialGridCards} -> ${expandedGridCards}`);

  // Single merged guide section with 3 steps; navigation lives in header/hero only
  const guideAudit = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('.ev-guide-section')];
    return {
      count: sections.length,
      steps: sections[0]?.querySelectorAll('ol li').length ?? 0,
      buttons: sections[0]?.querySelectorAll('button').length ?? 0,
      hasPlanTitle: Boolean(document.getElementById('plan-title')),
    };
  });
  check('single-merged-guide-section',
    guideAudit.count === 1 && guideAudit.steps === 3 && guideAudit.buttons === 0 && guideAudit.hasPlanTitle,
    JSON.stringify(guideAudit));

  // Header and hero lead to Collections & Recommendations
  await page.locator('#app-navigation').getByRole('button', { name: 'Bộ sưu tập', exact: true }).click();
  await page.waitForTimeout(250);
  check('header-navigates-to-collections', new URL(page.url()).pathname === '/bo-suu-tap');
  await page.locator('.brand-badge').click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  await page.getByRole('button', { name: 'Xem gợi ý', exact: true }).click();
  await page.waitForTimeout(250);
  check('hero-cta-navigates-to-recommendations', new URL(page.url()).pathname === '/goi-y');
  await page.locator('.brand-badge').click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Scroll reveals zero stuck
  await page.locator('.ev-guide-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await page.locator('#confidence-title').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const stuckReveals = await page.evaluate(() =>
    [...document.querySelectorAll('[data-ev-reveal]')].filter(el => !el.classList.contains('is-revealed')).length);
  check('all-scroll-reveals-triggered', stuckReveals === 0, `stuck=${stuckReveals}`);

  // Community testimonial switches review
  const t1 = await page.locator('.ev-testimonial-quote p').first().innerText();
  await page.locator('.ev-testimonial-nav button').nth(1).click();
  await page.waitForTimeout(150);
  const t2 = await page.locator('.ev-testimonial-quote p').first().innerText();
  check('community-testimonial-switches-review', t1 !== t2);

  // Dark theme & EN locale check
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.locator('.preference-theme').click();
  await page.waitForTimeout(200);
  check('theme-toggle-dark', (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'dark');
  await saveShot(page, 'landing-1440-dark');
  await page.locator('.preference-theme').click();

  await page.locator('.preference-locale').click();
  await page.waitForTimeout(250);
  const navEn = await page.locator('header nav button').allInnerTexts();
  check('locale-en-translates-header-and-hero',
    navEn.some(t => /Explore/i.test(t)) &&
    (await page.getByRole('button', { name: /Search places/i }).isVisible()),
    `nav=${JSON.stringify(navEn)}`);
  await page.locator('.preference-locale').click();
  await page.waitForTimeout(200);

  // Hero CTA -> /chuyen-di (Guest flow)
  await page.getByRole('button', { name: 'Tạo lịch trình', exact: true }).click();
  await page.waitForTimeout(400);
  check('hero-cta-navigates-to-trip-suggestions',
    new URL(page.url()).pathname === '/chuyen-di' &&
    (await page.locator('#goi-y-lich-trinh').isVisible()));

  const guestOrder = await page.evaluate(() => {
    const sug = document.getElementById('goi-y-lich-trinh');
    const gate = document.getElementById('trip-auth-title');
    if (!sug || !gate) return false;
    return Boolean(sug.compareDocumentPosition(gate) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  check('guest-suggestions-before-auth-gate', guestOrder);

  await page.locator('#goi-y-lich-trinh button', { hasText: /Xem lịch trình/i }).first().click();
  await page.locator('#ts-preview-heading').waitFor({ state: 'visible', timeout: 5000 });
  check('guest-trip-suggestion-preview-opens', await page.locator('#ts-preview-heading').isVisible());

  await page.locator('#ts-preview-heading').locator('xpath=ancestor::div[@role="region"]').getByRole('button', { name: /Dùng mẫu này/i }).click();
  await page.waitForTimeout(350);
  const guestIntent = await page.evaluate(() => sessionStorage.getItem('smarttravel.pendingTripTemplate'));
  check('guest-start-plan-saves-intent-and-redirects',
    new URL(page.url()).pathname === '/tai-khoan' && Boolean(guestIntent),
    `intent=${guestIntent}`);
  await page.close();

  // === 2. AUTHENTICATED TRIPS ===
  let postTripCalls = 0;
  const authEmpty = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  authEmpty.on('pageerror', e => pageErrors.push('authEmpty:' + e.message));
  await setupMockApi(authEmpty, {
    authenticatedUser: { user_id: 'user-1', email: 'khachhang@smarttravel.vn', display_name: 'Nguyễn Hoàng Minh Khang Thành Đạt', roles: ['USER'], version: 1 },
    trips: [],
    onTripPost: () => { postTripCalls++; },
  });
  await authEmpty.addInitScript(() => {
    localStorage.setItem('smarttravel.auth', JSON.stringify({ access_token: 'mock-valid-access-token', refresh_token: 'mock-valid-refresh-token', token_type: 'Bearer', expires_in: 3600 }));
  });
  await authEmpty.goto(BASE + '/chuyen-di', { waitUntil: 'networkidle' });
  await authEmpty.locator('#goi-y-lich-trinh').waitFor({ timeout: 10000 });
  check('auth-long-name-header-no-overflow', await authEmpty.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('auth-empty-trips-shows-reference-suggestions', (await authEmpty.locator('#goi-y-lich-trinh').innerText()).includes('Mẫu tham khảo'));
  await authEmpty.close();

  // === 2b. PHASE 4 Y6 TEMPLATE-TO-TRIP: 4 templates / 30 stops, 1-date dialog default tomorrow, double-click idempotency, skipped banner, guest login redirect ===
  {
    const nbTpl = TEMPLATE_MANIFEST[0];
    const totalStopsInManifest = TEMPLATE_MANIFEST.reduce(
      (s, t) => s + t.days.reduce((sd, d) => sd + d.stops.length, 0),
      0,
    );
    check('template-manifest-has-4-templates-30-stops',
      TEMPLATE_MANIFEST.length === 4 && totalStopsInManifest === 30,
      `templates=${TEMPLATE_MANIFEST.length} stops=${totalStopsInManifest}`);

    // Match 5 of 6 stops in Ninh Binh template (skip stop #6 client-side)
    const nbStops = nbTpl.days.flatMap(d => d.stops);
    const matchingPlaces = nbStops.slice(0, 5).map((st, idx) => ({
      place_id: `10000000-0000-4000-8000-00000000010${idx + 1}`,
      name: st.name_vi,
      name_en: st.name_en,
      latitude: st.latitude,
      longitude: st.longitude,
      currency: 'VND',
      status: 'PUBLISHED',
      version: 1,
    }));

    const tripPosts = [];
    const guestFlowPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    guestFlowPage.on('pageerror', e => pageErrors.push('y6-guest:' + e.message));
    await setupMockApi(guestFlowPage, {
      allowLogin: true,
      delayPlacesMs: 180,
      placesOverride: matchingPlaces,
      serverSkippedOnCreate: [{ place_id: matchingPlaces[4].place_id, name: nbStops[4].name_vi }],
      onTripPost: (payload, idemKey) => tripPosts.push({ payload, idemKey }),
    });

    await guestFlowPage.goto(BASE + '/chuyen-di', { waitUntil: 'networkidle' });
    check('y6-renders-all-4-template-cards', (await guestFlowPage.locator('#goi-y-lich-trinh article').count()) === 4);

    // Guest clicks "Dùng mẫu này" on Ninh Binh -> redirects to /tai-khoan preserving template
    await guestFlowPage.getByTestId('trip-template-card-ninh-binh-2d').getByRole('button', { name: 'Dùng mẫu này', exact: true }).click();
    await guestFlowPage.waitForTimeout(250);
    check('y6-guest-redirect-to-account-preserves-template',
      new URL(guestFlowPage.url()).pathname === '/tai-khoan' &&
      (await guestFlowPage.evaluate(() => sessionStorage.getItem('smarttravel.pendingTripTemplate'))) === 'ninh-binh-2d');

    // Login -> automatically navigates back to /chuyen-di, waits for delayed Catalog places, opens 1-date dialog
    await guestFlowPage.locator('input[name="email"]').fill('guest@smarttravel.vn');
    await guestFlowPage.locator('input[name="password"]').fill('StrongPass!1234');
    await guestFlowPage.locator('form button[type="submit"]').click();
    await guestFlowPage.getByTestId('template-create-dialog').waitFor({ timeout: 10000 });
    check('y6-login-auto-returns-and-waits-for-catalog',
      new URL(guestFlowPage.url()).pathname === '/chuyen-di' &&
      (await guestFlowPage.evaluate(() => sessionStorage.getItem('smarttravel.pendingTripTemplate'))) === null);

    // Default start date is tomorrow in Asia/Ho_Chi_Minh
    const expectedTomorrow = await guestFlowPage.evaluate(() => {
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
      const [y, m, d] = today.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + 1));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    });
    const actualStart = await guestFlowPage.getByTestId('template-start-date-input').inputValue();
    check('y6-template-dialog-defaults-to-tomorrow', actualStart === expectedTomorrow, `${actualStart} vs ${expectedTomorrow}`);
    check('y6-template-dialog-only-asks-start-date', (await guestFlowPage.getByTestId('template-create-dialog').locator('input').count()) === 1);

    // Rapid double click submit -> only ONE POST /me/trips with one stable Idempotency-Key
    const submitBtn = guestFlowPage.getByTestId('template-create-submit');
    await submitBtn.evaluate(el => {
      el.click();
      el.click();
    });
    await guestFlowPage.waitForURL(/\/chuyen-di\/trip-created-1/, { timeout: 10000 });
    check('y6-double-click-sends-single-idempotent-post',
      tripPosts.length === 1 &&
      Boolean(tripPosts[0].idemKey) &&
      tripPosts[0].payload.default_transport_mode === 'MOTORBIKE' &&
      tripPosts[0].payload.days.length === 2,
      `posts=${tripPosts.length} key=${Boolean(tripPosts[0]?.idemKey)}`);

    const toastText = await guestFlowPage.locator('[role="status"]').allInnerTexts();
    check('y6-skipped-places-banner-shown',
      toastText.some(t => t.includes('Đã thêm 4/6 địa điểm') && t.includes(nbStops[5].name_vi)),
      JSON.stringify(toastText));
    await guestFlowPage.close();
  }

  // === 3. RESPONSIVE BREAKPOINTS (1024, 768, 375) LIGHT + DARK ===
  for (const bp of [
    { name: '1024', width: 1024, height: 768 },
    { name: '768', width: 768, height: 1024 },
    { name: '375', width: 375, height: 812 },
  ]) {
    const p = await browser.newPage({ viewport: { width: bp.width, height: bp.height } });
    p.on('pageerror', e => pageErrors.push(`bp-${bp.name}:` + e.message));
    await setupMockApi(p);
    await p.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
    await p.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
    await p.waitForTimeout(250);
    const metrics = await p.evaluate(() => {
      const header = document.querySelector('header')?.getBoundingClientRect();
      const h1 = document.getElementById('journey-title')?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        headerClear: Boolean(header && h1 && header.bottom <= h1.top),
      };
    });
    check(`bp-${bp.name}-light-no-overflow-and-clear-header`, !metrics.overflow && metrics.headerClear, JSON.stringify(metrics));

    if (bp.width === 375) {
      await p.locator('.mobile-menu-btn').click();
      await p.waitForTimeout(200);
      const mobileItems = await p.locator('#mobile-navigation-sheet nav button').allInnerTexts();
      check('bp-375-mobile-menu-excludes-map',
        (await p.locator('#mobile-navigation-sheet').isVisible()) && !mobileItems.some(t => /Bản đồ|Map/i.test(t)));
      await p.keyboard.press('Escape');
      await p.waitForTimeout(250);
      check('bp-375-mobile-menu-closes-on-escape', !(await p.locator('#mobile-navigation-sheet').isVisible()));
    }

    if (bp.width < 640) {
      // Mobile header keeps "Đăng nhập" visible; theme lives in the menu Sheet
      check(`bp-${bp.name}-login-visible-in-header`, await p.locator('.nav-auth-btn').isVisible());
      await p.locator('.mobile-menu-btn').click();
      await p.locator('#mobile-navigation-sheet').getByRole('button', { name: 'Sáng', exact: true }).click();
      await p.keyboard.press('Escape');
    } else {
      await p.locator('.preference-theme').click();
    }
    await p.waitForTimeout(150);
    check(`bp-${bp.name}-dark-no-overflow`,
      (await p.evaluate(() =>
        document.documentElement.getAttribute('data-theme') === 'dark' &&
        document.documentElement.scrollWidth <= window.innerWidth)));
    await p.close();
  }

  // === 4. STALE JWT RECOVERY ===
  const stalePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  stalePage.on('pageerror', e => pageErrors.push('stale:' + e.message));
  await setupMockApi(stalePage, { rejectStaleBearer: true });
  await stalePage.addInitScript(() => {
    localStorage.setItem('smarttravel.auth', JSON.stringify({ access_token: 'stale-token-expired', refresh_token: 'stale-refresh', token_type: 'Bearer', expires_in: 600 }));
  });
  await stalePage.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await stalePage.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
  const staleCards = await stalePage.locator('#diem-den .place-card').count();
  check('stale-jwt-recovers-public-landing-catalog', staleCards > 0, `cards=${staleCards}`);
  await stalePage.close();

  // === 5. REDUCED MOTION ===
  const rm = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await rm.emulateMedia({ reducedMotion: 'reduce' });
  await setupMockApi(rm);
  await rm.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await rm.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
  const rmAudit = await rm.evaluate(() => ({
    lineAnim: getComputedStyle(document.querySelector('.ev-line-rise')).animationName,
    hiddenReveals: [...document.querySelectorAll('[data-ev-reveal]')].filter(el => Number(getComputedStyle(el).opacity) < 1).length,
  }));
  check('reduced-motion-disables-animations', rmAudit.lineAnim === 'none' && rmAudit.hiddenReveals === 0, JSON.stringify(rmAudit));
  await rm.close();

  check('zero-page-errors', pageErrors.length === 0, JSON.stringify(pageErrors));
  console.log(`\nALL PASS: ${checks.length} checks, 0 failures, 0 pageErrors`);
} finally {
  await browser.close();
}
