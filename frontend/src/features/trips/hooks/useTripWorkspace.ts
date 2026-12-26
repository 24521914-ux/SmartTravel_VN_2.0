import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type Resource, type TravelClient } from '../../../shared/api';
import { hydratePlaceWithOpenData, loadOpenDataPlaces } from '../../places/osmCatalog';
import { cachedTaxonomy } from '../../places/catalogCache';
import { rowId, snapshot } from '../TripMap';
import {
  MAX_TRIP_DAYS,
  addDaysIso,
  compareIsoDates,
  countInclusiveDays,
  enumerateIsoDates,
  parseTripWarnings,
  type ActivityType,
  type DaySchedule,
  type DaySummaryCacheEntry,
  type TripWarningCode,
} from '../tripDateUtils';

export type SyncState = 'idle' | 'editing' | 'saving' | 'saved' | 'failed' | 'conflict';
export type DaysStatus = 'loading' | 'error' | 'ready';

export interface MutateOutcome {
  ok: boolean;
  result?: Resource;
  error?: unknown;
}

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
  resolve?: (outcome: MutateOutcome) => void;
}

export function apiErrorCode(error: unknown): string {
  if (!(error instanceof ApiError)) return '';
  return String(error.body?.code ?? error.body?.message ?? '');
}

export function formatTripError(error: unknown, locale: 'vi' | 'en'): string {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    if (code === 'DAYS_CONTAIN_ITEMS') {
      return locale === 'en'
        ? 'Some days outside the new range still contain stops. Choose how to handle them.'
        : 'Một số ngày nằm ngoài khoảng mới vẫn còn địa điểm. Hãy chọn cách xử lý trước khi lưu.';
    }
    if (code === 'TRIP_DURATION_EXCEEDED') {
      return locale === 'en'
        ? `Trips can span at most ${MAX_TRIP_DAYS} days.`
        : `Chuyến đi tối đa ${MAX_TRIP_DAYS} ngày.`;
    }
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
        ? 'Unlock locked stops first before editing, moving, reordering, or clearing.'
        : 'Vui lòng mở khóa các địa điểm đang khóa trước khi chỉnh sửa, chuyển ngày, đổi thứ tự hoặc xóa.';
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
  const [schedule, setSchedule] = useState<DaySchedule | null>(null);
  const [dayWarningCounts, setDayWarningCounts] = useState<Record<string, number>>({});
  const [selectedItemId, setSelectedItemId] = useState('');
  const [daySummaries, setDaySummaries] = useState<Record<string, DaySummaryCacheEntry>>({});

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
  const itemsRef = useRef<Resource[]>([]);
  const requestGen = useRef(0);
  const mutationLock = useRef(false);
  const queued = useRef<TripOperation[]>([]);
  const failedOp = useRef<TripOperation | null>(null);
  const dirtyEditors = useRef(new Set<string>());
  const daySummariesRef = useRef<Record<string, DaySummaryCacheEntry>>({});
  const summaryInflightRef = useRef(new Set<string>());
  const moveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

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

  const applySchedule = useCallback((targetDayId: string, nextSchedule: DaySchedule | null) => {
    if (dayRef.current === targetDayId) {
      setSchedule(nextSchedule);
    }
    if (nextSchedule && typeof nextSchedule.warning_count === 'number') {
      setDayWarningCounts(prev =>
        prev[targetDayId] === nextSchedule.warning_count
          ? prev
          : { ...prev, [targetDayId]: nextSchedule.warning_count },
      );
    }
  }, []);

  const loadDayData = useCallback(async (selected: Resource, gen = requestGen.current) => {
    const selectedId = rowId(selected);
    const [rows, segs, sched] = await Promise.all([
      travel.readAll('trip', `/trips/${tripId}/days/${selectedId}/items`),
      travel.readAll('trip', `/trips/${tripId}/days/${selectedId}/travel-legs`),
      travel.read<DaySchedule>('trip', `/trips/${tripId}/days/${selectedId}/schedule`).catch(() => null),
    ]);
    if (gen !== requestGen.current) return;
    setActiveDay(selected);
    dayRef.current = selectedId;
    itemsRef.current = rows.items;
    setItems(rows.items);
    setLegs(segs.items);
    applySchedule(selectedId, sched && Array.isArray(sched.items) ? sched : null);
    setSelectedItemId(prev => (rows.items.some(i => rowId(i) === prev) ? prev : rowId(rows.items[0] ?? {})));
    updateCachedDayItems(selectedId, rows.items, Number(tripRef.current?.version ?? 1));
    onDayUrlSync?.(selectedId);
  }, [travel, tripId, applySchedule, updateCachedDayItems, onDayUrlSync]);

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
        itemsRef.current = [];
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
        let dayRows = daysPage.items;
        const status = String(tripRes.data.state ?? 'DRAFT').toUpperCase();
        const isEditableState = status === 'DRAFT' || status === 'PLANNED';
        const expected = enumerateIsoDates(
          String(tripRes.data.start_date ?? ''),
          String(tripRes.data.end_date ?? ''),
        );
        const existingDates = new Set(dayRows.map(d => String(d.date)));
        const hasMissingDates = expected.some(iso => !existingDates.has(iso));
        if (isEditableState && hasMissingDates && expected.length > 0 && expected.length <= MAX_TRIP_DAYS) {
          try {
            const ensured = await travel.mutate<{ items?: Resource[] }>(
              'trip',
              `/trips/${tripId}/days/ensure`,
              undefined,
              'POST',
              Number(tripRes.data.version ?? 1),
            );
            if (gen !== requestGen.current) return;
            if (Array.isArray(ensured?.items)) {
              dayRows = ensured.items;
            }
            const refreshed = await travel.readWithMeta<Resource>('trip', `/trips/${tripId}`);
            if (gen !== requestGen.current) return;
            applyTrip(refreshed.data, refreshed.headers);
          } catch {
            // Keep loaded days if auto-ensure fails transiently.
          }
        }
        const sorted = [...dayRows].sort((a, b) => compareIsoDates(String(a.date), String(b.date)));
        setDays(sorted);
        setDaysStatus('ready');
        const initial = (initialDayId && sorted.find(d => rowId(d) === initialDayId)) || sorted[0] || null;
        if (initial) {
          await loadDayData(initial, gen);
        } else {
          setActiveDay(null);
          dayRef.current = '';
          itemsRef.current = [];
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
    setSchedule(null);
    setDayWarningCounts({});
    void loadWorkspace();
    return () => {
      requestGen.current++;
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

  // Poll PENDING travel legs every 2.5s while any leg is PENDING; refresh schedule when status settles
  const hasPendingLegs = legs.some(l => l.status === 'PENDING');
  useEffect(() => {
    if (!tripId || !dayId || !hasPendingLegs) return;
    let active = true;
    const timer = window.setInterval(() => {
      void travel
        .readAll('trip', `/trips/${tripId}/days/${dayId}/travel-legs`)
        .then(async data => {
          if (!active) return;
          setLegs(data.items);
          const stillPending = data.items.some(l => l.status === 'PENDING');
          if (!stillPending) {
            const sched = await travel
              .read<DaySchedule>('trip', `/trips/${tripId}/days/${dayId}/schedule`)
              .catch(() => null);
            if (active && sched && Array.isArray(sched.items)) {
              applySchedule(dayId, sched);
            }
          }
        })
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
  }, [tripId, dayId, hasPendingLegs, travel, locale, applySchedule]);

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

  const mutate = useCallback(async (op: TripOperation): Promise<MutateOutcome> => {
    op.key ??= crypto.randomUUID();
    if (mutationLock.current) {
      return new Promise<MutateOutcome>(resolve => {
        op.resolve = resolve;
        queued.current.push(op);
      });
    }
    mutationLock.current = true;
    setSync('saving');
    setError('');
    setNotice('');
    failedOp.current = null;
    const current = tripRef.current;
    const id = op.tripId ?? (current ? rowId(current) : '');
    let outcome: MutateOutcome = { ok: false };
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
          ((op.method ?? 'PATCH') === 'PATCH' && op.path === `/trips/${id}`) ||
          op.path === `/trips/${id}/days` ||
          op.path === `/trips/${id}/days/ensure` ||
          /^\/trips\/[^/]+\/days\/[^/]+$/.test(op.path) ||
          (op.method === 'DELETE' && /^\/trips\/[^/]+\/days\/[^/]+\/items$/.test(op.path)) ||
          /^\/trips\/[^/]+\/items\/[^/]+\/move$/.test(op.path);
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
            itemsRef.current = [];
            setItems([]);
            setLegs([]);
            onDayUrlSync?.(null);
          }
          void loadDaySummaries(sorted);
        } else if (targetDayId) {
          const [rows, segs, sched] = await Promise.all([
            travel.readAll('trip', `/trips/${id}/days/${targetDayId}/items`),
            travel.readAll('trip', `/trips/${id}/days/${targetDayId}/travel-legs`),
            travel.read<DaySchedule>('trip', `/trips/${id}/days/${targetDayId}/schedule`).catch(() => null),
          ]);
          if (dayRef.current === targetDayId) {
            itemsRef.current = rows.items;
            setItems(rows.items);
            setLegs(segs.items);
          }
          applySchedule(targetDayId, sched && Array.isArray(sched.items) ? sched : null);
          updateCachedDayItems(targetDayId, rows.items, nextVersion);
        }
      }
      if (op.after) await op.after(result);
      if (op.editorId) {
        dirtyEditors.current.delete(op.editorId);
        setDirtyVersion(v => v + 1);
      }
      setSync(dirtyEditors.current.size ? 'editing' : 'saved');
      outcome = { ok: true, result };
    } catch (cause) {
      op.revertOnError?.();
      const handled = op.onError ? await op.onError(cause) : false;
      if (handled) {
        setSync(dirtyEditors.current.size ? 'editing' : 'idle');
      } else {
        failedOp.current = op;
        const isConflict = cause instanceof ApiError && (cause.status === 409 || cause.status === 412);
        setSync(isConflict ? 'conflict' : 'failed');
        setError(formatTripError(cause, locale));
      }
      outcome = { ok: false, error: cause };
    } finally {
      mutationLock.current = false;
      op.resolve?.(outcome);
      if (!failedOp.current && queued.current.length) {
        void mutate(queued.current.shift()!);
      } else if (failedOp.current && queued.current.length) {
        // Resolve remaining queued callers cleanly so promises never hang.
        const pending = queued.current.splice(0);
        for (const item of pending) {
          item.resolve?.({ ok: false, error: outcome.error });
        }
      }
    }
    return outcome;
  }, [travel, refreshTrip, loadDayData, loadDaySummaries, updateCachedDayItems, onDayUrlSync, locale]);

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
    const previousItems = items;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    const movedId = rowId(moved);
    const movedName = String(moved.place_name ?? snapshot(moved).name ?? '');
    itemsRef.current = next;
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
      revertOnError: () => {
        itemsRef.current = previousItems;
        setItems(previousItems);
      },
    });
  }, [items, dayBase, tripId, dayId, locale, flashMoved, mutate]);

  const applyOrder = useCallback(async (orderedIds: string[]): Promise<MutateOutcome> => {
    if (!dayBase || orderedIds.length === 0) return { ok: false };
    const previousItems = itemsRef.current;
    const byId = new Map(previousItems.map(it => [rowId(it), it]));
    const nextItems = orderedIds.map(id => byId.get(id)).filter((it): it is Resource => Boolean(it));
    if (nextItems.length !== previousItems.length) return { ok: false };
    itemsRef.current = nextItems;
    setItems(nextItems);
    return mutate({
      tripId,
      dayId,
      path: `${dayBase}/items/order`,
      method: 'PUT',
      body: { item_ids: orderedIds },
      revertOnError: () => {
        itemsRef.current = previousItems;
        setItems(previousItems);
      },
    });
  }, [dayBase, tripId, dayId, mutate]);

  const moveItemToDay = useCallback(async (
    itemId: string,
    targetDayId: string,
    position?: number,
    explicitSourceDayId?: string,
  ): Promise<MutateOutcome & { sourceDayId?: string; sourceIndex?: number }> => {
    const sourceDayId = explicitSourceDayId ?? dayRef.current;
    if (!tripId || !sourceDayId || !targetDayId) {
      return { ok: false };
    }
    const sourceList = sourceDayId === dayRef.current
      ? itemsRef.current
      : (daySummariesRef.current[sourceDayId]?.items ?? []);
    const sourceIndex = sourceList.findIndex(it => rowId(it) === itemId);
    const itemObj = sourceIndex >= 0 ? sourceList[sourceIndex] : undefined;
    if (!itemObj) {
      return { ok: false, sourceDayId, sourceIndex };
    }
    if (Boolean(itemObj.locked)) {
      const msg = formatTripError(
        new ApiError(422, { code: 'ITEM_LOCKED', message: 'ITEM_LOCKED', traceId: '', fieldErrors: [] }),
        locale,
      );
      setNotice(msg);
      return {
        ok: false,
        sourceDayId,
        sourceIndex,
        error: new ApiError(422, { code: 'ITEM_LOCKED', message: 'ITEM_LOCKED', traceId: '', fieldErrors: [] }),
      };
    }

    const prevItems = [...itemsRef.current];
    const prevSummaries = { ...daySummariesRef.current };
    const prevActiveDay = dayRef.current;
    const version = Number(tripRef.current?.version ?? 1);

    // Optimistic update without duplicates in source or target lists.
    const nextSource = sourceList.filter(it => rowId(it) !== itemId);
    const targetRaw = targetDayId === dayRef.current
      ? itemsRef.current
      : (daySummariesRef.current[targetDayId]?.items ?? []);
    const targetBase = targetRaw.filter(it => rowId(it) !== itemId);
    const insertIdx = position === undefined
      ? targetBase.length
      : Math.max(0, Math.min(position, targetBase.length));
    const nextTarget = [...targetBase];
    nextTarget.splice(insertIdx, 0, itemObj);

    const updatedSummaries: Record<string, DaySummaryCacheEntry> = { ...daySummariesRef.current };
    updatedSummaries[sourceDayId] = { status: 'loaded', items: nextSource, tripVersion: version };
    updatedSummaries[targetDayId] = { status: 'loaded', items: nextTarget, tripVersion: version };
    daySummariesRef.current = updatedSummaries;
    setDaySummaries(updatedSummaries);

    if (dayRef.current === sourceDayId && sourceDayId !== targetDayId) {
      itemsRef.current = nextSource;
      setItems(nextSource);
    } else if (dayRef.current === targetDayId) {
      itemsRef.current = nextTarget;
      setItems(nextTarget);
    }

    const body: Resource = {
      target_day_id: targetDayId,
      ...(position !== undefined ? { position } : {}),
    };

    const outcome = await mutate({
      tripId,
      dayId: targetDayId,
      path: `${base}/items/${itemId}/move`,
      method: 'POST',
      body,
      revertOnError: () => {
        daySummariesRef.current = prevSummaries;
        setDaySummaries(prevSummaries);
        if (dayRef.current === prevActiveDay) {
          itemsRef.current = prevItems;
          setItems(prevItems);
        }
      },
      onError: cause => {
        if (apiErrorCode(cause) === 'ITEM_LOCKED') {
          setNotice(formatTripError(cause, locale));
          return true;
        }
        return false;
      },
    });
    return { ...outcome, sourceDayId, sourceIndex };
  }, [tripId, base, locale, mutate]);

  const clearDayItems = useCallback(async (targetDayId: string): Promise<MutateOutcome> => {
    if (!tripId || !targetDayId) return { ok: false };
    return mutate({
      tripId,
      dayId: targetDayId,
      path: `${base}/days/${targetDayId}/items`,
      method: 'DELETE',
      onError: cause => {
        if (apiErrorCode(cause) === 'ITEM_LOCKED') {
          const msg = locale === 'en'
            ? 'This day contains locked stops. Unlock them before clearing all stops.'
            : 'Ngày này có địa điểm đang khóa. Vui lòng mở khóa trước khi xóa hết địa điểm.';
          setError(msg);
          return true;
        }
        return false;
      },
    });
  }, [tripId, base, locale, mutate]);

  const extendTripOneDay = useCallback(async (): Promise<MutateOutcome> => {
    const currentTrip = tripRef.current;
    if (!currentTrip || daysStatus !== 'ready') return { ok: false };
    const startIso = String(currentTrip.start_date ?? '');
    const endIso = String(currentTrip.end_date ?? '');
    const nextEnd = addDaysIso(endIso, 1);
    const total = countInclusiveDays(startIso, nextEnd);
    if (total === null || total > MAX_TRIP_DAYS) {
      const err = new ApiError(422, { code: 'TRIP_DURATION_EXCEEDED', message: 'TRIP_DURATION_EXCEEDED', traceId: '', fieldErrors: [] });
      setError(formatTripError(err, locale));
      return { ok: false, error: err };
    }
    return mutate({
      tripId,
      path: base,
      method: 'PATCH',
      body: { end_date: nextEnd },
    });
  }, [tripId, base, daysStatus, locale, mutate]);

  const expectedDates = useMemo(
    () => (trip ? enumerateIsoDates(String(trip.start_date ?? ''), String(trip.end_date ?? '')) : []),
    [trip?.start_date, trip?.end_date],
  );

  const hydratedItems = useMemo(
    () =>
      items.map(item => {
        const snap = snapshot(item);
        const hSnap = hydratePlaceWithOpenData(snap, openDataPlaces);
        return { ...item, snapshot: hSnap };
      }),
    [items, openDataPlaces, categories, destinations],
  );

  const disabled = loading || sync === 'saving';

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
    items: hydratedItems,
    legs,
    schedule,
    dayWarningCounts,
    selectedItemId,
    setSelectedItemId,
    daySummaries,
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
    refreshTrip,
    reloadWorkspace: loadWorkspace,
    reloadDaysOnly,
    fetchSingleDaySummary,
    chooseDay,
    flashMoved,
    mutate,
    retryFailed,
    reloadConflict,
    markEditorDirty,
    reorder,
    applyOrder,
    moveItemToDay,
    clearDayItems,
    extendTripOneDay,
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
    updateDayStartTime: (targetDayId: string, startTime: string) =>
      mutate({
        tripId,
        dayId: targetDayId,
        path: `${base}/days/${targetDayId}`,
        method: 'PATCH',
        body: { start_time: startTime },
      }),
    addPlaceToActiveDay: (place: Resource, activityType?: ActivityType) => {
      const placeId = String(place.place_id ?? place.id ?? '');
      if (!placeId || !dayBase) return Promise.resolve({ ok: false } as MutateOutcome);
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
          activity_type: activityType ?? 'VISIT',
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
    updateTripSettings: async (body: Resource, nextState?: string): Promise<MutateOutcome> => {
      const patchOutcome = await mutate({
        tripId,
        path: base,
        method: 'PATCH',
        body,
        onError: cause => apiErrorCode(cause) === 'DAYS_CONTAIN_ITEMS',
      });
      if (!patchOutcome.ok) return patchOutcome;
      if (nextState) {
        return mutate({ tripId, path: `${base}/state`, method: 'PUT', body: { state: nextState } });
      }
      return patchOutcome;
    },
    deleteTrip: (onDeleted: () => void) =>
      mutate({ tripId, path: base, method: 'DELETE', after: onDeleted }),
  };
}
