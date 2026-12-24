import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type Resource, type TravelClient } from '../../../shared/api';
import { hydratePlaceWithOpenData, loadOpenDataPlaces } from '../../places/osmCatalog';
import { cachedTaxonomy } from '../../places/catalogCache';
import { rowId, snapshot } from '../TripMap';
import {
  compareIsoDates,
  enumerateIsoDates,
  parseTripWarnings,
  type TripWarningCode,
} from '../tripDateUtils';
import type { BatchCreateState, DaySummaryCacheEntry } from '../TripOverviewPanel';

export type SyncState = 'idle' | 'editing' | 'saving' | 'saved' | 'failed' | 'conflict';
export type DaysStatus = 'loading' | 'error' | 'ready';

export interface TripOperation {
  tripId?: string;
  dayId?: string;
  path: string;
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  editorId?: string;
  key?: string;
  confirmed?: boolean;
  result?: Resource;
  after?: (result: Resource) => Promise<void> | void;
  onError?: (cause: unknown) => Promise<boolean> | boolean;
  revertOnError?: () => void;
}

function apiErrorCode(error: unknown): string {
  if (!(error instanceof ApiError)) return '';
  return String(error.body?.message ?? error.body?.code ?? '');
}

export function formatTripError(error: unknown, locale: 'vi' | 'en'): string {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    if (code === 'DAYS_OUTSIDE_DATE_RANGE') {
      return locale === 'en'
        ? 'Cannot shorten the date range while trip days fall outside it. Move or remove those days first.'
        : 'Không thể thu ngắn khoảng ngày vì vẫn còn ngày tham quan nằm ngoài khoảng mới. Hãy dời hoặc xóa các ngày đó trước.';
    }
    if (code === 'SEGMENTS_OUTSIDE_DATE_RANGE') {
      return locale === 'en'
        ? 'Cannot shorten the date range while destination segments fall outside it.'
        : 'Không thể thu ngắn khoảng ngày vì vẫn còn chặng điểm đến nằm ngoài khoảng mới. Hãy điều chỉnh điểm đến trước.';
    }
    if (code === 'ITEM_LOCKED') {
      return locale === 'en'
        ? 'Unlock this stop before editing or reordering.'
        : 'Mở khóa địa điểm trước khi chỉnh sửa hoặc đổi thứ tự.';
    }
    if (error.status === 409 || error.status === 412) {
      return locale === 'en'
        ? 'This trip changed elsewhere. Load the latest version to reconcile before retrying.'
        : 'Nội dung đã thay đổi ở nơi khác. Tải phiên bản mới để đối chiếu trước khi lưu.';
    }
    if (error.status === 401) {
      return locale === 'en'
        ? 'Your session has expired. Sign in again to continue.'
        : 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.';
    }
    if (error.status === 502 || error.status === 503 || error.status === 504) {
      return locale === 'en'
        ? 'Service temporarily unavailable. Your draft is preserved; please retry.'
        : 'Dịch vụ tạm thời chưa phản hồi. Nội dung bạn nhập vẫn được giữ; hãy thử lại.';
    }
    if (error.status === 404) {
      return locale === 'en'
        ? 'Record not found. Reload the itinerary to refresh.'
        : 'Không tìm thấy dữ liệu này. Tải lại lịch trình để cập nhật.';
    }
    if (error.status === 422) {
      return locale === 'en'
        ? 'Change is incompatible with the itinerary. Check date bounds and locked stops.'
        : 'Thay đổi chưa phù hợp với lịch trình. Kiểm tra khoảng ngày và các địa điểm đang khóa.';
    }
    if (error.status === 400) {
      return locale === 'en'
        ? 'Please review your inputs and try again.'
        : 'Kiểm tra lại thông tin đã nhập rồi thử lưu lại.';
    }
  }
  return locale === 'en'
    ? 'Could not reach the server. Your unsaved edits are preserved.'
    : 'Chưa kết nối được với hệ thống. Kiểm tra mạng rồi thử lại; nội dung đang nhập vẫn được giữ.';
}

function isTimeoutOrUnknownOutcome(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status === 502 || error.status === 504;
}

