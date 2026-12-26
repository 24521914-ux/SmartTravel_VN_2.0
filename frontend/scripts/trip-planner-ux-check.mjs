import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

/**
 * Comprehensive Phase 2 Trip Workspace UX verification (mocked API, zero external dependencies).
 */
const DEFAULT_PORT = process.env.PREVIEW_PORT || '5182';
const BASE = (process.env.TRIP_UX_TEST_URL ?? `http://127.0.0.1:${DEFAULT_PORT}`).replace(/\/$/, '');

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

function enumerateDates(startIso, endIso) {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  const out = [];
  for (let ms = start; ms <= end; ms += 86400000) {
    const dt = new Date(ms);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
  }
  return out;
}

// The app classifies trips by the current day in Vietnam, so "ongoing" fixtures must move with it.
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

function addDays(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function rebuildLegs(state, dayId, defaultMode = 'MOTORBIKE') {
  const curr = state.itemsByDay.get(dayId) ?? [];
  const prevLegs = state.legsByDay.get(dayId) ?? [];
  const legs = [];
  for (let i = 0; i < curr.length - 1; i++) {
    const existing = prevLegs.find(
      l => l.from_item_id === curr[i].item_id && l.to_item_id === curr[i + 1].item_id,
    );
    const mode = existing?.mode ?? defaultMode;
    const isSelfManaged = mode === 'SELF_MANAGED';
    const isRealRoad = !isSelfManaged && i === 0;
    const snapA = curr[i].snapshot ?? MOCK_PLACES[0];
    const snapB = curr[i + 1].snapshot ?? MOCK_PLACES[1];
    legs.push({
      leg_id: existing?.leg_id ?? `leg-${dayId}-${i + 1}`,
      from_item_id: curr[i].item_id,
      to_item_id: curr[i + 1].item_id,
      distance_m: isSelfManaged ? null : 1500 + i * 400,
      duration_seconds: isSelfManaged ? null : (isRealRoad ? 600 : null),
      mode,
      fallback: isSelfManaged ? false : !isRealRoad,
      status: isSelfManaged ? 'SELF_MANAGED' : (isRealRoad ? 'READY' : 'FALLBACK'),
      geometry: isRealRoad
        ? {
            type: 'LineString',
            coordinates: [
              [snapA.longitude, snapA.latitude],
              [(snapA.longitude + snapB.longitude) / 2, (snapA.latitude + snapB.latitude) / 2 + 0.002],
              [snapB.longitude, snapB.latitude],
            ],
          }
        : null,
    });
  }
  state.legsByDay.set(dayId, legs);
}

function parseMin(hhmm, fallback = 480) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}/.test(hhmm)) return fallback;
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

