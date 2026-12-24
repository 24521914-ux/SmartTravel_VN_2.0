import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_MANIFEST = resolve(ROOT, 'src/features/trips/template-stops.json');
const VALID_ACTIVITY_TYPES = new Set(['VISIT', 'BREAKFAST', 'LUNCH', 'DINNER', 'CAFE', 'STAY']);
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_MATCH_KM = 0.30; // 300 m

function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseMinutes(hhmm) {
  const match = TIME_RE.exec(String(hhmm ?? ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function parseArgs(argv) {
  const args = { input: '', gateway: '', manifest: DEFAULT_MANIFEST };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--input' && argv[i + 1]) args.input = argv[++i];
    else if (key === '--gateway' && argv[i + 1]) args.gateway = argv[++i];
    else if (key === '--manifest' && argv[i + 1]) args.manifest = argv[++i];
    else throw new Error(`Unknown or incomplete argument: ${key}`);
  }
  if ((args.input && args.gateway) || (!args.input && !args.gateway)) {
    throw new Error('Specify exactly one of --input <json> or --gateway <url>');
  }
  return args;
}

async function loadPlacesFromGateway(gateway) {
  const base = gateway.replace(/\/$/, '');
  const items = [];
  let cursor = '';
  const seenCursors = new Set();
  while (true) {
    const url = `${base}/api/catalog/api/v1/places?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) {
      throw new Error(`GET ${url} failed with HTTP ${resp.status}`);
    }
    const payload = await resp.json();
    if (!Array.isArray(payload.items)) {
      throw new Error(`Unexpected response payload from ${url}: missing items[]`);
    }
    items.push(...payload.items);
    if (!payload.next_cursor) break;
    if (seenCursors.has(payload.next_cursor)) {
      throw new Error('Repeated pagination cursor from catalog places endpoint');
    }
    seenCursors.add(payload.next_cursor);
    cursor = payload.next_cursor;
  }
  return items;
}

function loadPlacesFromFile(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.items)) return raw.items;
  throw new Error(`Expected array or { items: [...] } in ${path}`);
}

function findMatch(stop, candidates) {
  const targetNames = new Set([normalizeText(stop.name_vi), normalizeText(stop.name_en)].filter(Boolean));
  let best = null;
  for (const place of candidates) {
    const lat = Number(place.latitude);
    const lon = Number(place.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const placeNames = [place.name_vi, place.name, place.name_en].map(normalizeText).filter(Boolean);
    if (!placeNames.some(n => targetNames.has(n))) continue;
    const dist = haversineKm(stop.latitude, stop.longitude, lat, lon);
    if (dist <= MAX_MATCH_KM && (!best || dist < best.distanceKm)) {
      best = { place, distanceKm: dist };
    }
  }
  return best;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const templates = JSON.parse(readFileSync(args.manifest, 'utf8'));
  if (!Array.isArray(templates) || templates.length === 0) {
    throw new Error('Template manifest must be a non-empty array');
  }

  const candidates = args.input
    ? loadPlacesFromFile(args.input)
    : await loadPlacesFromGateway(args.gateway);

  const errors = [];
  const matched = [];
  const missing = [];
  const seenStopIds = new Set();
  let totalDays = 0;
  let totalStops = 0;

  for (const tpl of templates) {
    if (!Array.isArray(tpl.days) || tpl.days.length === 0) {
      errors.push(`Template ${tpl.id} has no days`);
      continue;
    }
    for (const day of tpl.days) {
      totalDays += 1;
      let hasValidLunch = false;
      for (const stop of day.stops ?? []) {
        totalStops += 1;
        if (typeof stop.id !== 'string' || !stop.id.trim()) {
          errors.push(`Template ${tpl.id} day ${day.day_no} has a stop with empty id`);
        } else if (seenStopIds.has(stop.id)) {
          errors.push(`Duplicate stop.id detected: ${stop.id}`);
        } else {
          seenStopIds.add(stop.id);
        }
        if (typeof stop.name_vi !== 'string' || !stop.name_vi.trim()) {
          errors.push(`Stop ${stop.id} has empty name_vi`);
        }
        if (typeof stop.name_en !== 'string' || !stop.name_en.trim()) {
          errors.push(`Stop ${stop.id} has empty name_en`);
        }
        if (!VALID_ACTIVITY_TYPES.has(stop.activity_type)) {
          errors.push(`Stop ${stop.id} has invalid activity_type: ${stop.activity_type}`);
        }
        const startMin = parseMinutes(stop.planned_start);
        const duration = Number(stop.duration_minutes);
        if (startMin === null || !Number.isFinite(duration) || duration <= 0) {
          errors.push(`Stop ${stop.id} has invalid planned_start/duration_minutes`);
        } else if (stop.activity_type === 'LUNCH') {
          const endMin = startMin + duration;
          if (startMin >= 11 * 60 && endMin <= 14 * 60 && startMin < endMin) {
            hasValidLunch = true;
          }
        }
        if (!Number.isFinite(stop.latitude) || !Number.isFinite(stop.longitude)) {
          errors.push(`Stop ${stop.id} has invalid coordinates`);
          continue;
        }
        const hit = findMatch(stop, candidates);
        if (hit) {
          matched.push({ stop, distanceM: Math.round(hit.distanceKm * 1000) });
        } else {
          missing.push({ templateId: tpl.id, dayNo: day.day_no, stop });
        }
      }
      if (!hasValidLunch) {
        errors.push(`Template ${tpl.id} day ${day.day_no} is missing a LUNCH stop strictly within 11:00–14:00`);
      }
    }
  }

  console.log(
    `Verified ${matched.length}/${totalStops} template stops across ${templates.length} templates / ${totalDays} days (candidates=${candidates.length}).`,
  );
  if (missing.length > 0) {
    console.error('Missing stops:');
    for (const m of missing) {
      console.error(`  - [${m.templateId} D${m.dayNo}] ${m.stop.id}: ${m.stop.name_vi} (${m.stop.latitude}, ${m.stop.longitude})`);
    }
  }
  if (errors.length > 0) {
    console.error('Invariant errors:');
    for (const err of errors) console.error(`  - ${err}`);
  }
  if (missing.length > 0 || errors.length > 0 || matched.length !== totalStops) {
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
