import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Baseline for the frontend redesign (Dot 0). Deterministic: every /api call is mocked, external hosts are
 * blocked, so screenshots and LCP numbers can be re-measured with the same script in Dot 4 and Dot 7.
 * Output (ignored by Git): <repo>/.local/redesign-baseline/{screens/*.png,metrics.json}
 */
const BASE = (process.env.BASELINE_URL ?? 'http://127.0.0.1:5179').replace(/\/$/, '');
const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = resolve(root, process.env.BASELINE_OUT ?? '../.local/redesign-baseline');
const shotDir = resolve(outDir, 'screens');
mkdirSync(shotDir, { recursive: true });

const IMAGES = ['ha-long', 'hoi-an', 'ninh-binh', 'da-nang', 'da-lat', 'hue', 'ha-noi', 'ho-chi-minh', 'marble-mountains']
  .map(n => `/images/editorial/${n}.webp`);
const CATEGORIES = [
  { category_id: 'cat-heritage', id: 'cat-heritage', name: 'Di sản & Văn hóa', name_vi: 'Di sản & Văn hóa', name_en: 'Heritage & Culture' },
  { category_id: 'cat-nature', id: 'cat-nature', name: 'Thiên nhiên', name_vi: 'Thiên nhiên', name_en: 'Nature' },
  { category_id: 'cat-food', id: 'cat-food', name: 'Ẩm thực', name_vi: 'Ẩm thực', name_en: 'Cuisine' },
];
const PROVINCES = [
  { geographic_unit_id: 'prov-hn', id: 'prov-hn', level: 'PROVINCE', name: 'Hà Nội', name_vi: 'Hà Nội', name_en: 'Hanoi' },
  { geographic_unit_id: 'prov-dn', id: 'prov-dn', level: 'PROVINCE', name: 'Đà Nẵng', name_vi: 'Đà Nẵng', name_en: 'Da Nang' },
  { geographic_unit_id: 'prov-nb', id: 'prov-nb', level: 'PROVINCE', name: 'Ninh Bình', name_vi: 'Ninh Bình', name_en: 'Ninh Binh' },
  { geographic_unit_id: 'prov-qn', id: 'prov-qn', level: 'PROVINCE', name: 'Quảng Ninh', name_vi: 'Quảng Ninh', name_en: 'Quang Ninh' },
];
const DESTINATIONS = [
  { destination_id: 'dest-dn', id: 'dest-dn', name: 'Đà Nẵng', name_vi: 'Đà Nẵng', name_en: 'Da Nang', status: 'ACTIVE', geographic_unit_ids: ['prov-dn'] },
  { destination_id: 'dest-nb', id: 'dest-nb', name: 'Ninh Bình', name_vi: 'Ninh Bình', name_en: 'Ninh Binh', status: 'ACTIVE', geographic_unit_ids: ['prov-nb'] },
];
const NAMES = ['Vịnh Hạ Long', 'Phố cổ Hội An', 'Tam Cốc - Bích Động', 'Bãi biển Mỹ Khê', 'Hồ Xuân Hương Đà Lạt', 'Đại Nội Huế',
  'Hồ Hoàn Kiếm Hà Nội', 'Dinh Độc Lập Hồ Chí Minh', 'Ngũ Hành Sơn Đà Nẵng', 'Văn Miếu Quốc Tử Giám', 'Cầu Rồng Đà Nẵng', 'Đồi chè Cầu Đất Đà Lạt'];
const PROV = ['prov-qn', 'prov-dn', 'prov-nb', 'prov-dn', 'prov-dn', 'prov-dn', 'prov-hn', 'prov-hn', 'prov-dn', 'prov-hn', 'prov-dn', 'prov-dn'];
const PLACES = NAMES.map((name, i) => ({
  place_id: `place-${i + 1}`, id: `place-${i + 1}`, name, name_vi: name, name_en: name,
  address: `Địa chỉ mẫu ${i + 1}, Việt Nam`, description: 'Điểm đến du lịch tiêu biểu với cảnh quan đặc sắc và trải nghiệm bản địa phong phú.',
  category_id: CATEGORIES[i % 3].category_id, category_name: CATEGORIES[i % 3].name, category_name_en: CATEGORIES[i % 3].name_en,
  geographic_unit_id: PROV[i], destination_ids: [DESTINATIONS[i % 2].destination_id], status: 'PUBLISHED',
  image_url: IMAGES[i % IMAGES.length], rating_avg: i === 11 ? null : 4.2 + (i % 5) * 0.1, review_count: i === 11 ? 0 : 10 + i * 3,
  price_min: i === 11 ? null : i === 10 ? 0 : 50000 * (i + 1), price_max: i === 11 ? null : i === 10 ? 0 : 120000 * (i + 1),
  currency: 'VND', latitude: 16 + i * 0.3, longitude: 106 + i * 0.25, version: 1,
}));
const REVIEWS = [
  { review_id: 'rev-1', place_id: 'place-1', content: 'Cảnh sắc tuyệt đẹp vào sáng sớm, thuyền trôi rất êm.', rating: 5, author_name: 'Người dùng mẫu A', status: 'APPROVED' },
  { review_id: 'rev-2', place_id: 'place-1', content: 'Phố cổ lên đèn lung linh, đồ ăn địa phương ngon.', rating: 4.5, author_name: 'Người dùng mẫu B', status: 'APPROVED' },
];
const TRIPS = [
  { trip_id: 'trip-1', id: 'trip-1', name: 'Đà Nẵng cuối tuần', start_date: '2027-01-08', end_date: '2027-01-10', budget_amount: 5000000, currency: 'VND', state: 'PLANNED', version: 3 },
  { trip_id: 'trip-2', id: 'trip-2', name: 'Ninh Bình thư giãn', start_date: '2027-03-01', end_date: '2027-03-03', budget_amount: 3000000, currency: 'VND', state: 'DRAFT', version: 1 },
];
const DAYS = [
  { day_id: 'day-1', id: 'day-1', date: '2027-01-08', version: 1 },
  { day_id: 'day-2', id: 'day-2', date: '2027-01-09', version: 1 },
];
const ITEMS = [1, 2, 3].map((n, i) => ({
  item_id: `item-${n}`, place_id: PLACES[i].place_id, rank: i, note: '', duration_minutes: 90, locked: false, snapshot: PLACES[i], version: 1,
}));
const COLLECTIONS = [
  { collection_id: 'col-1', id: 'col-1', name: 'Những miền biển muốn đến', visibility: 'PUBLIC', version: 1 },
  { collection_id: 'col-2', id: 'col-2', name: 'Cuối tuần khám phá di sản', visibility: 'PRIVATE', version: 1 },
];
const NOTIFICATIONS = [
  { id: 'n-1', notification_id: 'n-1', category: 'KYC', title: 'Hồ sơ doanh nghiệp đã được duyệt', read: false, created_at: '2026-12-20T08:00:00Z' },
  { id: 'n-2', notification_id: 'n-2', category: 'REVIEW', title: 'Đánh giá của bạn đã được đăng', read: true, created_at: '2026-12-18T08:00:00Z' },
];
const USERS = {
  USER: { user_id: 'u-1', display_name: 'Nguyễn Du Khách', status: 'ACTIVE', roles: ['USER'], version: 1 },
  BUSINESS: { user_id: 'u-2', display_name: 'Công ty Biển Xanh', status: 'ACTIVE', roles: ['BUSINESS'], version: 1 },
  ADMIN: { user_id: 'u-3', display_name: 'Quản trị viên', status: 'ACTIVE', roles: ['ADMIN'], version: 1 },
};

const page_ = items => ({ items, next_cursor: null });
const rankItem = (p, i) => ({
  place_id: p.place_id, rank: i + 1,
  explanation: { reason_codes: ['MATCH'], reasons_vi: ['Phù hợp sở thích của bạn'], reasons_en: ['Matches your interests'], summary_vi: 'Phù hợp sở thích', summary_en: 'Matches your interests' },
  facts: { name: p.name, name_en: p.name_en, address: p.address, category_ids: [p.category_id], geographic_unit_id: p.geographic_unit_id,
    destination_ids: p.destination_ids, price_min: p.price_min, price_max: p.price_max, currency: 'VND', rating_avg: p.rating_avg,
    rating_count: p.review_count, distance_km: null, opening_status: 'UNKNOWN', space_type: 'UNKNOWN' },
});

async function mount(context, role) {
  await context.route(url => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost', route => route.abort());
  await context.route('**/data/osm-places.json', route => route.fulfill({ json: { items: [] } }));
  await context.route('**/data/b2/places-preview.json', route => route.fulfill({ status: 404, body: '' }));
  await context.route(url => url.pathname.startsWith('/api/'), route => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const q = new URL(req.url()).searchParams;
    const m = req.method();
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (p.endsWith('/auth/refresh')) return json({ code: 'SESSION_EXPIRED' }, 401);
    if (p.endsWith('/auth/policy')) return json({ email_verification_required: false, google_client_id: null, facebook_app_id: null });
    if (p.endsWith('/api/v1/me')) return role ? json(USERS[role]) : json({ code: 'UNAUTHORIZED' }, 401);
    if (p.endsWith('/me/kyc-status')) return json({ account_type: role === 'BUSINESS' ? 'BUSINESS' : 'USER', kyc_status: role === 'BUSINESS' ? 'APPROVED' : 'NONE' });
    if (p.endsWith('/me/notifications')) return json(page_(NOTIFICATIONS));
    if (p.endsWith('/me/preferences')) return json({ version: 1, personalization_enabled: false, consent_version: null, locale: 'vi' });
    if (p.endsWith('/recommendations/rank')) {
      const results = PLACES.map(rankItem);
      return json({ recommendation_request_id: 'req-1', request_id: 'req-1', algorithm_version: 'baseline', ranking_config_version: 'baseline',
        scorer_versions: {}, model_versions: {}, quality_status: 'UNVALIDATED', data_as_of: '2026-12-24T00:00:00Z', fallback: false,
        fallback_reason: null, degraded: false, degraded_reasons: [], partial: false, empty_reason: null, personalized: false,
        analytics_allowed: false, candidate_count: results.length, total_returned: results.length, results });
    }
    if (p.endsWith('/recommendations/stats')) {
      return json({ published_places_count: 12, destinations_count: 2, geographic_units_count: 4, categories_count: 3, data_as_of: null,
        active_config_version: 'baseline', quality_status: 'UNVALIDATED', cf_active: false });
    }
    if (p.endsWith('/recommendations/impressions') || p.endsWith('/recommendations/feedback')) return json({}, 202);
    if (p.endsWith('/categories')) return json(page_(CATEGORIES));
    if (p.endsWith('/geographic-units')) return json(page_(PROVINCES));
    if (/\/destinations$/.test(p) && !p.includes('/trips/')) return json(page_(DESTINATIONS));
    if (/\/places\/[^/]+\/reviews$/.test(p)) return json(page_(REVIEWS));
    if (/\/places\/[^/]+\/offerings$/.test(p)) return json(page_([]));
    if (/\/places\/place-\d+$/.test(p)) return json(PLACES.find(x => x.place_id === p.split('/').pop()) ?? PLACES[0]);
    if (p.endsWith('/places')) {
      const text = (q.get('q') ?? '').toLowerCase();
      return json(page_(text ? PLACES.filter(x => x.name.toLowerCase().includes(text)) : PLACES));
    }
    if (p.endsWith('/me/trips')) return json(page_(TRIPS));
    if (/\/trips\/[^/]+$/.test(p) && m === 'GET') return json(TRIPS.find(t => t.trip_id === p.split('/').pop()) ?? TRIPS[0]);
    if (/\/trips\/[^/]+\/days$/.test(p)) return json(page_(DAYS));
    if (/\/trips\/[^/]+\/days\/[^/]+\/items$/.test(p)) return json(page_(ITEMS));
    if (/\/trips\/[^/]+\/(destinations|transfers)$/.test(p)) return json(page_([]));
    if (p.endsWith('/me/collections')) return json(page_(COLLECTIONS));
    if (/\/(me\/)?collections\/[^/]+$/.test(p)) return json(COLLECTIONS[0]);
    if (/\/collections\/[^/]+\/items$/.test(p)) return json(page_([{ item_id: 'ci-1', place_id: 'place-1', note: 'Muốn đến', version: 1 }]));
    if (p.endsWith('/me/favorites')) return json(page_([]));
    if (p.endsWith('/businesses')) return json(page_([{ business_id: 'biz-1', id: 'biz-1', name: 'Công ty Biển Xanh', status: 'ACTIVE', version: 1 }]));
    if (/\/businesses\/[^/]+$/.test(p)) return json({ business_id: 'biz-1', id: 'biz-1', name: 'Công ty Biển Xanh', status: 'ACTIVE', version: 1 });
    if (p.endsWith('/admin/users/search')) return json(page_([{ user_id: 'u-1', display_name: 'Nguyễn Du Khách', email: 'user@example.invalid', status: 'ACTIVE', roles: ['USER'] }]));
    return json(page_([]));
  });
}

async function newContext(browser, { width, height, theme, role, reducedMotion }) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, deviceScaleFactor: 1 });
  await context.addInitScript(({ theme, role }) => {
    try {
      localStorage.setItem('smarttravel.theme', theme);
      localStorage.setItem('smarttravel.locale', 'vi');
      if (role) localStorage.setItem('smarttravel.auth', JSON.stringify({ access_token: 'baseline-access', refresh_token: 'baseline-refresh', token_type: 'Bearer', expires_in: 3600 }));
    } catch { /* storage unavailable */ }
  }, { theme, role });
  await mount(context, role);
  return context;
}

