import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = (process.env.LANDING_TEST_URL ?? 'http://127.0.0.1:5179').replace(/\/$/, '');
const SCREENSHOT_DIR = process.env.LANDING_SCREENSHOT_DIR || '';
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
  onTripPost = null,
} = {}) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request();
    const reqUrl = new URL(req.url());
    const authHeader = req.headers()['authorization'];

    if (reqUrl.pathname.endsWith('/auth/refresh')) {
      return route.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'Expired' } });
    }
    if (rejectStaleBearer && authHeader && authHeader.includes('stale-token')) {
      return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: 'Stale bearer' } });
    }
    if (reqUrl.pathname.endsWith('/api/v1/me') || reqUrl.pathname.endsWith('/users/me') || reqUrl.pathname.endsWith('/auth/me')) {
      if (authenticatedUser) return route.fulfill({ json: authenticatedUser });
      return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: 'Guest' } });
    }
    if (reqUrl.pathname.endsWith('/me/kyc-status')) {
      return route.fulfill({ json: { account_type: 'USER', kyc_status: 'NONE' } });
    }
    if (reqUrl.pathname.endsWith('/me/trips')) {
      if (req.method() === 'POST') {
        const payload = req.postDataJSON();
        onTripPost?.(payload);
        return route.fulfill({
          status: 201,
          json: {
            trip_id: 'trip-created-1',
            id: 'trip-created-1',
            ...payload,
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
  // === 1. DESKTOP (1440x900) REDESIGNED LANDING, HERO GALLERY, 3 ACTIONS & NAV ===
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => pageErrors.push(e.message));
  await setupMockApi(page);

  await page.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);

  await saveShot(page, 'landing-1440-light');

  check('desktop-1440-no-overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  // Header nav: no "Bản đồ", exact primary order, no overlap with H1
  const headerAudit = await page.evaluate(() => {
    const header = document.querySelector('header');
    const h1 = document.getElementById('journey-title');
    const primaryLabels = [...document.querySelectorAll('.liquid-nav-primary button[data-tab-id]')].map(el => el.textContent?.trim());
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

  // Overflow "Thêm" menu also has NO "Bản đồ"
  await page.locator('.more-toggle').click();
  await page.waitForTimeout(150);
  const moreItems = await page.locator('#additional-navigation button').allInnerTexts();
  check('header-more-dropdown-excludes-map', !moreItems.some(t => /Bản đồ|Map/i.test(t)), JSON.stringify(moreItems));
  await page.keyboard.press('Escape');

  // Old Ha Long hero & removed sections are completely gone
  const removedAudit = await page.evaluate(() => ({
    oldHeroPhoto: document.querySelectorAll('.journey-hero-photo').length,
    oldHeroMeta: document.querySelectorAll('.ev-hero-meta').length,
    ticker: document.querySelectorAll('.ev-ticker').length,
    moods: document.querySelectorAll('.ev-moods').length,
    itineraryTrack: document.querySelectorAll('.ev-itinerary-track').length,
    fieldNotes: document.querySelectorAll('.ev-notes-grid').length,
    finale: document.querySelectorAll('.ev-finale').length,
    newsletter: document.querySelectorAll('.ev-newsletter-band').length,
    floatRating: document.querySelectorAll('.ev-float-rating').length,
    trustGrid: document.querySelectorAll('.ev-trust-grid').length,
  }));
  check('removed-sections-completely-absent',
    Object.values(removedAudit).every(count => count === 0),
    JSON.stringify(removedAudit));

  // Hero 2-region layout + 3 primary buttons on one row on 1440px
  const heroLayout = await page.evaluate(() => {
    const copy = document.querySelector('.ev-hero-copy')?.getBoundingClientRect();
    const gallery = document.querySelector('.ev-hero-gallery-wrap')?.getBoundingClientRect();
    const btns = [...document.querySelectorAll('.ev-hero-actions > a, .ev-hero-actions > button')].map(el => ({
      text: el.textContent?.trim(),
      y: Math.round(el.getBoundingClientRect().y),
      h: Math.round(el.getBoundingClientRect().height),
    }));
    return {
      twoColumns: Boolean(copy && gallery && copy.right <= gallery.left + 4),
      btns,
      oneRow: btns.length === 3 && Math.max(...btns.map(b => b.y)) - Math.min(...btns.map(b => b.y)) <= 4,
    };
  });
  check('hero-desktop-two-regions', heroLayout.twoColumns);
  check('hero-three-actions-order-and-single-row',
    heroLayout.oneRow &&
    heroLayout.btns[0]?.text === 'Khám phá điểm đến' &&
    heroLayout.btns[1]?.text === 'Tạo lịch trình' &&
    heroLayout.btns[2]?.text === 'Xem gợi ý AI',
    JSON.stringify(heroLayout.btns));

  // Sliding gallery interactions: card expansion, Prev/Next 44x44 buttons, keyboard arrows, card select vs open
  const galleryInitial = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ev-gallery-card')];
    const activeW = cards[0]?.getBoundingClientRect().width ?? 0;
    const otherW = cards[1]?.getBoundingClientRect().width ?? 0;
    const arrows = [...document.querySelectorAll('.ev-gallery-arrow')].map(b => ({
      type: b.getAttribute('type'),
      w: Math.round(b.getBoundingClientRect().width),
      h: Math.round(b.getBoundingClientRect().height),
    }));
    return { count: cards.length, activeW, otherW, arrows };
  });
  check('hero-gallery-five-cards-active-expanded',
    galleryInitial.count === 5 && galleryInitial.activeW > galleryInitial.otherW * 1.8,
    `activeW=${Math.round(galleryInitial.activeW)} otherW=${Math.round(galleryInitial.otherW)}`);
  check('hero-gallery-arrows-button-type-and-44px',
    galleryInitial.arrows.length === 2 && galleryInitial.arrows.every(a => a.type === 'button' && a.w >= 44 && a.h >= 44),
    JSON.stringify(galleryInitial.arrows));

  // Hero travel motifs SVG & Mist Sky Light background present
  const motifAudit = await page.evaluate(() => ({
    dots: document.querySelectorAll('.ev-hero-pattern-dots').length,
    svg: document.querySelectorAll('.ev-hero-motifs').length,
    contours: document.querySelectorAll('.ev-motif-contour').length,
    route: document.querySelectorAll('.ev-motif-route').length,
    compass: document.querySelectorAll('.ev-motif-compass').length,
    heroBg: getComputedStyle(document.querySelector('.ev-hero-split')).backgroundImage,
  }));
  check('hero-mist-sky-motifs-rendered',
    motifAudit.dots === 1 && motifAudit.svg === 1 && motifAudit.contours >= 3 && motifAudit.route === 1 && motifAudit.compass === 1 &&
    motifAudit.heroBg.includes('243, 249, 252'),
    JSON.stringify({ ...motifAudit, heroBg: motifAudit.heroBg.slice(0, 80) }));

  // Hover-to-select on gallery card 3 (Da Lat) expands automatically WITHOUT clicking or navigating
  await page.locator('.ev-gallery-card').nth(2).hover();
  await page.waitForTimeout(320);
  check('hero-gallery-hover-auto-selects-card',
    (await page.locator('.ev-gallery-counter').innerText()).trim() === '03 / 05' &&
    (await page.locator('.ev-gallery-card').nth(2).evaluate(el => el.classList.contains('is-active'))) &&
    new URL(page.url()).pathname === '/kham-pha');
  await saveShot(page, 'landing-1440-hover-gallery');
  // Move pointer away to avoid triggering hover when checking arrow buttons
  await page.mouse.move(10, 10);
  await page.waitForTimeout(100);
  await page.locator('.ev-gallery-arrow').nth(0).click();
  await page.waitForTimeout(220);
  await page.locator('.ev-gallery-arrow').nth(0).click();
  await page.waitForTimeout(220);

  // Next button -> 02 / 05
  await page.locator('.ev-gallery-arrow').nth(1).click();
  await page.waitForTimeout(260);
  check('hero-gallery-next-button-advances',
    (await page.locator('.ev-gallery-counter').innerText()).trim() === '02 / 05' &&
    (await page.locator('.ev-gallery-card').nth(1).evaluate(el => el.classList.contains('is-active'))));

  // Keyboard ArrowRight -> 03 / 05, ArrowLeft -> 02 / 05
  await page.locator('.ev-gallery-arrow').nth(1).focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  check('hero-gallery-keyboard-arrow-right', (await page.locator('.ev-gallery-counter').innerText()).trim() === '03 / 05');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(200);
  check('hero-gallery-keyboard-arrow-left', (await page.locator('.ev-gallery-counter').innerText()).trim() === '02 / 05');

  // Selecting an inactive card only activates it without leaving landing page; clicking open button opens detail
  await page.locator('.ev-gallery-card').nth(0).locator('.ev-gallery-select').click();
  await page.waitForTimeout(220);
  check('hero-gallery-select-card-stays-on-landing',
    (await page.locator('.ev-gallery-counter').innerText()).trim() === '01 / 05' &&
    (await page.locator('.explore-voyage').isVisible()));

  await page.locator('.ev-gallery-card.is-active .ev-gallery-open').click();
  await page.waitForTimeout(350);
  check('hero-gallery-open-matched-destination-detail', await page.locator('button:has-text("Quay lại")').first().isVisible());
  await page.locator('button:has-text("Quay lại")').first().click();
  await page.waitForTimeout(350);
  check('place-detail-back-returns-to-landing', await page.locator('.explore-voyage').isVisible());

  // Hero 3rd button "Xem gợi ý AI" -> /goi-y
  await page.locator('.ev-hero-actions .ev-hero-tertiary').click();
  await page.waitForTimeout(350);
  check('hero-ai-button-navigates-to-recommendations', new URL(page.url()).pathname === '/goi-y');
  await page.locator('.brand-badge').click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Direct /ban-do route STILL works even though removed from menu
  await page.goto(BASE + '/ban-do', { waitUntil: 'networkidle' });
  await page.waitForTimeout(350);
  check('direct-map-route-still-works',
    new URL(page.url()).pathname === '/ban-do' &&
    !(await page.locator('h1:has-text("Không tìm thấy trang")').count()));
  await page.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Hero 1st button scrolls to #diem-den
  await page.locator('.ev-hero-actions .ev-btn-coral').click();
  await page.waitForTimeout(550);
  check('hero-primary-cta-scrolls-to-destinations', (await page.evaluate(() => window.scrollY)) > 200);

  // Destination search, category filter, and in-place Load More
  await page.locator('.explore-categories button').nth(1).click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();
  check('category-pill-filters-places', (await page.locator('.explore-categories button').nth(1).getAttribute('aria-pressed')) === 'true');
  await page.locator('.explore-categories button').first().click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#diem-den[aria-busy="false"]').waitFor();
  const initialGridCards = await page.locator('#diem-den .place-card-voyage').count();
  await page.locator('.journey-more .ev-pill-dark').click();
  await page.waitForTimeout(300);
  const expandedGridCards = await page.locator('#diem-den .place-card-voyage').count();
  check('load-more-expands-grid-in-place',
    new URL(page.url()).pathname === '/kham-pha' && expandedGridCards > initialGridCards,
    `${initialGridCards} -> ${expandedGridCards}`);

  // 3 Zig-Zag Feature Guide Sections: 3A (Trips: Copy L / Img R), 3B (Collections: Img L / Copy R), 3C (Recommendations: Copy L / Img R)
  const guideSections = page.locator('.ev-guide-section');
  await guideSections.nth(0).scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await saveShot(page, 'landing-1440-guide-3a');
  await guideSections.nth(1).scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await saveShot(page, 'landing-1440-guide-3b');
  await guideSections.nth(2).scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await saveShot(page, 'landing-1440-guide-3c');

  const zigzagAudit = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('.ev-guide-section')].map(sec => {
      const copy = sec.querySelector('.ev-guide-copy')?.getBoundingClientRect();
      const visual = sec.querySelector('.ev-guide-visual')?.getBoundingClientRect();
      return {
        headingId: sec.querySelector('h2')?.id ?? '',
        steps: sec.querySelectorAll('.ev-steps-list li').length,
        buttons: [...sec.querySelectorAll('button, a')].map(b => b.textContent?.trim()),
        copyLeftOfVisual: Boolean(copy && visual && copy.right <= visual.left + 4),
        visualLeftOfCopy: Boolean(copy && visual && visual.right <= copy.left + 4),
      };
    });
    return sections;
  });
  check('three-guide-sections-zigzag-layout',
    zigzagAudit.length === 3 &&
    zigzagAudit[0].headingId === 'plan-title' && zigzagAudit[0].steps === 3 && zigzagAudit[0].buttons[0] === 'Xem gợi ý lịch trình' && zigzagAudit[0].copyLeftOfVisual &&
    zigzagAudit[1].headingId === 'collections-guide-title' && zigzagAudit[1].steps === 3 && zigzagAudit[1].buttons[0] === 'Khám phá Bộ sưu tập' && zigzagAudit[1].visualLeftOfCopy &&
    zigzagAudit[2].headingId === 'recommendations-guide-title' && zigzagAudit[2].steps === 3 && zigzagAudit[2].buttons[0] === 'Mở trang Gợi ý' && zigzagAudit[2].copyLeftOfVisual,
    JSON.stringify(zigzagAudit));

  // Verify 3B CTA -> /bo-suu-tap and 3C CTA -> /goi-y
  await page.locator('.ev-guide-collections .ev-underline-cta').click();
  await page.waitForTimeout(350);
  check('guide-3b-cta-navigates-to-collections', new URL(page.url()).pathname === '/bo-suu-tap');
  await page.locator('.brand-badge').click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  await page.locator('.ev-guide-recommendations .ev-underline-cta').scrollIntoViewIfNeeded();
  await page.locator('.ev-guide-recommendations .ev-underline-cta').click();
  await page.waitForTimeout(350);
  check('guide-3c-cta-navigates-to-recommendations', new URL(page.url()).pathname === '/goi-y');
  await page.locator('.brand-badge').click();
  await page.locator('#diem-den[aria-busy="false"]').waitFor();

  // Scroll through 3A/3B/3C and bottom navy band & check zero stuck [data-ev-reveal]
  for (const sel of ['.ev-guide-section:nth-of-type(3)', '.ev-guide-collections', '.ev-guide-recommendations', '.ev-navy-compact']) {
    const loc = page.locator(sel).first();
    if (await loc.count()) {
      await loc.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
    }
  }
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
  const moreEn = (await page.locator('.more-toggle').innerText()).trim();
  const heroBtnsEn = await page.locator('.ev-hero-actions > a, .ev-hero-actions > button').allInnerTexts();
  check('locale-en-translates-header-and-hero',
    moreEn === 'More' && heroBtnsEn.some(t => /Explore Destinations/i.test(t)),
    `more="${moreEn}" btns=${JSON.stringify(heroBtnsEn)}`);
  await page.locator('.preference-locale').click();
  await page.waitForTimeout(200);

  // Clicking "Xem gợi ý lịch trình" from Landing -> /chuyen-di#goi-y-lich-trinh (Guest flow)
  await page.locator('.ev-guide-section').first().locator('.ev-underline-cta').click();
  await page.waitForTimeout(450);
  check('guide-link-navigates-to-trip-suggestions',
    new URL(page.url()).pathname === '/chuyen-di' &&
    new URL(page.url()).hash === '#goi-y-lich-trinh' &&
    (await page.locator('#goi-y-lich-trinh').isVisible()));

  await saveShot(page, 'trips-guest-suggestions-1440');

  // Guest preview "Xem lịch trình" shows Day 1 / Day 2 details without leaving
  await page.locator('#goi-y-lich-trinh .ts-card .ts-btn-outline').first().click();
  await page.waitForTimeout(250);
  check('guest-trip-suggestion-preview-opens',
    (await page.locator('.ts-detail-panel').isVisible()) &&
    (await page.locator('.ts-detail-day').count()) >= 2);

  // Guest clicks "Bắt đầu lên kế hoạch" -> saves pending template, shows toast, navigates to /tai-khoan
  await page.locator('.ts-detail-panel .ts-btn-primary').click();
  await page.waitForTimeout(350);
  const guestIntent = await page.evaluate(() => sessionStorage.getItem('smarttravel.pendingTripTemplate'));
  const guestToast = await page.locator('[role="alert"], [role="status"]').filter({ hasText: /đăng nhập/i }).count();
  check('guest-start-plan-saves-intent-and-redirects',
    new URL(page.url()).pathname === '/tai-khoan' && Boolean(guestIntent) && guestToast > 0,
    `intent=${guestIntent} toast=${guestToast}`);
  await page.close();

  // === 2. AUTHENTICATED TRIPS: LONG ACCOUNT NAME + EMPTY TRIPS + EXISTING TRIPS ===
  let postTripCalls = 0;
  const authEmpty = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  authEmpty.on('pageerror', e => pageErrors.push('authEmpty:' + e.message));
  await setupMockApi(authEmpty, {
    authenticatedUser: {
      user_id: 'user-1',
      email: 'khachhang@smarttravel.vn',
      display_name: 'Nguyễn Hoàng Minh Khang Thành Đạt',
      roles: ['USER'],
      version: 1,
    },
    trips: [],
    onTripPost: () => { postTripCalls++; },
  });
  await authEmpty.addInitScript(() => {
    localStorage.setItem('smarttravel.auth', JSON.stringify({
      access_token: 'mock-valid-access-token',
      refresh_token: 'mock-valid-refresh-token',
      token_type: 'Bearer',
      expires_in: 3600,
    }));
  });
  await authEmpty.goto(BASE + '/chuyen-di', { waitUntil: 'networkidle' });
  await authEmpty.locator('#goi-y-lich-trinh').waitFor({ timeout: 10000 });
  await authEmpty.waitForTimeout(300);

  check('auth-long-name-header-no-overflow',
    await authEmpty.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('auth-empty-trips-shows-reference-suggestions',
    (await authEmpty.locator('#goi-y-lich-trinh .ts-badge-ref').first().innerText()).includes('MẪU THAM KHẢO') ||
    (await authEmpty.locator('#goi-y-lich-trinh .ts-badge-ref').first().innerText()).includes('Mẫu tham khảo'));

  // Preview does NOT call POST /me/trips
  await authEmpty.locator('#goi-y-lich-trinh .ts-card .ts-btn-outline').first().click();
  await authEmpty.waitForTimeout(200);
  check('auth-preview-does-not-mutate-trips', postTripCalls === 0 && (await authEmpty.locator('.ts-detail-panel').isVisible()));

  // Clicking "Bắt đầu lên kế hoạch" from a scrolled-down suggestions section scrolls smoothly back to the pre-filled form WITHOUT calling POST /me/trips yet
  await authEmpty.evaluate(() => {
    const scroller = document.querySelector('.tp-suggestions-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  });
  await authEmpty.locator('.ts-detail-panel .ts-btn-primary').click();
  await authEmpty.waitForFunction(() => {
    const scroller = document.querySelector('.tp-suggestions-scroll');
    return !scroller || scroller.scrollTop <= 4;
  }, { timeout: 3000 });
  await authEmpty.waitForTimeout(150);
  const prefill = await authEmpty.evaluate(() => {
    const form = document.querySelector('.tp-create .tp-form');
    const scroller = document.querySelector('.tp-suggestions-scroll');
    const card = document.querySelector('.tp-create-card');
    const cardRect = card?.getBoundingClientRect();
    const destBtn = document.querySelector('#tp-new-destination');
    return {
      visible: Boolean(form),
      name: form?.querySelector('input[name="name"]')?.value ?? '',
      start: form?.querySelector('input[name="start_date"]')?.value ?? '',
      end: form?.querySelector('input[name="end_date"]')?.value ?? '',
      destinationLabel: destBtn?.textContent?.trim() ?? '',
      scrollTop: scroller ? Math.round(scroller.scrollTop) : -1,
      cardTop: cardRect ? Math.round(cardRect.top) : -999,
      nameFocused: document.activeElement?.getAttribute('name') === 'name',
    };
  });
  check('auth-start-plan-prefills-form-without-auto-creating',
    prefill.visible &&
    prefill.name.includes('Ninh Bình') &&
    prefill.end > prefill.start &&
    prefill.destinationLabel.includes('Ninh Bình') &&
    prefill.scrollTop <= 20 &&
    prefill.cardTop >= 40 &&
    prefill.cardTop < 320 &&
    prefill.nameFocused &&
    postTripCalls === 0,
    JSON.stringify({ ...prefill, postTripCalls }));
  await authEmpty.close();

  // Authenticated WITH existing trip -> tabs clearly separate "Chuyến đi của tôi" and "Gợi ý lịch trình"
  const authHasTrips = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  authHasTrips.on('pageerror', e => pageErrors.push('authHasTrips:' + e.message));
  await setupMockApi(authHasTrips, {
    authenticatedUser: {
      user_id: 'user-2',
      email: 'traveler@smarttravel.vn',
      display_name: 'Minh Anh',
      roles: ['USER'],
      version: 1,
    },
    trips: [{
      trip_id: 'trip-existing-1',
      id: 'trip-existing-1',
      name: 'Chuyến đi Đà Lạt của tôi',
      start_date: '2026-09-01',
      end_date: '2026-09-03',
      state: 'DRAFT',
      version: 1,
    }],
  });
  await authHasTrips.addInitScript(() => {
    localStorage.setItem('smarttravel.auth', JSON.stringify({
      access_token: 'mock-valid-access-token',
      refresh_token: 'mock-valid-refresh-token',
      token_type: 'Bearer',
      expires_in: 3600,
    }));
  });
  await authHasTrips.goto(BASE + '/chuyen-di#goi-y-lich-trinh', { waitUntil: 'networkidle' });
  await authHasTrips.locator('#goi-y-lich-trinh').waitFor({ timeout: 10000 });
  await authHasTrips.waitForTimeout(250);
  check('auth-existing-trips-hash-opens-suggestions-tab',
    (await authHasTrips.locator('.tp-view-tab').nth(1).getAttribute('aria-selected')) === 'true');
  await saveShot(authHasTrips, 'trips-auth-suggestions-1440');
  await authHasTrips.locator('.tp-view-tab').nth(0).click();
  await authHasTrips.waitForTimeout(250);
  check('auth-existing-trips-mine-tab-preserves-trip',
    (await authHasTrips.locator('.tp-view-tab').nth(0).getAttribute('aria-selected')) === 'true');
  await authHasTrips.close();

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
    await p.waitForTimeout(350);

    const metrics = await p.evaluate(() => {
      const header = document.querySelector('header')?.getBoundingClientRect();
      const h1 = document.getElementById('journey-title')?.getBoundingClientRect();
      const actions = document.querySelector('.ev-hero-actions')?.getBoundingClientRect();
      const gallery = document.querySelector('.ev-hero-gallery-wrap')?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        headerClear: Boolean(header && h1 && header.bottom <= h1.top),
        copyBeforeGallery: Boolean(actions && gallery && actions.bottom <= gallery.top + 4),
      };
    });
    check(`bp-${bp.name}-light-no-overflow-and-clear-header`, !metrics.overflow && metrics.headerClear, JSON.stringify(metrics));

    if (bp.width === 375) {
      check('bp-375-mobile-copy-and-ctas-before-gallery', metrics.copyBeforeGallery);
      await saveShot(p, 'landing-375-light');

      // Mobile menu has no "Bản đồ" and closes on Escape
      await p.locator('.mobile-menu-btn').click();
      await p.waitForTimeout(200);
      const mobileItems = await p.locator('#app-navigation button').allInnerTexts();
      check('bp-375-mobile-menu-excludes-map',
        (await p.locator('#app-navigation').isVisible()) && !mobileItems.some(t => /Bản đồ|Map/i.test(t)),
        JSON.stringify(mobileItems));
      await p.keyboard.press('Escape');
      await p.waitForTimeout(150);
      check('bp-375-mobile-menu-closes-on-escape', !(await p.locator('#app-navigation').isVisible()));

      // Mobile gallery Next advances cleanly without horizontal overflow
      await p.locator('.ev-gallery-arrow').nth(1).click();
      await p.waitForTimeout(250);
      check('bp-375-gallery-next-works-no-overflow',
        (await p.locator('.ev-gallery-counter').innerText()).trim() === '02 / 05' &&
        (await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)));
    } else if (bp.width === 768) {
      await saveShot(p, 'landing-768-light');
    } else if (bp.width === 1024) {
      await saveShot(p, 'landing-1024-light');
    }

    // Dark theme check at each breakpoint
    await p.locator('.preference-theme').click();
    await p.waitForTimeout(200);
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
    localStorage.setItem('smarttravel.auth', JSON.stringify({
      access_token: 'stale-token-expired',
      refresh_token: 'stale-refresh',
      token_type: 'Bearer',
      expires_in: 600,
    }));
  });
  await stalePage.goto(BASE + '/kham-pha', { waitUntil: 'networkidle' });
  await stalePage.locator('#diem-den[aria-busy="false"]').waitFor({ timeout: 10000 });
  const staleCards = await stalePage.locator('#diem-den .place-card-voyage').count();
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
  check('reduced-motion-disables-animations',
    rmAudit.lineAnim === 'none' && rmAudit.hiddenReveals === 0,
    JSON.stringify(rmAudit));
  await rm.close();

  check('zero-page-errors', pageErrors.length === 0, JSON.stringify(pageErrors));
  console.log(`\nALL PASS: ${checks.length} checks, 0 failures, 0 pageErrors`);
} finally {
  await browser.close();
}
