import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Read-only Catalog data audit for redesignfe.md Section 5 (Decision D4).
 * NEVER writes, hides, updates, or deletes anything in any database.
 * Uses Vietnam province/address matching first; coordinates only flag items for human review
 * so Hoang Sa and Truong Sa are never mistakenly flagged by a mainland bounding box.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = resolve(root, '../.local/data-audit');
mkdirSync(outDir, { recursive: true });

const TEST_NAME_RE = /^(Integration\b|P0\d[\s_-]|synthetic\b|test\b|demo\b)/i;
const ISLAND_RE = /hoang\s*sa|truong\s*sa|paracel|spratly/i;
const FOREIGN_HINT_RE = /\b(paris|france|î?le-de-france|ile-de-france|tokyo|london|new york|seoul|bangkok)\b/i;

function norm(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

async function fetchJson(url) {
  const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function readAllPlaces(baseUrl) {
  const items = [];
  let cursor = '';
  for (let i = 0; i < 30; i++) {
    const u = `${baseUrl}/places?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const page = await fetchJson(u);
    if (Array.isArray(page.items)) items.push(...page.items);
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return items;
}

const osmRaw = JSON.parse(readFileSync(resolve(root, 'public/data/osm-places.json'), 'utf8'));
const osmItems = Array.isArray(osmRaw) ? osmRaw : osmRaw.items ?? [];
const osmWithImage = osmItems.filter(p => Boolean(p.image_url || (Array.isArray(p.media_keys) && p.media_keys.length)));
const osmNames = new Set(osmWithImage.map(p => norm(p.name_vi ?? p.name)));

const candidateBases = [
  process.env.AUDIT_CATALOG_URL,
  'http://127.0.0.1:58080/api/catalog/api/v1',
  'https://smarttravel-vn.pages.dev/api/catalog/api/v1',
].filter(Boolean);

let source = 'osm-places.json (offline fallback)';
let places = osmItems;
let geoById = new Map();
const probes = [];

for (const base of candidateBases) {
  try {
    const fetchedPlaces = await readAllPlaces(base);
    let geos = [];
    try {
      const geoPage = await fetchJson(`${base}/geographic-units?limit=200`);
      geos = Array.isArray(geoPage.items) ? geoPage.items : [];
    } catch { /* optional */ }
    if (fetchedPlaces.length > 0) {
      source = `GET ${base}/places (read-only)`;
      places = fetchedPlaces;
      geoById = new Map(geos.map(g => [String(g.geographic_unit_id ?? g.id), g]));
      probes.push({ base, status: 'OK', count: fetchedPlaces.length });
      break;
    }
    probes.push({ base, status: 'EMPTY', count: 0 });
  } catch (err) {
    probes.push({ base, status: 'UNREACHABLE', reason: String(err.message) });
  }
}

const outOfScope = [];
const testFixtures = [];
const missingMediaMatchedOsm = [];
const missingMediaBlank = [];
const missingDescription = [];
const missingPrice = [];

for (const p of places) {
  const id = String(p.place_id ?? p.id ?? '');
  const name = String(p.name_vi ?? p.name ?? '');
  const address = String(p.address ?? '');
  const geo = p.geographic_unit_id ? geoById.get(String(p.geographic_unit_id)) : null;
  const geoName = String(geo?.name_vi ?? geo?.name ?? p.province ?? '');
  const country = String(p.country ?? '').toUpperCase();
  const textAll = `${norm(name)} ${norm(address)} ${norm(geoName)}`;
  const lat = p.latitude == null ? null : Number(p.latitude);
  const lon = p.longitude == null ? null : Number(p.longitude);

  if (TEST_NAME_RE.test(name)) {
    testFixtures.push({ id, name, status: p.status ?? 'UNKNOWN' });
  }

  // Never flag Hoang Sa / Truong Sa using mainland bounding box.
  const isIsland = ISLAND_RE.test(textAll);
  if (!isIsland) {
    const reasons = [];
    if (country && country !== 'VN' && country !== 'VIETNAM') reasons.push(`country=${country}`);
    if (FOREIGN_HINT_RE.test(textAll.replace(/cong\s+xa\s+paris/g, ''))) reasons.push('foreign_address_or_name');
    if (lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)) {
      if (lat < 8 || lat > 24 || lon < 101.5 || lon > 118) {
        reasons.push(`coord_flag(${lat.toFixed(3)},${lon.toFixed(3)})`);
      }
    }
    if (reasons.length > 0) {
      outOfScope.push({ id, name, address, province: geoName, reasons });
    }
  }

  const hasMediaKeys = Array.isArray(p.media_keys) && p.media_keys.length > 0;
  if (!hasMediaKeys) {
    if (osmNames.has(norm(name))) missingMediaMatchedOsm.push({ id, name });
    else missingMediaBlank.push({ id, name });
  }

  if (!p.description || String(p.description).trim() === '') {
    missingDescription.push({ id, name });
  }

  const hasPrice = (p.price_min !== null && p.price_min !== undefined && p.price_min !== '') ||
    (p.price !== null && p.price !== undefined && p.price !== '');
  if (!hasPrice) {
    missingPrice.push({ id, name });
  }
}

const report = {
  generated_at: new Date().toISOString(),
  mode: 'read-only (no database mutation performed)',
  source,
  probes,
  totals: {
    places_audited: places.length,
    osm_catalog_total: osmItems.length,
    osm_catalog_with_image: osmWithImage.length,
    out_of_scope_flagged: outOfScope.length,
    test_fixtures: testFixtures.length,
    missing_media_keys_matched_osm: missingMediaMatchedOsm.length,
    missing_media_keys_blank: missingMediaBlank.length,
    missing_description: missingDescription.length,
    missing_price: missingPrice.length,
  },
  out_of_scope: outOfScope,
  test_fixtures: testFixtures,
  missing_media_matched_osm: missingMediaMatchedOsm,
  missing_media_blank: missingMediaBlank,
  missing_description: missingDescription,
  missing_price: missingPrice,
};

writeFileSync(resolve(outDir, 'catalog-audit-report.json'), JSON.stringify(report, null, 2), 'utf8');
const md = [
  '# Báo cáo kiểm toán dữ liệu địa điểm (chỉ đọc — D4)',
  '',
  `- **Thời điểm:** ${report.generated_at}`,
  `- **Nguồn:** \`${source}\``,
  `- **Lưu ý an toàn:** Không có bất kỳ thao tác ghi/sửa/xóa DB nào được thực hiện. Hoàng Sa & Trường Sa được bảo toàn (không lọc bằng khung kinh độ đất liền \`109.47\`).`,
  '',
  '| Nhóm | Số lượng |',
  '|---|---:|',
  `| Tổng địa điểm đã quét | ${report.totals.places_audited} |`,
  `| Gắn cờ ngoài phạm vi Việt Nam (cần duyệt) | ${report.totals.out_of_scope_flagged} |`,
  `| Bản ghi test / fixture | ${report.totals.test_fixtures} |`,
  `| Thiếu \`media_keys\` (khớp tên \`osm-places.json\`) | ${report.totals.missing_media_keys_matched_osm} |`,
  `| Thiếu \`media_keys\` (trống hoàn toàn) | ${report.totals.missing_media_keys_blank} |`,
  `| Thiếu mô tả | ${report.totals.missing_description} |`,
  `| Thiếu giá (\`null\`) | ${report.totals.missing_price} |`,
  '',
  '## Gắn cờ ngoài phạm vi Việt Nam',
  ...(outOfScope.length ? outOfScope.slice(0, 80).map(x => `- \`${x.id}\` — ${x.name} (${x.reasons.join(', ')})`) : ['- Không phát hiện']),
  '',
  '## Bản ghi test / fixture',
  ...(testFixtures.length ? testFixtures.map(x => `- \`${x.id}\` — ${x.name} (${x.status})`) : ['- Không phát hiện']),
  '',
].join('\n');
writeFileSync(resolve(outDir, 'catalog-audit-report.md'), md, 'utf8');

console.log(JSON.stringify({ source, totals: report.totals, output: outDir }, null, 2));