const SCENARIOS = [
  { name: 'kham-pha', path: '/kham-pha', role: null },
  { name: 'place-detail', path: '/kham-pha', role: null, open: async page => { await page.getByRole('button', { name: /^(Xem chi tiết|Details)$/ }).first().click(); await page.getByRole('heading', { name: 'Đánh giá', exact: true }).waitFor({ timeout: 15000 }); } },
  { name: 'ban-do', path: '/ban-do', role: null },
  { name: 'goi-y', path: '/goi-y', role: null },
  { name: 'tai-khoan-guest', path: '/tai-khoan', role: null },
  { name: 'chuyen-di', path: '/chuyen-di', role: 'USER' },
  { name: 'bo-suu-tap', path: '/bo-suu-tap', role: 'USER' },
  { name: 'thong-bao', path: '/thong-bao', role: 'USER' },
  { name: 'dong-gop', path: '/dong-gop', role: 'USER' },
  { name: 'tai-khoan-auth', path: '/tai-khoan', role: 'USER' },
  { name: 'doanh-nghiep', path: '/doanh-nghiep', role: 'BUSINESS' },
  { name: 'quan-tri', path: '/quan-tri', role: 'ADMIN' },
];
const VIEWPORTS = [{ key: '1440', width: 1440, height: 900 }, { key: '390', width: 390, height: 844 }];
const THEMES = ['light', 'dark'];