function fmtMin(total) {
  const w = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`;
}

function computeMockSchedule(day, items, legs) {
  const dayStart = day.start_time ?? '08:00';
  const startMin = parseMin(dayStart, 480);
  const mealWindows = {
    BREAKFAST: [360, 600, 450],
    LUNCH: [660, 840, 690],
    DINNER: [1020, 1260, 1080],
  };
  let prevEnd = null;
  let prevUnknown = false;
  let warningCount = 0;
  let totalWait = 0;
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const dur = Number(it.duration_minutes ?? 60);
    const planned = it.planned_start ? String(it.planned_start).slice(0, 5) : null;
    const pMin = planned ? parseMin(planned, -1) : null;
    const act = String(it.activity_type ?? 'VISIT').toUpperCase();
    let arr = null;
    let unknown = false;
    let wait = 0;
    const warnings = [];
    const notes = ['HOURS_UNKNOWN'];
    if (i === 0) {
      arr = pMin !== null && pMin >= 0 ? pMin : startMin;
      if (pMin !== null && pMin > startMin) wait = pMin - startMin;
    } else {
      const leg = legs.find(l => l.from_item_id === items[i - 1].item_id && l.to_item_id === it.item_id);
      const tMin = leg && leg.duration_seconds != null ? Math.round(Number(leg.duration_seconds) / 60) : null;
      if (pMin !== null && pMin >= 0) {
        if (!prevUnknown && prevEnd !== null && tMin !== null && prevEnd + tMin > pMin) {
          arr = prevEnd + tMin;
          warnings.push({
            code: 'ARRIVE_LATE',
            message: 'Arrives late',
            suggested_start: fmtMin(arr),
            travel_minutes: tMin,
            available_minutes: pMin - prevEnd,
          });
        } else {
          arr = pMin;
        }
      } else if (prevUnknown || prevEnd === null || tMin === null) {
        unknown = true;
      } else {
        arr = prevEnd + tMin;
      }
    }
    const end = !unknown && arr !== null ? arr + dur : null;
    const mw = mealWindows[act];
    if (mw && !unknown && arr !== null && end !== null && (arr < mw[0] || end > mw[1])) {
      warnings.push({
        code: 'OUTSIDE_MEAL_WINDOW',
        message: 'Outside meal window',
        suggested_start: fmtMin(mw[2]),
      });
    }
    warningCount += warnings.length;
    totalWait += wait;
    out.push({
      item_id: it.item_id,
      rank: i,
      planned_start: planned,
      activity_type: act,
      estimated_arrival: unknown || arr === null ? null : fmtMin(arr),
      estimated_end: unknown || end === null ? null : fmtMin(end),
      wait_minutes: wait,
      time_unknown: unknown,
      warnings,
      notes,
      suggested_start: warnings.find(w => w.suggested_start)?.suggested_start ?? null,
    });
    prevEnd = end;
    prevUnknown = unknown;
  }
  const hasDist = legs.some(l => l.distance_m != null);
  const allDur = legs.length > 0 && legs.every(l => l.duration_seconds != null);
  return {
    day_id: day.day_id,
    date: day.date,
    start_time: dayStart,
    total_distance_m: hasDist ? legs.reduce((s, l) => s + Number(l.distance_m ?? 0), 0) : null,
    total_duration_seconds: allDur ? legs.reduce((s, l) => s + Number(l.duration_seconds ?? 0), 0) : null,
    has_fallback_legs: legs.some(l => Boolean(l.fallback)),
    warning_count: warningCount,
    total_wait_minutes: totalWait,
    items: out,
    version: 1,
  };
}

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
    failNextMove: false,
    orderPutCount: 0,
    snapshotRefreshCount: 0,
    warnings: [],
    activeInflightSummaries: 0,
    maxInflightSummaries: 0,
    tripPostCount: 0,
    optimizeMode: 'improve',
    optimizeCalls: [],
    daySeq: 1,
    itemSeq: 1,
  };
}

function ensureAutoDays(state, trip) {
  const id = trip.trip_id ?? trip.id;
  const existing = state.daysByTrip.get(id) ?? [];
  const byDate = new Set(existing.map(d => d.date));
  const dates = enumerateDates(trip.start_date, trip.end_date);
  let added = false;
  for (const date of dates) {
    if (!byDate.has(date)) {
      const did = `day-${state.daySeq++}`;
      existing.push({ day_id: did, id: did, date, start_time: '08:00' });
      state.itemsByDay.set(did, []);
      state.legsByDay.set(did, []);
      added = true;
    }
  }
  existing.sort((a, b) => a.date.localeCompare(b.date));
  state.daysByTrip.set(id, existing);
  return added;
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
        const dates = enumerateDates(body.start_date, body.end_date);
        if (dates.length > 60) {
          return route.fulfill({ status: 422, json: { code: 'TRIP_DURATION_EXCEEDED', message: 'TRIP_DURATION_EXCEEDED', fieldErrors: [] } });
        }
        const id = `trip-created-${state.tripPostCount}`;
        const created = {
          trip_id: id,
          id,
          default_transport_mode: body.default_transport_mode ?? 'MOTORBIKE',
          ...body,
          state: 'DRAFT',
          version: 1,
        };
        state.trips.unshift(created);
        state.daysByTrip.set(id, []);
        ensureAutoDays(state, created);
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
        const body = req.postDataJSON();
        const oldStart = trip.start_date;
        const oldEnd = trip.end_date;
        const newStart = body.start_date ?? oldStart;
        const newEnd = body.end_date ?? oldEnd;
        const oldDates = enumerateDates(oldStart, oldEnd);
        const newDates = enumerateDates(newStart, newEnd);
        if (newDates.length > 60) {
          return route.fulfill({ status: 422, json: { code: 'TRIP_DURATION_EXCEEDED', message: 'TRIP_DURATION_EXCEEDED', fieldErrors: [] } });
        }
        const daysList = state.daysByTrip.get(id) ?? [];
        const isShift = newStart !== oldStart && oldDates.length === newDates.length;
        if (isShift) {
          const delta = Math.round((Date.parse(newStart) - Date.parse(oldStart)) / 86400000);
          for (const d of daysList) d.date = addDays(d.date, delta);
          for (const seg of state.destsByTrip.get(id) ?? []) {
            seg.start_date = addDays(seg.start_date, delta);
            seg.end_date = addDays(seg.end_date, delta);
          }
        } else {
          const outDays = daysList.filter(d => d.date < newStart || d.date > newEnd);
          const nonEmpty = outDays.filter(d => (state.itemsByDay.get(d.day_id) ?? []).length > 0);
          if (nonEmpty.length > 0) {
            const policy = body.out_of_range_policy;
            if (!policy) {
              const fieldErrors = nonEmpty.map(d => ({
                field: 'out_of_range_day',
                message: JSON.stringify({
                  day_id: d.day_id,
                  local_date: d.date,
                  day_no: daysList.findIndex(x => x.day_id === d.day_id) + 1,
                  item_count: (state.itemsByDay.get(d.day_id) ?? []).length,
                }),
              }));
              return route.fulfill({
                status: 422,
                json: { code: 'DAYS_CONTAIN_ITEMS', message: 'DAYS_CONTAIN_ITEMS', fieldErrors },
              });
            }
            if (policy === 'MOVE_TO_LAST_DAY') {
              let lastDay = daysList.find(d => d.date === newEnd);
              if (!lastDay) {
                const did = `day-${state.daySeq++}`;
                lastDay = { day_id: did, id: did, date: newEnd };
                daysList.push(lastDay);
                state.itemsByDay.set(did, []);
                state.legsByDay.set(did, []);
              }
              const targetItems = state.itemsByDay.get(lastDay.day_id) ?? [];
              for (const od of outDays) {
                targetItems.push(...(state.itemsByDay.get(od.day_id) ?? []));
                state.itemsByDay.delete(od.day_id);
                state.legsByDay.delete(od.day_id);
              }
              state.itemsByDay.set(lastDay.day_id, targetItems);
              rebuildLegs(state, lastDay.day_id);
              state.daysByTrip.set(id, daysList.filter(d => d.date >= newStart && d.date <= newEnd));
            } else if (policy === 'DELETE_ITEMS') {
              const hasLocked = outDays.some(d => (state.itemsByDay.get(d.day_id) ?? []).some(it => it.locked));
              if (hasLocked) {
                return route.fulfill({ status: 422, json: { code: 'ITEM_LOCKED', message: 'ITEM_LOCKED', fieldErrors: [] } });
              }
              for (const od of outDays) {
                state.itemsByDay.delete(od.day_id);
                state.legsByDay.delete(od.day_id);
              }
              state.daysByTrip.set(id, daysList.filter(d => d.date >= newStart && d.date <= newEnd));
            }
          } else if (outDays.length > 0) {
            state.daysByTrip.set(id, daysList.filter(d => d.date >= newStart && d.date <= newEnd));
          }
        }
        const { out_of_range_policy: _omit, ...rest } = body;
        Object.assign(trip, rest, { version: Number(trip.version ?? 1) + 1 });
        ensureAutoDays(state, trip);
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

    const ensureMatch = path.match(/\/trips\/([^/]+)\/days\/ensure$/);
    if (ensureMatch && method === 'POST') {
      const id = decodeURIComponent(ensureMatch[1]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === id);
      if (!trip) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Trip not found' } });
      if (trip.state !== 'COMPLETED' && trip.state !== 'CANCELLED') {
        if (ensureAutoDays(state, trip)) trip.version = Number(trip.version ?? 1) + 1;
      }
      return route.fulfill({ json: { items: state.daysByTrip.get(id) ?? [], next_cursor: null } });
    }

    const moveMatch = path.match(/\/trips\/([^/]+)\/items\/([^/]+)\/move$/);
    if (moveMatch && method === 'POST') {
      const tid = decodeURIComponent(moveMatch[1]);
      const iid = decodeURIComponent(moveMatch[2]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === tid);
      if (state.failNextMove) {
        state.failNextMove = false;
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: 'Synthetic move outage' } });
      }
      const body = req.postDataJSON();
      const targetDayId = body.target_day_id;
      const daysList = state.daysByTrip.get(tid) ?? [];
      let sourceDayId = null;
      let moved = null;
      for (const d of daysList) {
        const list = state.itemsByDay.get(d.day_id) ?? [];
        const idx = list.findIndex(x => (x.item_id ?? x.id) === iid);
        if (idx >= 0) {
          sourceDayId = d.day_id;
          moved = list[idx];
          break;
        }
      }
      if (!moved || !daysList.some(d => d.day_id === targetDayId)) {
        return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Item or day missing' } });
      }
      if (moved.locked) {
        return route.fulfill({ status: 422, json: { code: 'ITEM_LOCKED', message: 'ITEM_LOCKED', fieldErrors: [] } });
      }
      const srcItems = (state.itemsByDay.get(sourceDayId) ?? []).filter(x => x.item_id !== iid);
      state.itemsByDay.set(sourceDayId, srcItems);
      rebuildLegs(state, sourceDayId);
      const tgtItems = (state.itemsByDay.get(targetDayId) ?? []).filter(x => x.item_id !== iid);
      const pos = body.position !== undefined ? Math.max(0, Math.min(body.position, tgtItems.length)) : tgtItems.length;
      tgtItems.splice(pos, 0, moved);
      state.itemsByDay.set(targetDayId, tgtItems);
      rebuildLegs(state, targetDayId);
      if (trip) trip.version = Number(trip.version ?? 1) + 1;
      return route.fulfill({ json: { ...moved, version: trip?.version ?? 1 } });
    }

    const daysMatch = path.match(/\/trips\/([^/]+)\/days$/);
    if (daysMatch) {
      const id = decodeURIComponent(daysMatch[1]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === id);
      const list = state.daysByTrip.get(id) ?? [];
      if (method === 'GET') return route.fulfill({ json: { items: list, next_cursor: null } });
      if (method === 'POST') {
        const body = req.postDataJSON();
        const did = `day-${state.daySeq++}`;
        const day = { day_id: did, id: did, date: body.date };
        list.push(day);
        list.sort((a, b) => a.date.localeCompare(b.date));
        state.daysByTrip.set(id, list);
        state.itemsByDay.set(did, []);
        state.legsByDay.set(did, []);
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
      rebuildLegs(state, did);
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
        rebuildLegs(state, did);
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
      if (method === 'DELETE') {
        if (curr.some(x => x.locked)) {
          return route.fulfill({ status: 422, json: { code: 'ITEM_LOCKED', message: 'ITEM_LOCKED', fieldErrors: [] } });
        }
        const deleted = curr.length;
        state.itemsByDay.set(did, []);
        state.legsByDay.set(did, []);
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ json: { day_id: did, deleted_count: deleted, version: trip?.version ?? 1 } });
      }
      if (method === 'POST') {
        const body = req.postDataJSON();
        const place = MOCK_PLACES.find(p => p.place_id === body.place_id) ?? MOCK_PLACES[0];
        const created = {
          item_id: `item-${state.itemSeq++}`,
          place_id: place.place_id,
          place_name: place.name,
          snapshot: place,
          duration_minutes: 60,
          planned_start: body.planned_start ?? null,
          activity_type: body.activity_type ?? 'VISIT',
          note: body.note ?? '',
          locked: false,
        };
        curr.push(created);
        state.itemsByDay.set(did, curr);
        rebuildLegs(state, did, trip?.default_transport_mode ?? 'MOTORBIKE');
        if (trip) trip.version = Number(trip.version ?? 1) + 1;
        return route.fulfill({ status: 201, json: created });
      }
    }

    const dayPatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)$/);
    if (dayPatch && method === 'PATCH') {
      const tid = decodeURIComponent(dayPatch[1]);
      const did = decodeURIComponent(dayPatch[2]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === tid);
      const dayList = state.daysByTrip.get(tid) ?? [];
      const day = dayList.find(d => d.day_id === did);
      if (!day) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Day missing' } });
      Object.assign(day, req.postDataJSON());
      if (trip) trip.version = Number(trip.version ?? 1) + 1;
      return route.fulfill({ json: day });
    }

    const scheduleMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/schedule$/);
    if (scheduleMatch && method === 'GET') {
      const tid = decodeURIComponent(scheduleMatch[1]);
      const did = decodeURIComponent(scheduleMatch[2]);
      const day = (state.daysByTrip.get(tid) ?? []).find(d => d.day_id === did);
      if (!day) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Day missing' } });
      return route.fulfill({
        json: computeMockSchedule(day, state.itemsByDay.get(did) ?? [], state.legsByDay.get(did) ?? []),
      });
    }

    const optimizeMatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/optimize$/);
    if (optimizeMatch && method === 'POST') {
      const tid = decodeURIComponent(optimizeMatch[1]);
      const did = decodeURIComponent(optimizeMatch[2]);
      const body = req.postDataJSON() ?? {};
      state.optimizeCalls.push({ tid, did, body });
      if (state.optimizeMode === 'error503') {
        return route.fulfill({ status: 503, json: { code: 'ROUTING_UNAVAILABLE', message: 'ROUTING_UNAVAILABLE' } });
      }
      const curr = state.itemsByDay.get(did) ?? [];
      const ids = curr.map(it => it.item_id ?? it.id);
      if (state.optimizeMode === 'no-improve' || ids.length < 2) {
        return route.fulfill({
          json: {
            improved: false,
            algorithm: 'EXACT',
            before: { total_distance_m: 4200, total_duration_seconds: 600, total_wait_minutes: 0, warning_count: 0 },
            after: { total_distance_m: 4200, total_duration_seconds: 600, total_wait_minutes: 0, warning_count: 0 },
            proposed_item_ids: ids,
            credits_used: 0,
          },
        });
      }
      const proposed = [ids[0], ...ids.slice(1).reverse()];
      if (!body.keep_first && ids.length >= 2) {
        proposed.splice(0, proposed.length, ...[...ids].reverse());
      }
      const isHeuristic = state.optimizeMode === 'heuristic';
      return route.fulfill({
        json: {
          improved: true,
          algorithm: isHeuristic ? 'HEURISTIC' : 'EXACT',
          before: { total_distance_m: 8400, total_duration_seconds: 1200, total_wait_minutes: 10, warning_count: 1 },
          after: { total_distance_m: 3100, total_duration_seconds: 480, total_wait_minutes: 0, warning_count: 0 },
          proposed_item_ids: proposed,
          credits_used: 9,
        },
      });
    }

    const legPatch = path.match(/\/trips\/([^/]+)\/days\/([^/]+)\/travel-legs\/([^/]+)$/);
    if (legPatch && method === 'PATCH') {
      const tid = decodeURIComponent(legPatch[1]);
      const did = decodeURIComponent(legPatch[2]);
      const lid = decodeURIComponent(legPatch[3]);
      const trip = state.trips.find(t => (t.trip_id ?? t.id) === tid);
      const legs = state.legsByDay.get(did) ?? [];
      const target = legs.find(l => l.leg_id === lid);
      if (target) {
        const patch = req.postDataJSON();
        target.mode = patch.mode;
        if (patch.mode === 'SELF_MANAGED') {
          target.status = 'SELF_MANAGED';
          target.distance_m = null;
          target.duration_seconds = null;
          target.fallback = false;
          target.geometry = null;
        } else {
          target.status = 'READY';
          target.distance_m = 1500;
          target.duration_seconds = 600;
          target.fallback = false;
        }
      }
      if (trip) trip.version = Number(trip.version ?? 1) + 1;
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
  // === 1. Trip List + Auto-created Days + Phase 2 Workspace UX ===
  {
    const state = makeState([
      { trip_id: 't-future', name: 'Planned Future', start_date: '2027-06-01', end_date: '2027-06-03', state: 'PLANNED', version: 1 },
      { trip_id: 't-ongoing', name: 'Ongoing Now', start_date: addDays(TODAY, -1), end_date: addDays(TODAY, 2), state: 'PLANNED', version: 1 },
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

    await page.locator('[data-testid="trip-list-card"]').first().waitFor();
    const upcomingTitles = await page.locator('[data-testid="trip-list-card"] h3').allInnerTexts();
    assert.deepEqual(upcomingTitles, ['Ongoing Now', 'Planned Future'], `Bad upcoming order: ${JSON.stringify(upcomingTitles)}`);
    pass('tier1-upcoming-tab-ongoing-first');

    await page.getByTestId('trip-tab-draft').click();
    const draftText = await page.locator('[data-testid="trip-list-card"]').first().innerText();
    assert.ok(draftText.includes('Overdue Draft') && draftText.includes('Đã quá ngày'));
    pass('tier1-draft-tab-past-due-badge');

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

    // KPI <= 6 clicks with auto-created days (no "Tạo ngày đầu tiên")
    let clicks = 0;
    const click = async loc => { clicks += 1; await loc.click(); };
    await click(page.getByTestId('trip-create-cta')); // 1
    await page.locator('#trip-create-name').fill('KPI Journey');
    await page.locator('#trip-create-start').fill('2027-02-10');
    await page.locator('#trip-create-end').fill('2027-02-12');
    await click(page.getByTestId('trip-create-submit')); // 2
    await page.getByRole('heading', { name: 'KPI Journey', level: 1 }).waitFor();
    assert.equal(await page.getByRole('contentinfo').count(), 0, 'Footer must be hidden in Trip Workspace');
    assert.equal(await page.getByTestId('trip-tab-overview').count(), 0, 'Overview tab must be removed');
    const dayTabs = page.getByRole('tablist', { name: 'Danh sách ngày' }).getByRole('tab');
    assert.equal(await dayTabs.count(), 3, '3 days must be auto-created on POST /me/trips');
    assert.ok((await dayTabs.nth(0).innerText()).includes('Ngày 1 · 10/02'));
    await click(page.getByTestId('trip-add-place-cta')); // 3
    await click(page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).first()); // 4
    await page.getByTestId('trip-timeline-item').first().waitFor();
    assert.ok(clicks <= 6, `KPI exceeded 6 clicks: ${clicks}`);
    pass('kpi-auto-days-first-stop-within-6-clicks', `clicks=${clicks}`);

    // Add 2 more stops while Add Place sheet is open
    await page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).nth(1).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Thêm', exact: true }).nth(2).click();
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');

    // Warning banner at top of Itinerary + visible Settings button next to title
    const itinerary = page.locator('section[aria-label="Lịch trình trong ngày"]');
    const warnBanner = itinerary.getByTestId('trip-warnings-banner');
    await warnBanner.waitFor();
    const warnText = await warnBanner.innerText();
    assert.ok(warnText.includes('vượt ngân sách') && warnText.includes('chưa có giá'));
    assert.ok(state.maxInflightSummaries <= 3);
    assert.equal(await page.getByTestId('trip-settings-button').isVisible(), true, 'Settings button must be visible next to title');
    pass('itinerary-warnings-banner-and-settings-button', `maxInflight=${state.maxInflightSummaries}`);

    // Verify Phase 3 real schedule times, MOTORBIKE default, solid+dashed polylines, duration, and HOURS_UNKNOWN note excluded from badge
    const timelineText = await itinerary.innerText();
    assert.ok(timelineText.includes('08:00–09:00'), `Expected computed arrival 08:00–09:00, got: ${timelineText}`);
    assert.ok(timelineText.includes('Chưa rõ giờ mở cửa'), 'Expected muted HOURS_UNKNOWN note');
    assert.equal(await page.getByTestId('day-warning-badge').count(), 0, 'HOURS_UNKNOWN must NOT increment warning badge');
    assert.equal(await page.getByTestId('travel-leg').count(), 2);
    assert.ok(timelineText.includes('Xe máy'), 'Default leg mode must be MOTORBIKE (Xe máy)');
    assert.ok(timelineText.includes('10p'), 'Ready leg must show duration');
    assert.ok(timelineText.includes('đường chim bay'), 'Fallback leg must show straight-line label');
    const mapSummary = await page.getByTestId('trip-map-summary').innerText();
    assert.ok(mapSummary.includes('km') && mapSummary.includes('10p') && mapSummary.includes('một phần'), `Unexpected map summary: ${mapSummary}`);
    const solidRouteCount = await page.locator('.st-trip-route').count();
    const fallbackRouteCount = await page.locator('.st-trip-route-fallback').count();
    assert.equal(solidRouteCount, 1, `Expected 1 solid road polyline, got ${solidRouteCount}`);
    assert.equal(fallbackRouteCount, 1, `Expected 1 dashed fallback polyline, got ${fallbackRouteCount}`);
    pass('schedule-motorbike-solid-dashed-map-and-duration');

    // Change leg 2 to SELF_MANAGED -> must NOT show "đường chim bay"
    const leg2 = page.getByTestId('travel-leg').nth(1);
    await leg2.getByRole('combobox', { name: 'Phương tiện di chuyển' }).click();
    await page.getByRole('option', { name: 'Tự túc', exact: true }).click();
    await page.waitForTimeout(200);
    const leg2Text = await leg2.innerText();
    assert.ok(leg2Text.includes('Tự túc di chuyển') && !leg2Text.includes('đường chim bay'), `Unexpected SELF_MANAGED leg: ${leg2Text}`);
    assert.equal(await page.locator('.st-trip-route-fallback').count(), 0, 'SELF_MANAGED must not draw fallback polyline');
    pass('self-managed-leg-no-straight-line-label');

    // Change day start_time to 09:30 -> Stop 1 arrival updates to 09:30–10:30
    const startInput = page.getByTestId('day-start-time-input');
    await startInput.fill('09:30');
    await startInput.press('Enter');
    await page.waitForTimeout(200);
    assert.ok((await page.getByTestId('stop-schedule-time').first().innerText()).includes('09:30–10:30'));
    pass('day-start-time-recomputes-schedule');

    // Stop 1: LUNCH at 14:30 -> OUTSIDE_MEAL_WINDOW warning + badge 1 -> 1-click fix to 11:30 clears badge + clear note to ""
    await page.getByTestId('trip-timeline-item').first().getByRole('button', { name: /^Chi tiết / }).click();
    await page.getByRole('combobox', { name: 'Loại hoạt động' }).click();
    await page.getByRole('option', { name: 'Bữa trưa', exact: true }).click();
    await page.getByLabel('Giờ cố định (tùy chọn)').fill('14:30');
    await page.getByLabel('Ghi chú điểm dừng').fill('');
    await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    const savedItem1 = state.itemsByDay.get([...state.itemsByDay.keys()][0])[0];
    assert.equal(savedItem1.note, '', 'Clearing note must persist empty string ""');
    await page.getByTestId('stop-warning-OUTSIDE_MEAL_WINDOW').waitFor();
    assert.equal((await page.getByTestId('day-warning-badge').innerText()).trim(), '1');
    await page.getByTestId('stop-warning-apply-fix').click();
    await page.waitForTimeout(250);
    assert.equal(await page.getByTestId('stop-warning-OUTSIDE_MEAL_WINDOW').count(), 0);
    assert.equal(await page.getByTestId('day-warning-badge').count(), 0);
    assert.ok((await page.getByTestId('stop-schedule-time').first().innerText()).includes('11:30–12:30'));
    pass('lunch-1430-warning-one-click-fix-and-clear-note');

    // Day tablist arrow-key navigation
    await dayTabs.nth(0).focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(150);
    assert.equal(await dayTabs.nth(1).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
    assert.equal(await dayTabs.nth(2).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    await page.waitForTimeout(150);
    assert.equal(await dayTabs.nth(0).getAttribute('aria-selected'), 'true');
    pass('day-tablist-arrow-key-navigation');

    // "Thêm 1 ngày" extends trip from 3 to 4 days
    await page.getByTestId('trip-extend-day-cta').click();
    await page.waitForTimeout(200);
    assert.equal(await dayTabs.count(), 4);
    assert.ok((await dayTabs.nth(3).innerText()).includes('Ngày 4 · 13/02'));
    pass('extend-trip-one-day');

    // Day options: no "Đổi ngày tham quan", only "Xóa hết địa điểm trong ngày"
    await page.getByRole('button', { name: 'Tùy chọn ngày', exact: true }).click();
    assert.equal(await page.getByRole('menuitem', { name: 'Đổi ngày tham quan' }).count(), 0);
    assert.equal(await page.getByRole('menuitem', { name: 'Xóa ngày này' }).count(), 0);
    await page.getByRole('menuitem', { name: 'Xóa hết địa điểm trong ngày', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    pass('day-options-v3-strict-actions');

    // Map markers without covering popup
    await page.locator('.leaflet-container').waitFor();
    assert.equal(await page.locator('.tp-map-stop-card').count(), 0);
    assert.equal(await page.locator('.tp-map-marker').count(), 3);
    pass('map-markers-without-covering-popup');

    // Keyboard reorder (focus retention + aria-live)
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
    assert.equal(focusedInsideMoved, true);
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
    assert.equal(state.orderPutCount, ordersBefore);
    pass('dnd-escape-cancel-zero-api-calls');

    // Cross-day move via row dropdown menu + Undo toast
    const moveTargetId = await items.nth(0).getAttribute('data-item-id');
    await items.nth(0).getByRole('button', { name: /^Tùy chọn điểm dừng / }).click();
    await page.getByRole('menuitem', { name: 'Chuyển sang ngày…', exact: true }).click();
    await page.getByTestId('move-stop-dialog').getByRole('button', { name: /Ngày 2 · 11\/02/ }).click();
    await page.waitForTimeout(200);
    assert.equal(await items.count(), 2, 'Source day must have 2 stops after move');
    await page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
    await page.waitForTimeout(250);
    assert.equal(await items.count(), 3, 'Undo must restore stop back to Day 1');
    assert.equal(await items.nth(0).getAttribute('data-item-id'), moveTargetId, 'Stop must return to original position');
    pass('cross-day-move-menu-and-undo');

    // Cross-day move failure rollback (never duplicate across two days)
    state.failNextMove = true;
    await items.nth(0).getByRole('button', { name: /^Tùy chọn điểm dừng / }).click();
    await page.getByRole('menuitem', { name: 'Chuyển sang ngày…', exact: true }).click();
    await page.getByTestId('move-stop-dialog').getByRole('button', { name: /Ngày 2 · 11\/02/ }).click();
    await page.waitForTimeout(250);
    assert.equal(await items.count(), 3, 'Failed move must roll back to Day 1');
    const day1Count = [...state.itemsByDay.values()].reduce((acc, list) => acc + list.filter(x => x.item_id === moveTargetId).length, 0);
    assert.equal(day1Count, 1, 'Item must never be duplicated across days');
    pass('cross-day-move-error-rollback-no-duplicate');

    // Stop Sheet: 503 + 409 conflict preserve draft + Lock hint on Day field + Snapshot refresh + Move via Select
    await items.first().getByRole('button', { name: /^Chi tiết / }).click();
    assert.equal(await page.getByRole('dialog').count(), 1);
    await page.waitForTimeout(300);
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
    assert.equal(coveredPoints, 0);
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

    // Lock shows unlock reminder on "Ngày" FormField, unlock + clear-day locked rejection
    await page.getByRole('button', { name: 'Khóa điểm dừng', exact: true }).click();
    await page.waitForTimeout(150);
    assert.equal(await noteField.isDisabled(), true);
    assert.ok((await page.getByRole('dialog').innerText()).includes('Mở khóa điểm dừng trước khi chuyển sang ngày khác'));
    await page.getByRole('button', { name: 'Cập nhật thông tin địa điểm', exact: true }).click();
    await page.waitForTimeout(150);
    assert.ok(state.snapshotRefreshCount >= 1);
    await page.keyboard.press('Escape');

    // Locked stop blocks "Xóa hết địa điểm trong ngày"
    await page.getByRole('button', { name: 'Tùy chọn ngày', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Xóa hết địa điểm trong ngày', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xóa hết địa điểm', exact: true }).click();
    await page.waitForTimeout(200);
    assert.equal(await items.count(), 3, 'Locked stop must keep day items intact on clear 422');
    assert.ok((await page.getByRole('alert').first().innerText()).includes('đang khóa'));
    pass('clear-day-items-locked-422-preserves-stops');

    // Unlock and move stop to Day 4 via TripStopSheet "Ngày" Select
    await items.first().getByRole('button', { name: /^Chi tiết / }).click();
    await page.getByRole('button', { name: 'Mở khóa điểm dừng', exact: true }).click();
    await page.waitForTimeout(150);
    await page.getByRole('combobox', { name: 'Ngày', exact: true }).click();
    await page.getByRole('option', { name: /Ngày 4 · 13\/02/ }).click();
    await page.waitForTimeout(250);
    assert.equal(await items.count(), 2, 'Moving from StopSheet moves item out of Day 1 and closes sheet');
    pass('stop-sheet-lock-hint-and-move-via-select');

    // Settings DAYS_CONTAIN_ITEMS policy dialog (Cancel keeps Sheet open, then MOVE_TO_LAST_DAY)
    await page.getByTestId('trip-settings-button').click();
    await page.locator('#trip-settings-end').fill('2027-02-12');
    await page.getByRole('button', { name: 'Áp dụng thay đổi', exact: true }).click();
    const policyDialog = page.getByTestId('out-of-range-policy-dialog');
    await policyDialog.waitFor();
    assert.ok((await policyDialog.innerText()).includes('1 điểm'));
    await policyDialog.getByRole('button', { name: 'Hủy', exact: true }).click();
    await policyDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#trip-settings-end').isVisible(), true, 'Cancel must keep Settings sheet open');
    await page.getByRole('button', { name: 'Áp dụng thay đổi', exact: true }).click();
    await policyDialog.waitFor();
    await policyDialog.getByRole('button', { name: 'Chuyển sang ngày cuối', exact: true }).click();
    await policyDialog.waitFor({ state: 'hidden' });
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await dayTabs.first().waitFor();
    assert.equal(await dayTabs.count(), 3, 'Shortening with MOVE_TO_LAST_DAY leaves 3 days');
    pass('settings-days-contain-items-policy-dialog');

    // Clear all stops in Day 1 (unlocked) keeps Day 1 tab
    await page.getByRole('button', { name: 'Tùy chọn ngày', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Xóa hết địa điểm trong ngày', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xóa hết địa điểm', exact: true }).click();
    await page.waitForTimeout(200);
    assert.equal(await items.count(), 0);
    assert.equal(await dayTabs.count(), 3, 'Day tab remains after clearing items');
    assert.equal(await page.getByTestId('trip-optimize-btn').isDisabled(), true, 'Optimize disabled with < 2 stops');
    // Check Day 3 now holds moved stop from Day 4
    await dayTabs.nth(2).click();
    await page.waitForTimeout(200);
    assert.equal(await items.count(), 1, 'Day 3 received the stop moved from shortened Day 4');
    pass('clear-day-items-keeps-day-row');

    // Phase 4 Optimize Dialog: > 20 stops disabled + hint, HEURISTIC badge, !improved, 503 message, Apply + Undo
    const activeTripId = state.trips[0].trip_id;
    const day3Obj = state.daysByTrip.get(activeTripId)[2];
    const day3Id = day3Obj.day_id;
    const baseItemsDay3 = [...state.itemsByDay.get(day3Id)];
    const extra20 = Array.from({ length: 20 }, (_, i) => ({
      item_id: `opt-extra-${i + 1}`,
      place_id: MOCK_PLACES[i % MOCK_PLACES.length].place_id,
      place_name: `Extra ${i + 1}`,
      snapshot: MOCK_PLACES[i % MOCK_PLACES.length],
      duration_minutes: 30,
      locked: false,
    }));
    state.itemsByDay.set(day3Id, [...baseItemsDay3, ...extra20]);
    await dayTabs.nth(0).click();
    await page.waitForTimeout(100);
    await dayTabs.nth(2).click();
    await page.waitForTimeout(150);
    assert.equal(await page.getByTestId('trip-optimize-btn').isDisabled(), true, 'Optimize disabled with > 20 stops');
    assert.ok((await page.getByTestId('trip-optimize-hint').innerText()).includes('20'));

    // Restore to 3 stops for dialog flows
    state.itemsByDay.set(day3Id, [...baseItemsDay3, extra20[0], extra20[1]]);
    await dayTabs.nth(0).click();
    await page.waitForTimeout(100);
    await dayTabs.nth(2).click();
    await page.waitForTimeout(150);
    const origOrder = await items.evaluateAll(els => els.map(e => e.getAttribute('data-item-id')));
    assert.equal(origOrder.length, 3);
    assert.equal(await page.getByTestId('trip-optimize-btn').isDisabled(), false);

    // 503 error state preserves itinerary unchanged
    state.optimizeMode = 'error503';
    await page.getByTestId('trip-optimize-btn').click();
    await page.getByTestId('trip-optimize-dialog').waitFor();
    await page.getByTestId('optimize-run-btn').click();
    await page.getByTestId('optimize-error').waitFor();
    assert.ok(
      (await page.getByTestId('optimize-error').innerText()).includes('Chưa tối ưu được lúc này, lịch trình của bạn vẫn được giữ nguyên.'),
      'Expected exact 503 message',
    );
    await page.getByTestId('optimize-keep-btn').click();
    await page.getByTestId('trip-optimize-dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(await items.evaluateAll(els => els.map(e => e.getAttribute('data-item-id'))), origOrder);

    // !improved state
    state.optimizeMode = 'no-improve';
    await page.getByTestId('trip-optimize-btn').click();
    await page.getByTestId('optimize-run-btn').click();
    await page.getByTestId('optimize-no-improvement').waitFor();
    assert.equal(await page.getByTestId('optimize-apply-btn').count(), 0);
    await page.getByTestId('optimize-keep-btn').click();
    await page.getByTestId('trip-optimize-dialog').waitFor({ state: 'hidden' });

    // HEURISTIC badge + Before/After comparison + Apply + Undo restores original order
    state.optimizeMode = 'heuristic';
    await page.getByTestId('trip-optimize-btn').click();
    await page.getByLabel('Giữ điểm đầu').click();
    await page.getByTestId('optimize-run-btn').click();
    await page.getByTestId('optimize-comparison').waitFor();
    assert.ok((await page.getByTestId('optimize-heuristic-badge').innerText()).includes('Đề xuất tốt'));
    assert.ok((await page.getByTestId('optimize-comparison').innerText()).includes('8,4 km'));
    assert.ok((await page.getByTestId('optimize-comparison').innerText()).includes('3,1 km'));
    await page.getByTestId('optimize-apply-btn').click();
    await page.getByTestId('trip-optimize-dialog').waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    const appliedOrder = await items.evaluateAll(els => els.map(e => e.getAttribute('data-item-id')));
    assert.deepEqual(appliedOrder, [origOrder[0], origOrder[2], origOrder[1]]);
    // An earlier move toast may still be on screen with its own undo button.
    await page.getByRole('status').filter({ hasText: 'Đã áp dụng lộ trình tối ưu.' }).getByRole('button', { name: 'Hoàn tác', exact: true }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(await items.evaluateAll(els => els.map(e => e.getAttribute('data-item-id'))), origOrder);
    // Reset Day 3 back to 1 stop so mobile-390x844 check sees clean state
    state.itemsByDay.set(day3Id, baseItemsDay3);
    await dayTabs.nth(0).click();
    await page.waitForTimeout(100);
    await dayTabs.nth(2).click();
    await page.waitForTimeout(150);
    pass('optimize-dialog-503-no-improve-heuristic-apply-undo');

    // Mobile 390x844 + 5 breakpoints Light/Dark/EN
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
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-theme-toggle').click();
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    await page.getByTestId('header-avatar-menu').click();
    await page.getByTestId('menu-locale-toggle').click();
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    await page.waitForTimeout(150);
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.ok((await page.getByTestId('trip-extend-day-cta').innerText()).includes('Add 1 day'));
    assert.ok((await page.getByRole('tab').first().innerText()).includes('Day 1'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Dark EN overflow');
    pass('responsive-5-breakpoints-light-dark-en');

    await ctx.close();
  }

  // === 2. Reduced-motion reorder check ===
  {
    const state = makeState([
      { trip_id: 't-rm', name: 'RM Trip', start_date: '2027-03-01', end_date: '2027-03-02', state: 'DRAFT', version: 1 },
    ]);
    state.daysByTrip.set('t-rm', [
      { day_id: 'd-1', id: 'd-1', date: '2027-03-01' },
      { day_id: 'd-2', id: 'd-2', date: '2027-03-02' },
    ]);
    state.itemsByDay.set('d-1', [
      { item_id: 'i-1', place_id: 'place-1', place_name: 'Điểm đến 1', snapshot: MOCK_PLACES[0], duration_minutes: 60, locked: false },
      { item_id: 'i-2', place_id: 'place-2', place_name: 'Điểm đến 2', snapshot: MOCK_PLACES[1], duration_minutes: 60, locked: false },
    ]);
    state.itemsByDay.set('d-2', []);
    state.legsByDay.set('d-1', []);
    state.legsByDay.set('d-2', []);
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