export function useTripWorkspace(
  travel: TravelClient,
  tripId: string,
  initialDayId: string | null | undefined,
  locale: 'vi' | 'en',
  onDayUrlSync?: (dayId: string | null) => void,
) {
  const [trip, setTrip] = useState<Resource | null>(null);
  const [tripWarnings, setTripWarnings] = useState<TripWarningCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrorKind, setLoadErrorKind] = useState<'none' | 'not-found' | 'forbidden' | 'error'>('none');
  const [loadErrorMsg, setLoadErrorMsg] = useState('');

  const [days, setDays] = useState<Resource[]>([]);
  const [daysStatus, setDaysStatus] = useState<DaysStatus>('loading');
  const [activeDay, setActiveDay] = useState<Resource | null>(null);
  const [items, setItems] = useState<Resource[]>([]);
  const [legs, setLegs] = useState<Resource[]>([]);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [daySummaries, setDaySummaries] = useState<Record<string, DaySummaryCacheEntry>>({});
  const [batchState, setBatchState] = useState<BatchCreateState | null>(null);

  const [categories, setCategories] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [openDataPlaces, setOpenDataPlaces] = useState<Resource[]>([]);

  const [sync, setSync] = useState<SyncState>('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [lastMovedItemId, setLastMovedItemId] = useState('');
  const [dirtyVersion, setDirtyVersion] = useState(0);

  const tripRef = useRef<Resource | null>(null);
  const dayRef = useRef('');
  const requestGen = useRef(0);
  const mutationLock = useRef(false);
  const queued = useRef<TripOperation[]>([]);
  const failedOp = useRef<TripOperation | null>(null);
  const dirtyEditors = useRef(new Set<string>());
  const batchLockRef = useRef(false);
  const batchRunIdRef = useRef(0);
  const daySummariesRef = useRef<Record<string, DaySummaryCacheEntry>>({});
  const summaryInflightRef = useRef(new Set<string>());
  const moveTimerRef = useRef<number | null>(null);

  const base = `/trips/${tripId}`;
  const dayId = activeDay ? rowId(activeDay) : '';
  const dayBase = dayId ? `${base}/days/${dayId}` : '';

  const applyTrip = useCallback((value: Resource, headers?: Headers) => {
    tripRef.current = value;
    setTrip(value);
    if (headers) {
      setTripWarnings(parseTripWarnings(headers));
    }
  }, []);

  const refreshTrip = useCallback(async (targetId = tripId) => {
    const res = await travel.readWithMeta<Resource>('trip', `/trips/${targetId}`);
    applyTrip(res.data, res.headers);
    return res.data;
  }, [travel, tripId, applyTrip]);

  const updateCachedDayItems = useCallback((targetDayId: string, nextItems: Resource[], version: number) => {
    const entry: DaySummaryCacheEntry = { status: 'loaded', items: nextItems, tripVersion: version };
    daySummariesRef.current = { ...daySummariesRef.current, [targetDayId]: entry };
    setDaySummaries(daySummariesRef.current);
  }, []);

  const fetchSingleDaySummary = useCallback(async (targetDay: Resource, force = false) => {
    const id = rowId(targetDay);
    if (!id || !tripId) return;
    const version = Number(tripRef.current?.version ?? 0);
    const existing = daySummariesRef.current[id];
    if (!force && existing && existing.status === 'loaded' && existing.tripVersion === version) return;
    if (summaryInflightRef.current.has(id)) return;
    summaryInflightRef.current.add(id);
    const gen = requestGen.current;
    daySummariesRef.current = {
      ...daySummariesRef.current,
      [id]: { status: 'loading', items: existing?.items ?? [], tripVersion: version },
    };
    setDaySummaries(daySummariesRef.current);
    try {
      const page = await travel.readAll('trip', `/trips/${tripId}/days/${id}/items`);
      if (gen !== requestGen.current) return;
      daySummariesRef.current = {
        ...daySummariesRef.current,
        [id]: { status: 'loaded', items: page.items, tripVersion: Number(tripRef.current?.version ?? version) },
      };
      setDaySummaries(daySummariesRef.current);
    } catch (err) {
      if (gen !== requestGen.current) return;
      daySummariesRef.current = {
        ...daySummariesRef.current,
        [id]: {
          status: 'error',
          items: existing?.items ?? [],
          tripVersion: version,
          error: formatTripError(err, locale),
        },
      };
      setDaySummaries(daySummariesRef.current);
    } finally {
      summaryInflightRef.current.delete(id);
    }
  }, [travel, tripId, locale]);

  const loadDaySummaries = useCallback(async (dayRows: Resource[]) => {
    const targets = dayRows.filter(d => rowId(d) !== dayRef.current);
    if (!targets.length) return;
    let cursor = 0;
    const concurrency = Math.min(3, targets.length);
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < targets.length) {
          const target = targets[cursor++];
          await fetchSingleDaySummary(target, false);
        }
      }),
    );
  }, [fetchSingleDaySummary]);

  const loadDayData = useCallback(async (selected: Resource, gen = requestGen.current) => {
    const selectedId = rowId(selected);
    const [rows, segs] = await Promise.all([
      travel.readAll('trip', `/trips/${tripId}/days/${selectedId}/items`),
      travel.readAll('trip', `/trips/${tripId}/days/${selectedId}/travel-legs`),
    ]);
    if (gen !== requestGen.current) return;
    setActiveDay(selected);
    dayRef.current = selectedId;
    setItems(rows.items);
    setLegs(segs.items);
    setSelectedItemId(prev => (rows.items.some(i => rowId(i) === prev) ? prev : rowId(rows.items[0] ?? {})));
    updateCachedDayItems(selectedId, rows.items, Number(tripRef.current?.version ?? 1));
    onDayUrlSync?.(selectedId);
  }, [travel, tripId, updateCachedDayItems, onDayUrlSync]);

  const reloadDaysOnly = useCallback(async () => {
    if (!tripId) return;
    const gen = requestGen.current;
    setDaysStatus('loading');
    try {
      const data = await travel.readAll('trip', `/trips/${tripId}/days`);
      if (gen !== requestGen.current) return;
      const sorted = [...data.items].sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
      setDays(sorted);
      setDaysStatus('ready');
      const keep = sorted.find(d => rowId(d) === dayRef.current) ?? sorted[0] ?? null;
      if (keep) {
        await loadDayData(keep, gen);
      } else {
        setActiveDay(null);
        dayRef.current = '';
        setItems([]);
        setLegs([]);
        setSelectedItemId('');
        onDayUrlSync?.(null);
      }
      void loadDaySummaries(sorted);
    } catch (err) {
      if (gen !== requestGen.current) return;
      setDaysStatus('error');
      setError(formatTripError(err, locale));
    }
  }, [travel, tripId, locale, loadDayData, loadDaySummaries, onDayUrlSync]);

  const loadWorkspace = useCallback(async () => {
    if (!tripId) return;
    const gen = ++requestGen.current;
    setLoading(true);
    setLoadErrorKind('none');
    setLoadErrorMsg('');
    setError('');
    setDaysStatus('loading');
    try {
      const [tripRes, daysPage] = await Promise.all([
        travel.readWithMeta<Resource>('trip', `/trips/${tripId}`),
        travel.readAll('trip', `/trips/${tripId}/days`).catch(() => null),
      ]);
      if (gen !== requestGen.current) return;
      applyTrip(tripRes.data, tripRes.headers);
      if (daysPage) {
        const sorted = [...daysPage.items].sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
        setDays(sorted);
        setDaysStatus('ready');
        const initial = (initialDayId && sorted.find(d => rowId(d) === initialDayId)) || sorted[0] || null;
        if (initial) {
          await loadDayData(initial, gen);
        } else {
          setActiveDay(null);
          dayRef.current = '';
          setItems([]);
          setLegs([]);
        }
        void loadDaySummaries(sorted);
      } else {
        setDaysStatus('error');
      }
      setSync('saved');
    } catch (err) {
      if (gen !== requestGen.current) return;
      if (err instanceof ApiError && err.status === 404) setLoadErrorKind('not-found');
      else if (err instanceof ApiError && err.status === 403) setLoadErrorKind('forbidden');
      else setLoadErrorKind('error');
      setLoadErrorMsg(formatTripError(err, locale));
    } finally {
      if (gen === requestGen.current) setLoading(false);
    }
  }, [travel, tripId, initialDayId, locale, applyTrip, loadDayData, loadDaySummaries]);

  useEffect(() => {
    daySummariesRef.current = {};
    setDaySummaries({});
    void loadWorkspace();
    return () => {
      requestGen.current++;
      batchRunIdRef.current++;
      if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
    };
  }, [tripId]);

  useEffect(() => {
    let active = true;
    void loadOpenDataPlaces()
      .then(rows => { if (active && rows.length) setOpenDataPlaces(rows); })
      .catch(() => {});
    void cachedTaxonomy(travel, 'categories')
      .then(rows => { if (active) setCategories(rows); })
      .catch(() => {});
    void cachedTaxonomy(travel, 'destinations')
      .then(rows => { if (active) setDestinations(rows); })
      .catch(() => {});
    return () => { active = false; };
  }, [travel]);

  // Poll PENDING travel legs every 2.5s while any leg is PENDING
  useEffect(() => {
    if (!tripId || !dayId || !legs.some(l => l.status === 'PENDING')) return;
    let active = true;
    const timer = window.setInterval(() => {
      void travel
        .readAll('trip', `/trips/${tripId}/days/${dayId}/travel-legs`)
        .then(data => { if (active) setLegs(data.items); })
        .catch(() => {
          if (active) {
            setNotice(
              locale === 'en'
                ? 'Itinerary saved. Routing estimate could not be refreshed.'
                : 'Lịch trình đã lưu. Chưa cập nhật được kết quả dẫn đường; kiểm tra kết nối.',
            );
          }
        });
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tripId, dayId, legs, travel, locale]);

  // beforeunload guard on dirty/saving/failed/conflict states
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (['editing', 'saving', 'failed', 'conflict'].includes(sync)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sync]);

  const mutate = useCallback(async (op: TripOperation) => {
    op.key ??= crypto.randomUUID();
    if (mutationLock.current) {
      queued.current.push(op);
      return;
    }
    mutationLock.current = true;
    setSync('saving');
    setError('');
    setNotice('');
    failedOp.current = null;
    const current = tripRef.current;
    const id = op.tripId ?? (current ? rowId(current) : '');
    try {
      const result = op.confirmed
        ? op.result!
        : await travel.mutate<Resource>(
            'trip',
            op.path,
            op.body,
            op.method ?? 'PATCH',
            current ? Number(current.version) : undefined,
            op.key,
          );
      op.confirmed = true;
      op.result = result;
      if (id && !(op.method === 'DELETE' && op.path === `/trips/${id}`) && op.path !== '/me/trips') {
        const latestTrip = await refreshTrip(id);
        const nextVersion = Number(latestTrip.version ?? 1);
        const isDayMutation =
          op.path === `/trips/${id}/days` || /^\/trips\/[^/]+\/days\/[^/]+$/.test(op.path);
        const targetDayId = op.dayId ?? dayRef.current;
        if (isDayMutation) {
          const data = await travel.readAll('trip', `/trips/${id}/days`);
          const sorted = [...data.items].sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
          setDays(sorted);
          setDaysStatus('ready');
          const sel = sorted.find(d => rowId(d) === dayRef.current) ?? sorted[0] ?? null;
          if (sel) {
            await loadDayData(sel, requestGen.current);
          } else {
            setActiveDay(null);
            dayRef.current = '';
            setItems([]);
            setLegs([]);
            onDayUrlSync?.(null);
          }
        } else if (targetDayId) {
          const [rows, segs] = await Promise.all([
            travel.readAll('trip', `/trips/${id}/days/${targetDayId}/items`),
            travel.readAll('trip', `/trips/${id}/days/${targetDayId}/travel-legs`),
          ]);
          if (dayRef.current === targetDayId) {
            setItems(rows.items);
            setLegs(segs.items);
          }
          updateCachedDayItems(targetDayId, rows.items, nextVersion);
        }
      }
      if (op.after) await op.after(result);
      if (op.editorId) {
        dirtyEditors.current.delete(op.editorId);
        setDirtyVersion(v => v + 1);
      }
      setSync(dirtyEditors.current.size ? 'editing' : 'saved');
    } catch (cause) {
      const handled = op.onError ? await op.onError(cause) : false;
      if (handled) {
        setSync('idle');
      } else {
        failedOp.current = op;
        const isConflict = cause instanceof ApiError && (cause.status === 409 || cause.status === 412);
        setSync(isConflict ? 'conflict' : 'failed');
        setError(formatTripError(cause, locale));
      }
    } finally {
      mutationLock.current = false;
      if (!failedOp.current && queued.current.length) {
        void mutate(queued.current.shift()!);
      }
    }
  }, [travel, refreshTrip, loadDayData, updateCachedDayItems, onDayUrlSync, locale]);

  const retryFailed = useCallback(() => {
    if (failedOp.current) {
      void mutate(failedOp.current);
    }
  }, [mutate]);

  const reloadConflict = useCallback(async () => {
    if (!tripId) return;
    setLoading(true);
    try {
      await refreshTrip(tripId);
      await reloadDaysOnly();
      // Keep user's pending failed operation body (e.g. note draft) with a fresh idempotency key
      if (failedOp.current) failedOp.current.key = crypto.randomUUID();
      setSync('failed');
      setError(
        locale === 'en'
          ? 'Latest server version loaded. Your local draft is preserved; select Retry save to apply it.'
          : 'Đã lấy phiên bản mới. Nội dung bạn nhập được giữ lại. Kiểm tra rồi chọn Thử lưu lại để áp dụng thay đổi của bạn.',
      );
    } catch (cause) {
      setError(formatTripError(cause, locale));
    } finally {
      setLoading(false);
    }
  }, [tripId, refreshTrip, reloadDaysOnly, locale]);

  const markEditorDirty = useCallback((editorId: string, isDirty: boolean) => {
    if (isDirty) {
      dirtyEditors.current.add(editorId);
      setSync(prev => (prev === 'saving' || prev === 'failed' || prev === 'conflict' ? prev : 'editing'));
    } else {
      dirtyEditors.current.delete(editorId);
      setSync(prev => (prev === 'editing' && dirtyEditors.current.size === 0 ? 'saved' : prev));
    }
    setDirtyVersion(v => v + 1);
  }, []);

  const chooseDay = useCallback(async (target: Resource) => {
    if (dirtyEditors.current.size > 0) {
      setNotice(
        locale === 'en'
          ? 'Fix or save pending stop edits before switching days.'
          : 'Hãy lưu hoặc sửa lỗi ở điểm dừng hiện tại trước khi chuyển ngày.',
      );
      return;
    }
    try {
      await loadDayData(target, requestGen.current);
    } catch (err) {
      setError(formatTripError(err, locale));
    }
  }, [loadDayData, locale]);

  const flashMoved = useCallback((movedId: string, label: string) => {
    setLastMovedItemId(movedId);
    setLiveAnnouncement(label);
    if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
    moveTimerRef.current = window.setTimeout(() => setLastMovedItemId(''), 600);
  }, []);

  const reorder = useCallback((from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= items.length || !dayBase) return;
    if (items.slice(Math.min(from, to), Math.max(from, to) + 1).some(it => Boolean(it.locked))) {
      setNotice(
        locale === 'en'
          ? 'Unlock locked stops in this range before reordering.'
          : 'Mở khóa địa điểm trước khi thay đổi vị trí của đoạn này.',
      );
      return;
    }
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    const movedId = rowId(moved);
    const movedName = String(moved.place_name ?? snapshot(moved).name ?? '');
    // Optimistically apply new order; retain it on failure/conflict per redesignfe.md §3.3.2 (b)
    setItems(next);
    flashMoved(
      movedId,
      locale === 'en'
        ? `${movedName}, position ${to + 1} of ${next.length}`
        : `${movedName}, vị trí ${to + 1} trên ${next.length}`,
    );
    void mutate({
      tripId,
      dayId,
      path: `${dayBase}/items/order`,
      method: 'PUT',
      body: { item_ids: next.map(rowId) },
    });
  }, [items, dayBase, tripId, dayId, locale, flashMoved, mutate]);

  const createSingleDate = useCallback((isoDate: string, selectAfter = true) => {
    if (!tripRef.current || daysStatus !== 'ready') return;
    if (days.some(d => String(d.date) === isoDate)) return;
    void mutate({
      tripId,
      path: `${base}/days`,
      method: 'POST',
      body: { date: isoDate },
      after: async created => {
        if (selectAfter || !dayRef.current) {
          await loadDayData(created, requestGen.current);
        }
      },
    });
  }, [days, daysStatus, tripId, base, mutate, loadDayData]);

  const createMissingDays = useCallback(async () => {
    const currentTrip = tripRef.current;
    if (!currentTrip || batchLockRef.current || mutationLock.current || daysStatus !== 'ready') return;
    const startIso = String(currentTrip.start_date ?? '');
    const endIso = String(currentTrip.end_date ?? '');
    const rangeKey = `${startIso}..${endIso}`;
    const expected = enumerateIsoDates(startIso, endIso);
    if (!expected.length) return;
    batchLockRef.current = true;
    const runId = ++batchRunIdRef.current;
    const isCurrent = () =>
      batchRunIdRef.current === runId &&
      rowId(tripRef.current ?? {}) === tripId;

    let done = 0;
    try {
      setBatchState({
        runId,
        tripId,
        rangeKey,
        done: 0,
        total: expected.length,
        status: 'reconciling',
        message: locale === 'en' ? 'Reconciling existing days…' : 'Đang đối chiếu danh sách ngày trên máy chủ…',
      });
      const [latestTripRes, latestDaysPage] = await Promise.all([
        travel.readWithMeta<Resource>('trip', `/trips/${tripId}`),
        travel.readAll('trip', `/trips/${tripId}/days`),
      ]);
      if (!isCurrent()) return;
      applyTrip(latestTripRes.data, latestTripRes.headers);
      let version = Number(latestTripRes.data.version ?? 1);
      const serverDays = [...latestDaysPage.items].sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
      setDays(serverDays);
      const existing = new Set(serverDays.map(d => String(d.date)));
      const toCreate = expected.filter(iso => !existing.has(iso));
      if (!toCreate.length) {
        setBatchState({
          runId,
          tripId,
          rangeKey,
          done: 0,
          total: 0,
          status: 'idle',
          message: locale === 'en' ? 'All trip days already exist.' : 'Tất cả các ngày trong khoảng chuyến đi đã được tạo.',
        });
        return;
      }
      setBatchState({
        runId,
        tripId,
        rangeKey,
        done: 0,
        total: toCreate.length,
        status: 'running',
        message: locale === 'en' ? `Created 0/${toCreate.length} days…` : `Đã tạo 0/${toCreate.length} ngày…`,
      });
      for (const iso of toCreate) {
        if (!isCurrent()) return;
        try {
          const created = await travel.mutate<Resource>('trip', `/trips/${tripId}/days`, { date: iso }, 'POST', version);
          done += 1;
          version += 1;
          serverDays.push(created);
          serverDays.sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
          setDays([...serverDays]);
          if (!dayRef.current) await loadDayData(created, requestGen.current);
          setBatchState({
            runId,
            tripId,
            rangeKey,
            done,
            total: toCreate.length,
            status: done === toCreate.length ? 'idle' : 'running',
            message:
              done === toCreate.length
                ? locale === 'en'
                  ? `All ${toCreate.length} days created.`
                  : `Đã khởi tạo đủ ${toCreate.length} ngày.`
                : locale === 'en'
                  ? `Created ${done}/${toCreate.length} days…`
                  : `Đã tạo ${done}/${toCreate.length} ngày…`,
          });
        } catch (cause) {
          if (!isCurrent()) return;
          if (isTimeoutOrUnknownOutcome(cause)) {
            setBatchState({
              runId,
              tripId,
              rangeKey,
              done,
              total: toCreate.length,
              status: 'error',
              message:
                locale === 'en'
                  ? `Timeout creating ${iso}. Reconciling before retrying.`
                  : `Hết thời gian chờ khi tạo ngày ${iso}. Bấm thử lại để đối soát an toàn.`,
            });
          } else {
            setBatchState({
              runId,
              tripId,
              rangeKey,
              done,
              total: toCreate.length,
              status: 'error',
              message: formatTripError(cause, locale),
            });
          }
          break;
        }
      }
      await refreshTrip(tripId).catch(() => {});
    } finally {
      batchLockRef.current = false;
    }
  }, [tripId, daysStatus, travel, locale, applyTrip, loadDayData, refreshTrip]);

  const expectedDates = useMemo(
    () => (trip ? enumerateIsoDates(String(trip.start_date ?? ''), String(trip.end_date ?? '')) : []),
    [trip?.start_date, trip?.end_date],
  );
  const missingDates = useMemo(() => {
    const existing = new Set(days.map(d => String(d.date)));
    return expectedDates.filter(d => !existing.has(d));
  }, [expectedDates, days]);

  const hydratedItems = useMemo(
    () =>
      items.map(item => {
        const snap = snapshot(item);
        const hSnap = hydratePlaceWithOpenData(snap, openDataPlaces);
        return { ...item, snapshot: hSnap };
      }),
    [items, openDataPlaces, categories, destinations],
  );

  const isBatchRunning = batchState?.status === 'running' || batchState?.status === 'reconciling';
  const disabled = loading || sync === 'saving' || isBatchRunning;

  return {
    trip,
    tripWarnings,
    loading,
    loadErrorKind,
    loadErrorMsg,
    days,
    daysStatus,
    activeDay,
    dayId,
    expectedDates,
    missingDates,
    items: hydratedItems,
    legs,
    selectedItemId,
    setSelectedItemId,
    daySummaries,
    batchState,
    categories,
    destinations,
    openDataPlaces,
    sync,
    error,
    setError,
    notice,
    setNotice,
    liveAnnouncement,
    lastMovedItemId,
    dirtyCount: dirtyVersion >= 0 ? dirtyEditors.current.size : 0,
    disabled,
    isBatchRunning,
    refreshTrip,
    reloadWorkspace: loadWorkspace,
    reloadDaysOnly,
    fetchSingleDaySummary,
    chooseDay,
    mutate,
    retryFailed,
    reloadConflict,
    markEditorDirty,
    reorder,
    createSingleDate,
    createMissingDays,
    updateItem: (itemId: string, body: Resource) =>
      mutate({ tripId, dayId, editorId: itemId, path: `${dayBase}/items/${itemId}`, body }),
    toggleLock: (item: Resource) => {
      const id = rowId(item);
      return mutate({ tripId, dayId, path: `${dayBase}/items/${id}`, body: { locked: !item.locked } });
    },
    refreshSnapshots: () =>
      mutate({
        tripId,
        dayId,
        path: `${base}/snapshots/refresh`,
        method: 'POST',
        body: {
          item_ids: items.filter(i => !i.locked).map(rowId).slice(0, 100),
        },
      }),
    removeItem: (itemId: string) =>
      mutate({ tripId, dayId, path: `${dayBase}/items/${itemId}`, method: 'DELETE' }),
    addPlaceToActiveDay: (place: Resource) => {
      const placeId = String(place.place_id ?? place.id ?? '');
      if (!placeId || !dayBase) return Promise.resolve();
      const label = String(place.name_vi ?? place.name ?? '').trim() || 'Ghé thăm điểm đến';
      return mutate({
        tripId,
        dayId,
        path: `${dayBase}/items`,
        method: 'POST',
        body: {
          place_id: placeId,
          note: label.slice(0, 1024),
          duration_minutes: 60,
          locked: false,
          recommendation_request_id: null,
        },
      });
    },
    updateLegMode: (legId: string, mode: string) =>
      mutate({
        tripId,
        dayId,
        path: `${dayBase}/travel-legs/${legId}`,
        method: 'PATCH',
        body: { mode },
      }),
    updateDayDate: (targetDayId: string, date: string) =>
      mutate({ tripId, dayId: targetDayId, path: `${base}/days/${targetDayId}`, method: 'PATCH', body: { date } }),
    deleteDay: (targetDayId: string) =>
      mutate({ tripId, dayId: targetDayId, path: `${base}/days/${targetDayId}`, method: 'DELETE' }),
    updateTripSettings: async (body: Resource, nextState?: string) => {
      await mutate({ tripId, path: base, method: 'PATCH', body });
      if (nextState) {
        await mutate({ tripId, path: `${base}/state`, method: 'PUT', body: { state: nextState } });
      }
    },
    deleteTrip: (onDeleted: () => void) =>
      mutate({ tripId, path: base, method: 'DELETE', after: onDeleted }),
  };
}