const pageErrors = [];
const failures = [];
const shots = [];
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const browser = await chromium.launch();
try {
  // 1. Screenshots
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      for (const scenario of SCENARIOS) {
        const label = `${scenario.name}__${viewport.key}__${theme}`;
        const context = await newContext(browser, { ...viewport, theme, role: scenario.role, reducedMotion: 'reduce' });
        const page = await context.newPage();
        page.on('pageerror', error => pageErrors.push(`${label}: ${error.message}`));
        try {
          await page.goto(`${BASE}${scenario.path}`, { waitUntil: 'networkidle' });
          await scenario.open?.(page);
          await page.waitForTimeout(700);
          await page.screenshot({ path: resolve(shotDir, `${label}.png`), fullPage: true });
          shots.push(label);
          console.log(`SHOT ${label}`);
        } catch (error) {
          failures.push({ label, message: String(error.message).split('\n')[0] });
          console.error(`FAIL ${label}: ${String(error.message).split('\n')[0]}`);
        }
        await context.close();
      }
    }
  }

  // 2. LCP: fresh context per run, normal motion, 1440x900 light, median of 3
  const LCP_ROUTES = [
    { path: '/kham-pha', role: null }, { path: '/goi-y', role: null },
    { path: '/ban-do', role: null }, { path: '/chuyen-di', role: 'USER' },
  ];
  const lcp = {};
  for (const route of LCP_ROUTES) {
    const runs = [];
    for (let run = 0; run < 3; run++) {
      const context = await newContext(browser, { width: 1440, height: 900, theme: 'light', role: route.role, reducedMotion: 'no-preference' });
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(`lcp ${route.path}: ${error.message}`));
      await page.addInitScript(() => {
        window.__lcp = 0;
        new PerformanceObserver(list => { const e = list.getEntries().at(-1); if (e) window.__lcp = e.startTime; })
          .observe({ type: 'largest-contentful-paint', buffered: true });
      });
      await page.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
      runs.push(Math.round(await page.evaluate(() => window.__lcp)));
      await context.close();
    }
    lcp[route.path] = { runs_ms: runs, median_ms: median(runs) };
    console.log(`LCP ${route.path}: runs=${runs.join('/')} median=${median(runs)}ms`);
  }

  // 3. Bundle size (gzip level 9) from the production build
  const assets = resolve(root, 'dist/assets');
  const chunks = readdirSync(assets).filter(f => ['.js', '.css'].includes(extname(f))).map(file => {
    const buf = readFileSync(resolve(assets, file));
    return { file, ext: extname(file).slice(1), raw_bytes: statSync(resolve(assets, file)).size, gzip_bytes: gzipSync(buf, { level: 9 }).length };
  }).sort((a, b) => b.gzip_bytes - a.gzip_bytes);
  const total = ext => chunks.filter(c => c.ext === ext).reduce((sum, c) => sum + c.gzip_bytes, 0);
  const bundle = { js_gzip_bytes: total('js'), css_gzip_bytes: total('css'), chunk_count: chunks.length, top_chunks: chunks.slice(0, 10) };
  console.log(`BUNDLE js gzip=${bundle.js_gzip_bytes} css gzip=${bundle.css_gzip_bytes} chunks=${chunks.length}`);

  const metrics = {
    measured_at: new Date().toISOString(), base_url: BASE, node: process.version, browser: await browser.version(),
    method: 'Playwright Chromium LCP (PerformanceObserver), 3 runs median, vite preview + mocked API, external hosts blocked',
    screenshots: shots.length, screenshot_failures: failures, page_errors: pageErrors.length, lcp, bundle,
  };
  writeFileSync(resolve(outDir, 'metrics.json'), JSON.stringify(metrics, null, 2));

  assert.deepEqual(failures, [], 'Some baseline screenshots failed');
  assert.deepEqual(pageErrors, [], 'Uncaught browser exceptions during baseline');
  assert.equal(shots.length, SCENARIOS.length * VIEWPORTS.length * THEMES.length);
  console.log(`PASS baseline: ${shots.length} screenshots, 0 page errors -> ${outDir}`);
} finally {
  await browser.close();
}
