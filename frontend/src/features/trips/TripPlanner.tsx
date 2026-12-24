import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Icon, RoundedSelect, SmoothCollapse } from "../../shared/ui";
import {
  ApiError,
  type TravelClient,
  type Resource,
  type Page,
} from "../../shared/api";
import { placeImageCandidates } from "../places/media";
import {
  hydratePlaceWithOpenData,
  hydratePlacesWithOpenData,
  loadOpenDataPlaces,
} from "../places/osmCatalog";
import { cachedFirstPlacesPage, cachedTaxonomy } from "../places/catalogCache";
import { consumeMyTripsPrefetch } from "./tripPrefetch";
import { TripDestinations } from "./TripDestinations";
import { TripMap, rowId, snapshot, placeName } from "./TripMap";
import {
  TripCreateForm,
  type TemplateDraft,
  type TripCreatePayload,
} from "./TripCreateForm";
import {
  TripOverviewPanel,
  type BatchCreateState,
  type DaySummaryCacheEntry,
} from "./TripOverviewPanel";
import {
  addDaysIso,
  compareIsoDates,
  countInclusiveDays,
  enumerateIsoDates,
  formatDateDayMonth,
  formatDateRangeCompact,
  formatDateShortVN,
  formatDayEyebrowDate,
  formatShortDayPillDate,
  todayInVietnam,
} from "./tripDateUtils";
import {
  PENDING_TRIP_TEMPLATE_KEY,
  TRIP_SUGGESTION_TEMPLATES,
  TripSuggestionsSection,
  type TripSuggestionTemplate,
} from "./TripSuggestionsSection";
import "./trip-planner.css";

function PlacePhoto({
  place,
  className,
  showEmptyFallback,
}: {
  place: Resource;
  className?: string;
  showEmptyFallback?: boolean;
}) {
  const candidates = placeImageCandidates(place);
  const key = candidates.join("|");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [key]);

  const src = candidates[index] ?? "";
  if (!src) {
    if (!showEmptyFallback) return null;
    return (
      <div className="tp-stop-thumb tp-stop-thumb-empty" aria-hidden="true">
        <Icon name="pin" size={16} />
      </div>
    );
  }

  return (
    <img
      className={className}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setIndex((curr) => curr + 1)}
    />
  );
}

export interface TripPlannerProps {
  travel: TravelClient;
  busy?: boolean;
  suggestedPlace?: Resource | null;
  suggestionsFocusToken?: number;
}

type Sync = "idle" | "editing" | "saving" | "saved" | "failed" | "conflict";
type DaysStatus = "loading" | "error" | "ready";
type MapPreference = "auto" | "open" | "collapsed";

type Operation = {
  key?: string;
  editorId?: string;
  confirmed?: boolean;
  result?: Resource;
  path: string;
  body?: unknown;
  method?: "POST" | "PATCH" | "PUT" | "DELETE";
  tripId?: string;
  dayId?: string;
  preserveScroll?: boolean;
  after?: (result: Resource) => Promise<void>;
  onError?: (cause: unknown) => Promise<boolean> | boolean;
};

function formatDurationKnown(raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "Chưa xác định";
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 0) return "Chưa xác định";
  if (minutes === 0) return "0 phút";
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}g ${rem}p` : `${hours} giờ`;
}

function summarizeDayDuration(items: Resource[]): string {
  if (!items.length) return "0 phút";
  let known = 0;
  let unknown = 0;
  for (const item of items) {
    const raw = item.duration_minutes;
    const num = Number(raw);
    if (
      raw === null ||
      raw === undefined ||
      raw === "" ||
      !Number.isFinite(num) ||
      num < 0
    ) {
      unknown += 1;
    } else {
      known += num;
    }
  }
  if (unknown > 0 && known === 0) return "Chưa xác định";
  if (unknown > 0) return `${formatDurationKnown(known)} (+${unknown} chưa rõ)`;
  return formatDurationKnown(known);
}

function hasValidCoordinates(item: Resource): boolean {
  const data = snapshot(item);
  const lat = Number(data.latitude);
  const lon = Number(data.longitude);
  return (
    data.latitude != null &&
    data.longitude != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

const states: Record<string, string> = {
  DRAFT: "Nháp",
  PLANNED: "Đã lên kế hoạch",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

const modes: Record<string, string> = {
  DRIVE: "Ô tô",
  WALK: "Đi bộ",
  BICYCLE: "Xe đạp",
  SELF_MANAGED: "Tự di chuyển",
};

function apiErrorCode(error: unknown): string {
  if (!(error instanceof ApiError)) return "";
  return String(error.body?.message ?? error.body?.code ?? "");
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    if (code === "DAYS_OUTSIDE_DATE_RANGE") {
      return "Không thể thu ngắn khoảng ngày vì vẫn còn ngày tham quan nằm ngoài khoảng mới. Hãy dời hoặc xóa các ngày đó trước.";
    }
    if (code === "SEGMENTS_OUTSIDE_DATE_RANGE") {
      return "Không thể thu ngắn khoảng ngày vì vẫn còn chặng điểm đến nằm ngoài khoảng mới. Hãy điều chỉnh điểm đến trước.";
    }
    if (code === "ITEM_LOCKED") {
      return "Mở khóa địa điểm trước khi chỉnh sửa hoặc đổi thứ tự.";
    }
    if (error.status === 409 || error.status === 412) {
      return "Nội dung đã thay đổi ở nơi khác. Tải phiên bản mới để đối chiếu trước khi lưu.";
    }
    if (error.status === 401) {
      return "Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.";
    }
    if (error.status === 503 || error.status === 502 || error.status === 504) {
      return "Dịch vụ tạm thời chưa phản hồi. Nội dung bạn nhập vẫn được giữ; hãy thử lại.";
    }
    if (error.status === 404) {
      return "Không tìm thấy dữ liệu này. Tải lại lịch trình để cập nhật.";
    }
    if (error.status === 422) {
      return "Thay đổi chưa phù hợp với lịch trình. Kiểm tra khoảng ngày và các địa điểm đang khóa.";
    }
    if (error.status === 400) {
      return "Kiểm tra lại thông tin đã nhập rồi thử lưu lại.";
    }
  }
  return "Chưa kết nối được với hệ thống. Kiểm tra mạng rồi thử lại; nội dung đang nhập vẫn được giữ.";
}

function isTimeoutOrUnknownOutcome(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status === 502 || error.status === 504;
}

function ItemEditor({
  item,
  onSave,
  onDirty,
  disabled,
}: {
  item: Resource;
  onSave: (body: Resource) => void;
  onDirty: () => void;
  disabled: boolean;
}) {
  const initialDuration =
    item.duration_minutes === null || item.duration_minutes === undefined
      ? ""
      : String(item.duration_minutes);
  const [note, setNote] = useState(String(item.note ?? "")),
    [duration, setDuration] = useState(initialDuration);
  const touched = useRef<Set<string>>(new Set());
  const dirty = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    latest = useRef({ note, duration }),
    callback = useRef(onSave);
  latest.current = { note, duration };
  callback.current = onSave;
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (!dirty.current) {
      setNote(String(item.note ?? ""));
      setDuration(
        item.duration_minutes === null || item.duration_minutes === undefined
          ? ""
          : String(item.duration_minutes),
      );
    }
  }, [item]);
  function save() {
    if (timer.current) clearTimeout(timer.current);
    if (!dirty.current) return;
    const touchedDuration = touched.current.has("duration");
    const touchedNote = touched.current.has("note");
    const value = Number(latest.current.duration);
    if (
      touchedDuration &&
      (latest.current.duration === "" ||
        !Number.isInteger(value) ||
        value < 0)
    ) {
      return;
    }
    if (touchedNote && !latest.current.note.trim()) {
      return;
    }
    const body: Resource = {};
    if (touchedNote) body.note = latest.current.note;
    if (touchedDuration) body.duration_minutes = value;
    dirty.current = false;
    touched.current.clear();
    callback.current(body);
  }
  function edited(field: string) {
    touched.current.add(field);
    dirty.current = true;
    onDirty();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 900);
  }
  return (
    <div className="tp-item-fields">
      <label>
        Thời gian ghé thăm
        <span className="tp-duration">
          <input
            aria-label={`Thời lượng ${placeName(item)}`}
            type="number"
            min="0"
            step="1"
            value={duration}
            disabled={disabled || Boolean(item.locked)}
            placeholder="Chưa xác định"
            onChange={(e) => {
              setDuration(e.target.value);
              latest.current.duration = e.target.value;
              edited("duration");
            }}
            onBlur={save}
          />{" "}
          phút
        </span>
      </label>
      <label>
        Ghi chú
        <textarea
          aria-label={`Ghi chú ${placeName(item)}`}
          maxLength={1024}
          rows={2}
          value={note}
          disabled={disabled || Boolean(item.locked)}
          placeholder="Bạn muốn làm gì ở đây?"
          onChange={(e) => {
            setNote(e.target.value);
            latest.current.note = e.target.value;
            edited("note");
          }}
          onBlur={save}
        />
      </label>
      {duration === "" ||
      (Number.isInteger(Number(duration)) && Number(duration) >= 0) ? null : (
        <small role="alert">Nhập số phút nguyên từ 0 trở lên.</small>
      )}
      {!note.trim() && (
        <small role="alert">Thêm ghi chú ngắn trước khi lưu.</small>
      )}
    </div>
  );
}

export function TripPlanner({
  travel,
  busy = false,
  suggestedPlace,
  suggestionsFocusToken = 0,
}: TripPlannerProps) {
  const [trips, setTrips] = useState<Resource[]>([]),
    [trip, setTrip] = useState<Resource | null>(null),
    [days, setDays] = useState<Resource[]>([]),
    [daysStatus, setDaysStatus] = useState<DaysStatus>("loading"),
    [daysError, setDaysError] = useState(""),
    [day, setDay] = useState<Resource | null>(null);
  const [items, setItems] = useState<Resource[]>([]),
    [legs, setLegs] = useState<Resource[]>([]),
    [places, setPlaces] = useState<Resource[]>([]),
    [openDataPlaces, setOpenDataPlaces] = useState<Resource[]>([]),
    [categories, setCategories] = useState<Resource[]>([]),
    [destinations, setDestinations] = useState<Resource[]>([]);
  const [tripDestinations, setTripDestinations] = useState<Resource[]>([]);
  const [daySummaries, setDaySummaries] = useState<
    Record<string, DaySummaryCacheEntry>
  >({});
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [batchState, setBatchState] = useState<BatchCreateState | null>(null);
  const [mapPreference, setMapPreference] = useState<MapPreference>("auto");
  const [mapExpanded, setMapExpanded] = useState(false);
  const [workspaceWidth, setWorkspaceWidth] = useState<number>(() =>
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [destination, setDestination] = useState(""),
    [cursor, setCursor] = useState<string | null>(null),
    [finding, setFinding] = useState(false),
    [placeError, setPlaceError] = useState("");
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [sync, setSync] = useState<Sync>("idle"),
    [newTrip, setNewTrip] = useState(false),
    [settings, setSettings] = useState(false),
    [settingsError, setSettingsError] = useState(""),
    [addingDay, setAddingDay] = useState(false);
  const [tripView, setTripView] = useState<"mine" | "suggestions">(() =>
    window.location.hash === "#goi-y-lich-trinh" ? "suggestions" : "mine",
  );
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null);
  const [createFormFocusToken, setCreateFormFocusToken] = useState(0);
  const [selectedItem, setSelectedItem] = useState(""),
    [leftMode, setLeftMode] = useState<"timeline" | "explore">("timeline"),
    [mobileView, setMobileView] = useState<"timeline" | "explore" | "map">("timeline"),
    [dragged, setDragged] = useState(-1),
    [notice, setNotice] = useState(""),
    [exploreNotice, setExploreNotice] = useState(""),
    [editorGeneration, setEditorGeneration] = useState(0);

  const tripRef = useRef<Resource | null>(null),
    dayRef = useRef(""),
    request = useRef(0),
    searchRequest = useRef(0),
    failed = useRef<Operation | null>(null),
    mutationLock = useRef(false),
    queued = useRef<Operation[]>([]),
    batchRunIdRef = useRef(0),
    batchLockRef = useRef(false);
  const dirtyEditors = useRef(new Set<string>());
  const loadedDestKey = useRef("");
  const isFirstPlaceFetch = useRef(true);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const timelineHeadingRef = useRef<HTMLDivElement>(null);
  const summaryInflightRef = useRef(new Set<string>());
  const daySummariesRef = useRef<Record<string, DaySummaryCacheEntry>>({});
  daySummariesRef.current = daySummaries;

  const isBatchRunning =
    batchState?.status === "running" || batchState?.status === "reconciling";
  const disabled =
    busy ||
    loading ||
    isBatchRunning ||
    ["editing", "saving", "failed", "conflict"].includes(sync);

  const tripId = trip ? rowId(trip) : "";
  const dayId = day ? rowId(day) : "";
  const base = `/trips/${tripId}`;
  const dayBase = `${base}/days/${dayId}`;
  const isWideWorkspace = workspaceWidth >= 1040;

  const expectedDates = useMemo(() => {
    if (!trip) return [];
    return enumerateIsoDates(String(trip.start_date), String(trip.end_date));
  }, [trip?.start_date, trip?.end_date]);

  const missingDates = useMemo(() => {
    const existing = new Set(days.map((row) => String(row.date)));
    return expectedDates.filter((iso) => !existing.has(iso));
  }, [expectedDates, days]);

  const hasValidSelectedDay = useMemo(
    () =>
      daysStatus === "ready" &&
      Boolean(dayId) &&
      days.some((row) => rowId(row) === dayId),
    [daysStatus, dayId, days],
  );

  const activeDayIndex = useMemo(
    () => days.findIndex((value) => rowId(value) === dayId),
    [days, dayId],
  );

  const hydratedItems = useMemo(() => {
    if (!openDataPlaces.length) return items;
    return items.map((item) => {
      const snap = snapshot(item);
      const hydratedSnap = hydratePlaceWithOpenData(
        {
          ...snap,
          name: snap.name ?? item.place_name,
          place_id: snap.place_id ?? item.place_id,
        },
        openDataPlaces,
      );
      return hydratedSnap === snap ? item : { ...item, snapshot: hydratedSnap };
    });
  }, [items, openDataPlaces]);

  const hydratedPlaces = useMemo(
    () => hydratePlacesWithOpenData(places, openDataPlaces),
    [places, openDataPlaces],
  );

  const hasDayCoords = useMemo(
    () => hydratedItems.some(hasValidCoordinates),
    [hydratedItems],
  );

  const isDesktopMapOpen =
    isWideWorkspace &&
    (mapPreference === "open" || (mapPreference === "auto" && hasDayCoords));

  const tripDurationCount = trip
    ? countInclusiveDays(String(trip.start_date), String(trip.end_date))
    : null;

  const totalDayDurationLabel = summarizeDayDuration(items);

  // Measure real workspace width (not window.innerWidth) for 2-column breakpoint
  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const updateWidth = (width: number) => {
      if (width > 0) setWorkspaceWidth(Math.round(width));
    };
    updateWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width ?? 0;
      updateWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [tripId, tripView, newTrip]);

  function cancelActiveBatch() {
    batchRunIdRef.current += 1;
    batchLockRef.current = false;
    setBatchState((curr) =>
      curr && (curr.status === "running" || curr.status === "reconciling")
        ? null
        : curr,
    );
  }

  function normalizeSearchText(raw: unknown): string {
    return String(raw ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .trim();
  }

  function matchDestinationId(
    template: TripSuggestionTemplate,
    list: Resource[],
  ) {
    for (const rawKeyword of template.matchKeywords) {
      const keyword = normalizeSearchText(rawKeyword);
      if (!keyword) continue;
      const matched = list.find((row) => {
        const haystack = [
          row.name,
          row.name_vi,
          row.name_en,
          row.slug,
        ]
          .map(normalizeSearchText)
          .filter(Boolean)
          .join(" ");
        return haystack.includes(keyword);
      });
      if (matched) {
        return String(matched.destination_id ?? matched.id ?? "");
      }
    }
    return "";
  }

  function applyTemplateToCreateForm(template: TripSuggestionTemplate) {
    const startDate = todayInVietnam();
    const endDate = addDaysIso(startDate, Math.max(0, template.daysCount - 1));
    const matchedDestId = matchDestinationId(template, destinations);
    if (window.location.hash === "#goi-y-lich-trinh") {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
    setTemplateDraft({
      key: `${template.id}-${Date.now()}`,
      templateId: template.id,
      templateTitle: template.titleVi,
      region: template.regionVi,
      name: template.titleVi,
      startDate,
      endDate,
      destinationId: matchedDestId,
    });
    setTripView("mine");
    setNewTrip(true);
    setSettings(false);
    setError("");
    setCreateFormFocusToken((n) => n + 1);
  }

  useEffect(() => {
    if (
      window.location.hash === "#goi-y-lich-trinh" ||
      suggestionsFocusToken > 0
    ) {
      if (window.location.hash === "#goi-y-lich-trinh") {
        setTripView("suggestions");
        setNewTrip(false);
        const timer = window.setTimeout(() => {
          document
            .getElementById("goi-y-lich-trinh")
            ?.focus({ preventScroll: true });
        }, 60);
        return () => window.clearTimeout(timer);
      }
    }
  }, [suggestionsFocusToken]);

  useEffect(() => {
    function onHashChange() {
      if (window.location.hash === "#goi-y-lich-trinh") {
        setTripView("suggestions");
        setNewTrip(false);
      }
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    try {
      const pendingId = sessionStorage.getItem(PENDING_TRIP_TEMPLATE_KEY);
      if (!pendingId) return;
      const found = TRIP_SUGGESTION_TEMPLATES.find(
        (item) => item.id === pendingId,
      );
      sessionStorage.removeItem(PENDING_TRIP_TEMPLATE_KEY);
      if (found) applyTemplateToCreateForm(found);
    } catch {
      /* Storage unavailable. */
    }
  }, []);

  useEffect(() => {
    if (!templateDraft || templateDraft.destinationId || !destinations.length)
      return;
    const found = TRIP_SUGGESTION_TEMPLATES.find(
      (item) => item.id === templateDraft.templateId,
    );
    if (!found) return;
    const matchedDestId = matchDestinationId(found, destinations);
    if (matchedDestId) {
      setTemplateDraft((curr) =>
        curr && curr.templateId === found.id && !curr.destinationId
          ? {
              ...curr,
              destinationId: matchedDestId,
            }
          : curr,
      );
    }
  }, [destinations, templateDraft]);

  function remember(id: string, selectedDay = "") {
    try {
      sessionStorage.setItem(
        "smarttravel-planner-selection",
        JSON.stringify({ tripId: id, dayId: selectedDay }),
      );
    } catch {
      /* Storage unavailable. */
    }
  }

  function applyTrip(value: Resource) {
    tripRef.current = value;
    setTrip(value);
    setTrips((old) =>
      old.map((row) => (rowId(row) === rowId(value) ? value : row)),
    );
  }

  async function refreshTrip(id: string) {
    const value = await travel.read<Resource>("trip", `/trips/${id}`);
    if (rowId(tripRef.current ?? {}) === id) applyTrip(value);
    return value;
  }

  function resetDaySummaryCache() {
    summaryInflightRef.current.clear();
    daySummariesRef.current = {};
    setDaySummaries({});
  }

  function updateCachedDayItems(targetDayId: string, nextItems: Resource[], version: number) {
    setDaySummaries((prev) => ({
      ...prev,
      [targetDayId]: {
        status: "loaded",
        items: nextItems,
        tripVersion: version,
      },
    }));
  }

  async function fetchSingleDaySummary(
    targetTripId: string,
    targetDay: Resource,
    expectedGeneration: number,
  ) {
    const targetDayId = rowId(targetDay);
    if (!targetTripId || !targetDayId) return;
    if (summaryInflightRef.current.has(targetDayId)) return;

    summaryInflightRef.current.add(targetDayId);
    setDaySummaries((prev) => ({
      ...prev,
      [targetDayId]: {
        status: "loading",
        items: prev[targetDayId]?.items ?? [],
        tripVersion: Number(tripRef.current?.version ?? 1),
      },
    }));

    try {
      const page = await travel.readAll(
        "trip",
        `/trips/${targetTripId}/days/${targetDayId}/items`,
      );
      if (
        expectedGeneration !== request.current ||
        rowId(tripRef.current ?? {}) !== targetTripId
      ) {
        return;
      }
      setDaySummaries((prev) => ({
        ...prev,
        [targetDayId]: {
          status: "loaded",
          items: page.items,
          tripVersion: Number(tripRef.current?.version ?? 1),
        },
      }));
    } catch (cause) {
      if (
        expectedGeneration !== request.current ||
        rowId(tripRef.current ?? {}) !== targetTripId
      ) {
        return;
      }
      setDaySummaries((prev) => ({
        ...prev,
        [targetDayId]: {
          status: "error",
          items: [],
          tripVersion: Number(tripRef.current?.version ?? 1),
          error: errorMessage(cause),
        },
      }));
    } finally {
      summaryInflightRef.current.delete(targetDayId);
    }
  }

  // Lazy load summaries for saved days when overview is expanded (concurrency <= 3)
  useEffect(() => {
    if (!overviewExpanded || !tripId || daysStatus !== "ready" || !days.length) {
      return;
    }
    const gen = request.current;
    const targets = days.filter((row) => {
      const id = rowId(row);
      if (!id || id === dayId) return false;
      const entry = daySummariesRef.current[id];
      return !entry || entry.status === "idle";
    });
    if (!targets.length) return;

    let cancelled = false;
    let cursorIdx = 0;
    const concurrency = Math.min(3, targets.length);
    const workers = Array.from({ length: concurrency }, async () => {
      while (!cancelled && cursorIdx < targets.length) {
        const next = targets[cursorIdx++];
        if (!next) break;
        await fetchSingleDaySummary(tripId, next, gen);
      }
    });
    void Promise.all(workers);
    return () => {
      cancelled = true;
    };
  }, [overviewExpanded, tripId, daysStatus, days, dayId]);

  async function loadDay(
    id: string,
    selected: Resource,
    generation = request.current,
    preloaded?: { items: Resource[]; legs: Resource[] } | null,
  ) {
    const selectedId = rowId(selected);
    dayRef.current = selectedId;
    setDay(selected);
    setItems([]);
    setLegs([]);
    setSelectedItem("");
    remember(id, selectedId);
    if (preloaded) {
      if (generation !== request.current || dayRef.current !== selectedId) return;
      setItems(preloaded.items);
      setLegs(preloaded.legs);
      setSelectedItem(preloaded.items.length ? rowId(preloaded.items[0]) : "");
      updateCachedDayItems(
        selectedId,
        preloaded.items,
        Number(tripRef.current?.version ?? 1),
      );
      return;
    }
    const [rows, segments] = await Promise.all([
      travel.readAll("trip", `/trips/${id}/days/${selectedId}/items`),
      travel.readAll("trip", `/trips/${id}/days/${selectedId}/travel-legs`),
    ]);
    if (generation !== request.current || dayRef.current !== selectedId) return;
    setItems(rows.items);
    setLegs(segments.items);
    setSelectedItem(rows.items.length ? rowId(rows.items[0]) : "");
    updateCachedDayItems(
      selectedId,
      rows.items,
      Number(tripRef.current?.version ?? 1),
    );
  }

  async function reloadDaysOnly(id = tripId) {
    if (!id) return;
    const generation = request.current;
    setDaysStatus("loading");
    setDaysError("");
    try {
      const rows = await travel.readAll("trip", `/trips/${id}/days`);
      if (generation !== request.current) return;
      const sorted = [...rows.items].sort((a, b) =>
        compareIsoDates(String(a.date), String(b.date)),
      );
      setDays(sorted);
      setDaysStatus("ready");
      if (!sorted.length) {
        setDay(null);
        dayRef.current = "";
        setItems([]);
        setLegs([]);
        setOverviewExpanded(true);
      } else {
        const stillExists = sorted.find((r) => rowId(r) === dayRef.current);
        if (stillExists) {
          setDay(stillExists);
        } else if (dayRef.current) {
          setDay(null);
          dayRef.current = "";
          setItems([]);
          setLegs([]);
          setExploreNotice(
            "Ngày đã chọn vừa bị thay đổi hoặc xóa ở nơi khác. Hãy chọn ngày đích mới để tiếp tục.",
          );
        }
      }
    } catch (cause) {
      if (generation !== request.current) return;
      setDaysStatus("error");
      setDaysError(errorMessage(cause));
    }
  }

  async function openTrip(
    value: Resource,
    preferredDay = "",
    options?: {
      skipTripRefetch?: boolean;
      preloadedDays?: Resource[];
      preloadedDestinations?: Resource[];
      preloadedDayId?: string;
      preloadedDayData?: { items: Resource[]; legs: Resource[] } | null;
      preserveExploreState?: boolean;
    },
  ) {
    cancelActiveBatch();
    resetDaySummaryCache();
    const generation = ++request.current;
    setLoading(true);
    setError("");
    setSettingsError("");
    setExploreNotice("");
    setSync("idle");
    dirtyEditors.current.clear();
    failed.current = null;
    applyTrip(value);
    setDays([]);
    setDaysStatus("loading");
    setDaysError("");
    setDay(null);
    dayRef.current = "";
    setItems([]);
    setLegs([]);
    setSettings(false);
    setMapPreference("auto");
    setMapExpanded(false);
    setBatchState(null);
    if (!options?.preserveExploreState && !suggestedPlace) {
      setLeftMode("timeline");
      setMobileView("timeline");
    }
    remember(rowId(value));
    try {
      const id = rowId(value);
      const destKey = `${id}:${String(value.version ?? "")}`;
      loadedDestKey.current = destKey;

      const destPromise = options?.preloadedDestinations
        ? Promise.resolve({ items: options.preloadedDestinations })
        : travel.readAll("trip", `/trips/${id}/destinations`).catch(() => null);
      void destPromise.then((destRows) => {
        if (generation !== request.current) return;
        if (destRows) setTripDestinations(destRows.items);
      });

      const detailPromise = options?.skipTripRefetch
        ? Promise.resolve(value)
        : travel.read<Resource>("trip", `/trips/${id}`);

      const daysPromise = options?.preloadedDays
        ? Promise.resolve({ items: options.preloadedDays })
        : travel.readAll("trip", `/trips/${id}/days`);

      const detail = await detailPromise;
      if (generation !== request.current) return;
      loadedDestKey.current = `${id}:${String(detail.version ?? "")}`;
      applyTrip(detail);

      try {
        const rows = await daysPromise;
        if (generation !== request.current) return;
        const sortedDays = [...rows.items].sort((a, b) =>
          compareIsoDates(String(a.date), String(b.date)),
        );
        setDays(sortedDays);
        setDaysStatus("ready");
        setOverviewExpanded(sortedDays.length === 0);

        const selected =
          sortedDays.find((row) => rowId(row) === preferredDay) ??
          sortedDays[0];
        if (selected) {
          const preloaded =
            options?.preloadedDayData &&
            options.preloadedDayId === rowId(selected)
              ? options.preloadedDayData
              : undefined;
          await loadDay(id, selected, generation, preloaded);
        }
      } catch (daysCause) {
        if (generation !== request.current) return;
        setDaysStatus("error");
        setDaysError(errorMessage(daysCause));
      }
    } catch (cause) {
      if (generation === request.current) {
        setError(errorMessage(cause));
        setDaysStatus("error");
        setDaysError(errorMessage(cause));
      }
    } finally {
      if (generation === request.current) setLoading(false);
    }
  }

  async function chooseDay(
    value: Resource,
    options?: { switchToTimeline?: boolean; focusTimeline?: boolean },
  ) {
    setLoading(true);
    setError("");
    setExploreNotice("");
    try {
      await loadDay(tripId, value);
      if (options?.switchToTimeline) {
        setLeftMode("timeline");
        setMobileView("timeline");
      }
      if (options?.focusTimeline) {
        const reduced = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)",
        )?.matches;
        requestAnimationFrame(() => {
          timelineHeadingRef.current?.scrollIntoView({
            block: "start",
            behavior: reduced ? "auto" : "smooth",
          });
          timelineHeadingRef.current?.focus({ preventScroll: true });
        });
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function loadTrips() {
    setLoading(true);
    setError("");
    try {
      let remembered: { tripId?: string; dayId?: string } = {};
      try {
        remembered = JSON.parse(
          sessionStorage.getItem("smarttravel-planner-selection") ?? "{}",
        );
      } catch {
        /* No selection. */
      }

      const rememberedTripId =
        remembered.tripId && !suggestedPlace ? remembered.tripId : "";
      const rememberedDayId =
        remembered.dayId && rememberedTripId ? remembered.dayId : "";

      const tripsPromise = consumeMyTripsPrefetch(travel);
      const optDaysPromise = rememberedTripId
        ? travel
            .readAll("trip", `/trips/${rememberedTripId}/days`)
            .catch(() => null)
        : Promise.resolve(null);
      const optDestsPromise = rememberedTripId
        ? travel
            .readAll("trip", `/trips/${rememberedTripId}/destinations`)
            .catch(() => null)
        : Promise.resolve(null);
      const optItemsPromise =
        rememberedTripId && rememberedDayId
          ? travel
              .readAll(
                "trip",
                `/trips/${rememberedTripId}/days/${rememberedDayId}/items`,
              )
              .catch(() => null)
          : Promise.resolve(null);
      const optLegsPromise =
        rememberedTripId && rememberedDayId
          ? travel
              .readAll(
                "trip",
                `/trips/${rememberedTripId}/days/${rememberedDayId}/travel-legs`,
              )
              .catch(() => null)
          : Promise.resolve(null);

      const data = await tripsPromise;
      setTrips(data.items);
      const selected =
        data.items.find((row) => rowId(row) === remembered.tripId) ??
        data.items[0];
      if (selected) {
        const selectedId = rowId(selected);
        if (rememberedTripId && selectedId === rememberedTripId) {
          const [optDays, optDests, optItems, optLegs] = await Promise.all([
            optDaysPromise,
            optDestsPromise,
            optItemsPromise,
            optLegsPromise,
          ]);
          await openTrip(selected, remembered.dayId, {
            skipTripRefetch: true,
            preloadedDays: optDays?.items,
            preloadedDestinations: optDests?.items,
            preloadedDayId: rememberedDayId,
            preloadedDayData:
              optItems && optLegs
                ? { items: optItems.items, legs: optLegs.items }
                : null,
          });
        } else {
          await openTrip(selected, remembered.dayId, {
            skipTripRefetch: true,
            preserveExploreState: Boolean(suggestedPlace),
          });
        }
      } else if (
        !data.items.length &&
        window.location.hash !== "#goi-y-lich-trinh"
      ) {
        setNewTrip(true);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void loadTrips();
    void loadOpenDataPlaces()
      .then((rows) => {
        if (active && rows.length) setOpenDataPlaces(rows);
      })
      .catch(() => {});
    void cachedTaxonomy(travel, "categories")
      .then((items) => {
        if (active) setCategories(items);
      })
      .catch(() => {});
    void cachedTaxonomy(travel, "destinations")
      .then((items) => {
        if (active) setDestinations(items);
      })
      .catch(() => {});
    return () => {
      active = false;
      request.current++;
      batchRunIdRef.current++;
    };
  }, [travel]);

  useEffect(() => {
    let active = true;
    if (!tripId) {
      setTripDestinations([]);
      return;
    }
    const key = `${tripId}:${String(trip?.version ?? "")}`;
    if (loadedDestKey.current === key) return;
    void travel
      .readAll("trip", `${base}/destinations`)
      .then((data) => {
        if (active) {
          loadedDestKey.current = key;
          setTripDestinations(data.items);
        }
      })
      .catch(() => {
        if (active) {
          setNotice(
            "Chưa tải được điểm đến của chuyến đi. Mở cài đặt để thử lại.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [travel, tripId, trip?.version]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (["editing", "saving", "failed", "conflict"].includes(sync)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sync]);

  useEffect(() => {
    if (suggestedPlace) {
      setLeftMode("explore");
      setMobileView("explore");
    }
  }, [suggestedPlace]);

  useEffect(() => {
    if (!items.length) {
      if (selectedItem) setSelectedItem("");
      return;
    }
    if (!items.some((item) => rowId(item) === selectedItem)) {
      setSelectedItem(rowId(items[0]));
    }
  }, [items, selectedItem]);

  async function findPlaces(next?: string) {
    const generation = ++searchRequest.current;
    setFinding(true);
    setPlaceError("");
    try {
      const isDefaultUnfiltered =
        !next && !query.trim() && !category && !destination;
      const params = new URLSearchParams({ limit: "12" });
      if (query.trim()) params.set("q", query.trim());
      if (category) params.set("categoryId", category);
      if (destination) params.set("destinationId", destination);
      if (next) params.set("cursor", next);
      const data = isDefaultUnfiltered
        ? await cachedFirstPlacesPage(travel, 12)
        : await travel.read<Page>("catalog", `/places?${params}`);
      if (generation !== searchRequest.current) return;
      const rows =
        suggestedPlace &&
        !next &&
        !query &&
        !category &&
        !destination &&
        !data.items.some((row) => rowId(row) === rowId(suggestedPlace))
          ? [suggestedPlace, ...data.items]
          : data.items;
      setPlaces((old) => (next ? [...old, ...rows] : rows));
      setCursor(data.next_cursor ?? null);
    } catch (cause) {
      if (generation === searchRequest.current) {
        setPlaceError(errorMessage(cause));
      }
    } finally {
      if (generation === searchRequest.current) setFinding(false);
    }
  }

  useEffect(() => {
    if (
      isFirstPlaceFetch.current &&
      !query.trim() &&
      !category &&
      !destination
    ) {
      isFirstPlaceFetch.current = false;
      void findPlaces();
      return () => {
        searchRequest.current++;
      };
    }
    const timer = setTimeout(() => void findPlaces(), 300);
    return () => {
      clearTimeout(timer);
      searchRequest.current++;
    };
  }, [query, category, destination, travel, suggestedPlace]);

  useEffect(() => {
    if (!tripId || !dayId || !legs.some((leg) => leg.status === "PENDING")) {
      return;
    }
    let active = true;
    const timer = setInterval(() => {
      void travel
        .readAll("trip", `${dayBase}/travel-legs`)
        .then((data) => {
          if (active) setLegs(data.items);
        })
        .catch(() => {
          if (active) {
            setNotice(
              "Lịch trình đã lưu. Chưa cập nhật được kết quả dẫn đường; kiểm tra kết nối.",
            );
          }
        });
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [tripId, dayId, legs, travel]);

  async function mutate(operation: Operation) {
    operation.key ??= crypto.randomUUID();
    if (mutationLock.current) {
      queued.current.push(operation);
      return;
    }
    mutationLock.current = true;
    setSync("saving");
    setError("");
    failed.current = null;
    const current = tripRef.current;
    const id = operation.tripId ?? (current ? rowId(current) : "");
    const savedPaneScroll = operation.preserveScroll
      ? leftPaneRef.current?.scrollTop ?? 0
      : null;
    const savedWindowScroll = operation.preserveScroll ? window.scrollY : null;
    try {
      const result = operation.confirmed
        ? operation.result!
        : await travel.mutate<Resource>(
            "trip",
            operation.path,
            operation.body,
            operation.method ?? "PATCH",
            current ? Number(current.version) : undefined,
            operation.key,
          );
      operation.confirmed = true;
      operation.result = result;
      if (
        id &&
        !(operation.method === "DELETE" && operation.path === `/trips/${id}`) &&
        operation.path !== "/me/trips"
      ) {
        const latestTrip = await refreshTrip(id);
        const nextVersion = Number(latestTrip.version ?? 1);
        const isDayMutation =
          operation.path === `/trips/${id}/days` ||
          /^\/trips\/[^/]+\/days\/[^/]+$/.test(operation.path);
        const targetDayId = operation.dayId ?? dayRef.current;

        if (isDayMutation) {
          const data = await travel.readAll("trip", `/trips/${id}/days`);
          const sorted = [...data.items].sort((a, b) =>
            compareIsoDates(String(a.date), String(b.date)),
          );
          setDays(sorted);
          setDaysStatus("ready");
          const selected = sorted.find((row) => rowId(row) === dayRef.current);
          if (selected) {
            const [rows, segments] = await Promise.all([
              travel.readAll(
                "trip",
                `/trips/${id}/days/${rowId(selected)}/items`,
              ),
              travel.readAll(
                "trip",
                `/trips/${id}/days/${rowId(selected)}/travel-legs`,
              ),
            ]);
            setDay(selected);
            setItems(rows.items);
            setLegs(segments.items);
            updateCachedDayItems(rowId(selected), rows.items, nextVersion);
            remember(id, rowId(selected));
          } else {
            setDay(null);
            dayRef.current = "";
            setItems([]);
            setLegs([]);
          }
        } else if (targetDayId) {
          // Targeted invalidation: refresh only the mutated day, not all days
          const [rows, segments] = await Promise.all([
            travel.readAll("trip", `/trips/${id}/days/${targetDayId}/items`),
            travel.readAll(
              "trip",
              `/trips/${id}/days/${targetDayId}/travel-legs`,
            ),
          ]);
          if (dayRef.current === targetDayId) {
            setItems(rows.items);
            setLegs(segments.items);
          }
          updateCachedDayItems(targetDayId, rows.items, nextVersion);
        }
      }
      if (operation.after) await operation.after(result);
      if (operation.editorId) dirtyEditors.current.delete(operation.editorId);
      setSync(dirtyEditors.current.size ? "editing" : "saved");
      if (operation.preserveScroll) {
        requestAnimationFrame(() => {
          if (savedPaneScroll !== null && leftPaneRef.current) {
            leftPaneRef.current.scrollTop = savedPaneScroll;
          }
          if (savedWindowScroll !== null && window.scrollY !== savedWindowScroll) {
            window.scrollTo({ top: savedWindowScroll, behavior: "instant" });
          }
        });
      }
    } catch (cause) {
      const handled = operation.onError ? await operation.onError(cause) : false;
      if (handled) {
        setSync("idle");
      } else {
        failed.current = operation;
        setSync(
          cause instanceof ApiError &&
            (cause.status === 409 || cause.status === 412)
            ? "conflict"
            : "failed",
        );
        setError(errorMessage(cause));
      }
    } finally {
      mutationLock.current = false;
      if (!failed.current && queued.current.length) {
        void mutate(queued.current.shift()!);
      }
    }
  }

  async function reloadConflict() {
    if (!tripId) return;
    setLoading(true);
    try {
      await refreshTrip(tripId);
      await reloadDaysOnly(tripId);
      if (failed.current) failed.current.key = crypto.randomUUID();
      setSync("failed");
      setError(
        "Đã lấy phiên bản mới. Nội dung bạn nhập được giữ lại. Kiểm tra rồi chọn Thử lưu lại để áp dụng thay đổi của bạn.",
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  function itemChange(item: Resource, body: Resource) {
    const editorId = rowId(item);
    void mutate({
      editorId,
      tripId,
      dayId,
      path: `${dayBase}/items/${editorId}`,
      body,
    });
  }

  function reorder(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= items.length || disabled) {
      return;
    }
    if (
      items
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .some((item) => item.locked)
    ) {
      setNotice("Mở khóa địa điểm trước khi thay đổi vị trí của đoạn này.");
      return;
    }
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]);
    void mutate({
      tripId,
      dayId,
      path: `${dayBase}/items/order`,
      body: { item_ids: next.map(rowId) },
      method: "PUT",
    });
  }

  function handleCreateTrip(payload: TripCreatePayload) {
    const { initialDestination, ...body } = payload;
    void mutate({
      path: "/me/trips",
      method: "POST",
      body,
      after: async (result) => {
        setTrips((old) => [
          result,
          ...old.filter((row) => rowId(row) !== rowId(result)),
        ]);
        setNewTrip(false);
        setTemplateDraft(null);
        setTripView("mine");
        await openTrip(result, "", {
          skipTripRefetch: true,
          preloadedDays: [],
        });
        setOverviewExpanded(true);
        if (initialDestination) {
          setSync("saving");
          const createdId = rowId(result);
          const existing = await travel.readAll(
            "trip",
            `/trips/${createdId}/destinations`,
          );
          if (
            !existing.items.some(
              (segment) =>
                String(segment.destination_id) === initialDestination &&
                segment.start_date === body.start_date &&
                segment.end_date === body.end_date,
            )
          ) {
            const latestTrip = await travel.read<Resource>(
              "trip",
              `/trips/${createdId}`,
            );
            await travel.mutate(
              "trip",
              `/trips/${createdId}/destinations`,
              {
                destination_id: initialDestination,
                start_date: body.start_date,
                end_date: body.end_date,
              },
              "POST",
              Number(latestTrip.version),
            );
          }
          await refreshTrip(createdId);
        }
      },
    });
  }

  function createSingleDate(isoDate: string, switchOrSelect = true) {
    if (!trip || disabled || daysStatus !== "ready") return;
    if (days.some((d) => String(d.date) === isoDate)) return;
    void mutate({
      tripId,
      path: `${base}/days`,
      method: "POST",
      body: { date: isoDate },
      after: async (result) => {
        if (switchOrSelect || !dayRef.current) {
          await loadDay(tripId, result);
        }
      },
    });
  }

  // Sequential batch creation with version chaining, duplicate-click lock,
  // timeout reconciliation (POST /days has no Idempotency-Key at 0cb7110), and trip-switch guard.
  async function createMissingDays() {
    if (!trip || batchLockRef.current || mutationLock.current || disabled) return;
    if (daysStatus !== "ready") return;

    const targetTripId = rowId(trip);
    const startIso = String(trip.start_date);
    const endIso = String(trip.end_date);
    const rangeKey = `${startIso}..${endIso}`;
    const expected = enumerateIsoDates(startIso, endIso);
    if (!expected.length) return;

    batchLockRef.current = true;
    const runId = ++batchRunIdRef.current;
    const isStillCurrent = () =>
      batchRunIdRef.current === runId &&
      rowId(tripRef.current ?? {}) === targetTripId &&
      `${String(tripRef.current?.start_date)}..${String(tripRef.current?.end_date)}` ===
        rangeKey;

    let createdCount = 0;
    let totalToCreate = 0;

    try {
      setBatchState({
        runId,
        tripId: targetTripId,
        rangeKey,
        done: 0,
        total: expected.length,
        status: "reconciling",
        message: "Đang đối chiếu danh sách ngày trên máy chủ…",
      });

      const [latestTrip, latestDaysPage] = await Promise.all([
        travel.read<Resource>("trip", `/trips/${targetTripId}`),
        travel.readAll("trip", `/trips/${targetTripId}/days`),
      ]);
      if (!isStillCurrent()) return;

      applyTrip(latestTrip);
      let currentVersion = Number(latestTrip.version ?? 1);
      let serverDays = [...latestDaysPage.items].sort((a, b) =>
        compareIsoDates(String(a.date), String(b.date)),
      );
      setDays(serverDays);
      setDaysStatus("ready");

      const existingDates = new Set(serverDays.map((d) => String(d.date)));
      const toCreate = expected.filter((iso) => !existingDates.has(iso));
      totalToCreate = toCreate.length;

      if (!toCreate.length) {
        setBatchState({
          runId,
          tripId: targetTripId,
          rangeKey,
          done: 0,
          total: 0,
          status: "idle",
          message: "Tất cả các ngày trong khoảng chuyến đi đã được tạo.",
        });
        if (!dayRef.current && serverDays.length) {
          await loadDay(targetTripId, serverDays[0]);
        }
        return;
      }

      setBatchState({
        runId,
        tripId: targetTripId,
        rangeKey,
        done: 0,
        total: totalToCreate,
        status: "running",
        message: `Đã tạo 0/${totalToCreate} ngày…`,
      });

      for (const isoDate of toCreate) {
        if (!isStillCurrent()) return;
        let createdDay: Resource;
        try {
          createdDay = await travel.mutate<Resource>(
            "trip",
            `/trips/${targetTripId}/days`,
            { date: isoDate },
            "POST",
            currentVersion,
          );
        } catch (cause) {
          if (!isStillCurrent()) return;

          if (cause instanceof ApiError && (cause.status === 409 || cause.status === 412)) {
            setBatchState({
              runId,
              tripId: targetTripId,
              rangeKey,
              done: createdCount,
              total: totalToCreate,
              status: "reconciling",
              message:
                "Phát hiện xung đột phiên bản khi tạo ngày. Đang đối soát lại dữ liệu mới nhất…",
            });
            try {
              const [rTrip, rDays] = await Promise.all([
                travel.read<Resource>("trip", `/trips/${targetTripId}`),
                travel.readAll("trip", `/trips/${targetTripId}/days`),
              ]);
              if (!isStillCurrent()) return;
              applyTrip(rTrip);
              serverDays = [...rDays.items].sort((a, b) =>
                compareIsoDates(String(a.date), String(b.date)),
              );
              setDays(serverDays);
            } catch {
              /* Ignore reconciliation secondary error */
            }
            setBatchState({
              runId,
              tripId: targetTripId,
              rangeKey,
              done: createdCount,
              total: totalToCreate,
              status: "error",
              message:
                createdCount > 0
                  ? `Đã dừng do xung đột phiên bản. Đã giữ lại ${createdCount} ngày vừa tạo; hãy kiểm tra và bấm tạo các ngày còn thiếu.`
                  : "Chuyến đi vừa thay đổi ở nơi khác. Đã đối soát lại danh sách ngày; hãy thử lại.",
            });
            return;
          }

          if (isTimeoutOrUnknownOutcome(cause)) {
            setBatchState({
              runId,
              tripId: targetTripId,
              rangeKey,
              done: createdCount,
              total: totalToCreate,
              status: "reconciling",
              message: `Kết nối gián đoạn ở ngày ${formatDateDayMonth(isoDate)}. Đang đối soát lại máy chủ để tránh tạo trùng…`,
            });
            try {
              const [rTrip, rDays] = await Promise.all([
                travel.read<Resource>("trip", `/trips/${targetTripId}`),
                travel.readAll("trip", `/trips/${targetTripId}/days`),
              ]);
              if (!isStillCurrent()) return;
              applyTrip(rTrip);
              currentVersion = Number(rTrip.version ?? currentVersion);
              serverDays = [...rDays.items].sort((a, b) =>
                compareIsoDates(String(a.date), String(b.date)),
              );
              setDays(serverDays);
              if (serverDays.some((d) => String(d.date) === isoDate)) {
                createdCount += 1;
                setBatchState({
                  runId,
                  tripId: targetTripId,
                  rangeKey,
                  done: createdCount,
                  total: totalToCreate,
                  status: "running",
                  message: `Đã xác nhận ngày ${formatDateDayMonth(isoDate)} (${createdCount}/${totalToCreate})…`,
                });
                continue;
              }
            } catch {
              /* Could not confirm */
            }
            const remaining = Math.max(1, totalToCreate - createdCount);
            setBatchState({
              runId,
              tripId: targetTripId,
              rangeKey,
              done: createdCount,
              total: totalToCreate,
              status: "error",
              message: `Chưa xác định được kết quả tạo ngày ${formatDateDayMonth(isoDate)}. Đã giữ lại ${createdCount} ngày đã tạo; còn ${remaining} ngày chưa xác nhận.`,
            });
            return;
          }

          const remaining = Math.max(1, totalToCreate - createdCount);
          setBatchState({
            runId,
            tripId: targetTripId,
            rangeKey,
            done: createdCount,
            total: totalToCreate,
            status: "error",
            message: `Không tạo được ngày ${formatDateDayMonth(isoDate)} (${errorMessage(cause)}). Đã giữ nguyên ${createdCount} ngày đã tạo; bạn có thể tạo ${remaining} ngày còn thiếu.`,
          });
          return;
        }

        if (!isStillCurrent()) return;

        // Server committed this day; guard UI updates cleanly so we never re-POST it.
        createdCount += 1;
        if (createdDay.version != null) {
          currentVersion = Number(createdDay.version);
          applyTrip({ ...(tripRef.current ?? latestTrip), version: currentVersion });
        } else {
          currentVersion += 1;
        }
        serverDays = [...serverDays, createdDay].sort((a, b) =>
          compareIsoDates(String(a.date), String(b.date)),
        );
        try {
          setDays(serverDays);
          setBatchState({
            runId,
            tripId: targetTripId,
            rangeKey,
            done: createdCount,
            total: totalToCreate,
            status: "running",
            message: `Đã tạo ${createdCount}/${totalToCreate} ngày…`,
          });
        } catch {
          setBatchState({
            runId,
            tripId: targetTripId,
            rangeKey,
            done: createdCount,
            total: totalToCreate,
            status: "error",
            message:
              "Máy chủ đã lưu ngày mới nhưng giao diện chưa cập nhật kịp. Đang đồng bộ lại từ máy chủ.",
          });
          await reloadDaysOnly(targetTripId);
          return;
        }
      }

      if (!isStillCurrent()) return;
      try {
        const refreshed = await refreshTrip(targetTripId);
        applyTrip(refreshed);
      } catch {
        /* Version already updated sequentially */
      }
      setBatchState({
        runId,
        tripId: targetTripId,
        rangeKey,
        done: createdCount,
        total: totalToCreate,
        status: "idle",
        message: `Đã khởi tạo đủ ${serverDays.length} ngày cho chuyến đi.`,
      });
      if (!dayRef.current && serverDays.length) {
        await loadDay(targetTripId, serverDays[0]);
      }
    } finally {
      if (batchRunIdRef.current === runId) {
        batchLockRef.current = false;
      }
    }
  }

  function editTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextStart = String(form.get("start_date"));
    const nextEnd = String(form.get("end_date"));
    if (countInclusiveDays(nextStart, nextEnd) === null) {
      setSettingsError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }

    const outsideDays = days.filter(
      (d) =>
        compareIsoDates(String(d.date), nextStart) < 0 ||
        compareIsoDates(String(d.date), nextEnd) > 0,
    );
    if (outsideDays.length) {
      const list = outsideDays
        .map((d) => formatDateDayMonth(d.date))
        .join(", ");
      setSettingsError(
        `Không thể thu ngắn khoảng ngày vì còn ngày tham quan nằm ngoài khoảng mới (${list}). Hãy dời hoặc xóa các ngày đó trước.`,
      );
      return;
    }

    const outsideSegments = tripDestinations.filter(
      (seg) =>
        compareIsoDates(String(seg.start_date), nextStart) < 0 ||
        compareIsoDates(String(seg.end_date), nextEnd) > 0,
    );
    if (outsideSegments.length) {
      setSettingsError(
        `Không thể thu ngắn khoảng ngày vì còn ${outsideSegments.length} chặng điểm đến nằm ngoài khoảng mới. Hãy điều chỉnh mục "Điểm đến & di chuyển liên tỉnh" trước.`,
      );
      return;
    }

    setSettingsError("");
    void mutate({
      tripId,
      path: base,
      body: {
        name: String(form.get("name")).trim(),
        start_date: nextStart,
        end_date: nextEnd,
        budget: Number(form.get("budget") || 0),
      },
      after: async () => {
        setSettings(false);
        setSettingsError("");
      },
      onError: (cause) => {
        const code = apiErrorCode(cause);
        if (
          code === "DAYS_OUTSIDE_DATE_RANGE" ||
          code === "SEGMENTS_OUTSIDE_DATE_RANGE"
        ) {
          setSettingsError(errorMessage(cause));
          return true;
        }
        return false;
      },
    });
  }

  function addPlaceToActiveDay(place: Resource) {
    if (!hasValidSelectedDay || !day) return;
    const targetDayId = rowId(day);
    const targetDayNum = activeDayIndex + 1;
    const targetDayLabel = formatDateDayMonth(day.date);
    const name = String(place.name);
    void mutate({
      tripId,
      dayId: targetDayId,
      preserveScroll: true,
      path: `${base}/days/${targetDayId}/items`,
      method: "POST",
      body: {
        place_id: rowId(place),
        locked: false,
        recommendation_request_id: null,
        duration_minutes: 120,
        note: `Ghé thăm ${name}`,
      },
      after: async () => {
        setExploreNotice(
          `Đã thêm ${name} vào Ngày ${targetDayNum} · ${targetDayLabel}.`,
        );
        setNotice("");
      },
      onError: async (cause) => {
        if (
          cause instanceof ApiError &&
          (cause.status === 404 || cause.status === 409)
        ) {
          await reloadDaysOnly(tripId);
          setExploreNotice(
            `Không thêm được ${name} vì Ngày ${targetDayNum} đã thay đổi ở nơi khác. Hãy chọn lại ngày rồi thử thêm lại.`,
          );
          return true;
        }
        return false;
      },
    });
  }

  const status =
    sync === "editing"
      ? "Chưa lưu…"
      : sync === "saving"
        ? "Đang lưu…"
        : sync === "saved"
          ? "Đã lưu"
          : sync === "failed"
            ? "Lưu lỗi"
            : sync === "conflict"
              ? "Có bản mới"
              : "Tự động lưu";

  function switchToExplore() {
    if (days.length > 0) setOverviewExpanded(false);
    setLeftMode("explore");
    setMobileView("explore");
    setTimeout(() => {
      document
        .querySelector<HTMLInputElement>(".tp-explore input[type=search]")
        ?.focus({ preventScroll: true });
    }, 40);
  }

  function switchToTimeline() {
    setLeftMode("timeline");
    setMobileView("timeline");
  }

  const mapPaneRef = useRef<HTMLElement>(null);
  const isDesktopMapHidden = isWideWorkspace && !isDesktopMapOpen;

  useEffect(() => {
    const el = mapPaneRef.current;
    if (!el) return;
    if (isDesktopMapHidden) {
      el.setAttribute("inert", "");
    } else {
      el.removeAttribute("inert");
    }
  }, [isDesktopMapHidden]);

  function toggleDesktopMap() {
    setMapPreference(isDesktopMapOpen ? "collapsed" : "open");
  }

  return (
    <div className="tp-planner">
      <h1 className="tp-sr-only">Chuyến đi</h1>
      <div className="tp-shell">
        <div className="tp-studio-frame">
          {/* TIER 1: COMPACT COMMAND BAR (NAVIGATION & TRIP-LEVEL ACTIONS) */}
          <header className="tp-command-bar">
            <div className="tp-command-left">
              <div className="tp-brand-pill">
                <span className="tp-brand-mark" aria-hidden="true">
                  <Icon name="route" size={16} />
                </span>
                <strong>Lịch trình</strong>
              </div>

              <div
                className="tp-view-tabs"
                role="tablist"
                aria-label="Chế độ xem chuyến đi"
              >
                <button
                  type="button"
                  role="tab"
                  className="tp-view-tab"
                  aria-selected={tripView === "mine"}
                  onClick={() => setTripView("mine")}
                >
                  <span>Chuyến đi của tôi</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  className="tp-view-tab"
                  aria-selected={tripView === "suggestions"}
                  onClick={() => {
                    setTripView("suggestions");
                    setNewTrip(false);
                    setSettings(false);
                  }}
                >
                  <span>Gợi ý lịch trình</span>
                </button>
              </div>

              {tripView === "mine" && !!trips.length && (
                <nav className="tp-trip-picker" aria-label="Chọn chuyến đi">
                  <div className="tp-field tp-picker-field">
                    <label htmlFor="tp-trip-selector" className="tp-sr-only">
                      Chuyến đi
                    </label>
                    <RoundedSelect
                      id="tp-trip-selector"
                      label="Chọn chuyến đi"
                      compact
                      disabled={disabled}
                      value={tripId}
                      placeholder="Chọn chuyến đi của bạn"
                      onChange={(selectedId) => {
                        const value = trips.find(
                          (row) => rowId(row) === selectedId,
                        );
                        if (value) void openTrip(value);
                      }}
                      options={[
                        { value: "", label: "Chọn chuyến đi của bạn" },
                        ...trips.map((row) => ({
                          value: rowId(row),
                          label: String(row.name),
                        })),
                      ]}
                    />
                  </div>
                </nav>
              )}
            </div>

            <div className="tp-command-right">
              {tripView === "mine" && trip && !newTrip && (
                <>
                  <span
                    data-testid="trip-save-status"
                    className={`tp-sync tp-sync-${sync}`}
                    role="status"
                  >
                    {sync === "saved" ? "✓ " : ""}
                    {status}
                  </span>
                  {isWideWorkspace && (
                    <button
                      type="button"
                      className="tp-ghost-btn tp-map-toggle-btn"
                      onClick={toggleDesktopMap}
                      aria-expanded={isDesktopMapOpen}
                    >
                      <Icon name="map" size={15} />
                      <span>
                        {isDesktopMapOpen ? "Thu bản đồ" : "Hiện bản đồ"}
                      </span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className="tp-primary"
                disabled={disabled}
                onClick={() => {
                  setTemplateDraft(null);
                  setTripView("mine");
                  setNewTrip(true);
                  setError("");
                  setCreateFormFocusToken((n) => n + 1);
                }}
              >
                + Chuyến đi mới
              </button>
            </div>
          </header>

          {/* CONTEXT BANNERS, ERROR ALERTS & DRAWERS */}
          {suggestedPlace && (
            <div className="tp-banner">
              <Icon name="pin" size={15} />
              <span>
                {hasValidSelectedDay && day
                  ? `Đang chọn Ngày ${activeDayIndex + 1} · ${formatDateDayMonth(day.date)} để thêm `
                  : "Tạo hoặc chọn ngày bên dưới để thêm "}
                <strong>{String(suggestedPlace.name)}</strong> vào hành trình.
              </span>
            </div>
          )}

          {error && (
            <div className="tp-alert" role="alert">
              <strong>
                {sync === "conflict"
                  ? "Chuyến đi đã được cập nhật ở nơi khác."
                  : "Chưa hoàn tất thao tác."}
              </strong>
              <p>{error}</p>
              {sync === "conflict" ? (
                <button
                  type="button"
                  onClick={() => void reloadConflict()}
                  disabled={loading}
                >
                  Tải phiên bản mới
                </button>
              ) : failed.current ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (failed.current) void mutate(failed.current);
                  }}
                >
                  Thử lưu lại
                </button>
              ) : (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    trip ? void openTrip(trip, dayId) : void loadTrips()
                  }
                >
                  Thử tải lại
                </button>
              )}
              {failed.current && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Bỏ thay đổi chưa lưu và tải lại lịch trình mới nhất?",
                      )
                    ) {
                      failed.current = null;
                      queued.current = [];
                      setEditorGeneration((value) => value + 1);
                      if (trip) void openTrip(trip, dayId);
                      else {
                        setSync("idle");
                        setError("");
                      }
                    }
                  }}
                >
                  Bỏ thay đổi, tải lại
                </button>
              )}
            </div>
          )}

          {notice && (
            <div className="tp-banner" role="status">
              <span>{notice}</span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => setNotice("")}
              >
                ×
              </button>
            </div>
          )}

          {newTrip && (
            <div key="create-scroll" className="tp-suggestions-scroll">
              <TripCreateForm
                templateDraft={templateDraft}
                focusToken={createFormFocusToken}
                destinations={destinations}
                submitting={sync === "saving" || busy}
                onClose={() => {
                  setNewTrip(false);
                  setTemplateDraft(null);
                }}
                onSubmit={handleCreateTrip}
              />
              {!trips.length && (
                <TripSuggestionsSection
                  isAuthenticated
                  isEmptyTrips
                  onStartPlan={applyTemplateToCreateForm}
                />
              )}
            </div>
          )}

          <SmoothCollapse
            open={settings && Boolean(trip) && !newTrip}
            unmountOnExit
            durationMs={260}
          >
            {trip && (
              <section className="tp-settings" aria-label="Cài đặt chuyến đi">
              <div className="tp-section-heading">
                <h3>Cài đặt chuyến đi</h3>
                <button
                  type="button"
                  aria-label="Đóng cài đặt"
                  onClick={() => {
                    setSettings(false);
                    setSettingsError("");
                  }}
                >
                  ×
                </button>
              </div>
              {settingsError && (
                <p className="tp-create-error" role="alert">
                  {settingsError}
                </p>
              )}
              <form key={tripId} onSubmit={editTrip} className="tp-form">
                <label>
                  Tên chuyến đi
                  <input
                    name="name"
                    defaultValue={String(trip.name)}
                    required
                  />
                </label>
                <label>
                  Ngày bắt đầu
                  <input
                    type="date"
                    name="start_date"
                    defaultValue={String(trip.start_date)}
                    required
                  />
                </label>
                <label>
                  Ngày kết thúc
                  <input
                    type="date"
                    name="end_date"
                    defaultValue={String(trip.end_date)}
                    required
                  />
                </label>
                <label>
                  Ngân sách
                  <input
                    name="budget"
                    type="number"
                    min="0"
                    defaultValue={Number(trip.budget ?? 0)}
                  />
                </label>
                <button
                  type="submit"
                  className="tp-primary"
                  disabled={disabled}
                >
                  Áp dụng thay đổi
                </button>
              </form>
              <div className="tp-field tp-settings-state">
                <label htmlFor="tp-trip-state">Trạng thái chuyến đi</label>
                <RoundedSelect
                  id="tp-trip-state"
                  label="Trạng thái chuyến đi"
                  value={String(trip.state)}
                  disabled={disabled}
                  onChange={(stateValue) =>
                    void mutate({
                      tripId,
                      path: `${base}/state`,
                      method: "PUT",
                      body: { state: stateValue },
                    })
                  }
                  options={Object.entries(states).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
              </div>
              <details>
                <summary>Điểm đến & di chuyển liên tỉnh</summary>
                <p className="tp-hint">
                  Các điểm đến và chặng liên tỉnh được quản lý riêng với tuyến
                  tham quan trong ngày.
                </p>
                <TripDestinations
                  travel={travel}
                  trip={trip}
                  busy={disabled}
                  onChanged={() => refreshTrip(tripId)}
                />
                <IntercityTransfers
                  travel={travel}
                  trip={trip}
                  disabled={disabled}
                  mutate={mutate}
                />
              </details>
              <button
                type="button"
                className="tp-danger"
                disabled={disabled}
                onClick={() => {
                  if (
                    window.confirm(
                      `Xóa toàn bộ chuyến đi “${String(trip.name)}”? Các ngày và lịch trình sẽ bị xóa.`,
                    )
                  ) {
                    cancelActiveBatch();
                    void mutate({
                      tripId,
                      path: base,
                      method: "DELETE",
                      after: async () => {
                        tripRef.current = null;
                        resetDaySummaryCache();
                        setTrip(null);
                        setDays([]);
                        setItems([]);
                        remember("");
                        await loadTrips();
                      },
                    });
                  }
                }}
              >
                Xóa chuyến đi
              </button>
              </section>
            )}
          </SmoothCollapse>

          {loading && (
            <p role="status" className="tp-loading">
              Đang tải lịch trình…
            </p>
          )}

          {tripView === "suggestions" && !newTrip && (
            <div key="suggestions-scroll" className="tp-suggestions-scroll">
              <TripSuggestionsSection
                isAuthenticated
                isEmptyTrips={!trips.length}
                onStartPlan={applyTemplateToCreateForm}
              />
            </div>
          )}

          {/* WORKSPACE: PLAN COLUMN (~68%) + COMPACT RIGHT MAP (~32%) */}
          {tripView === "mine" && trip && !newTrip && (
            <>
              <div
                className="tp-mobile-tabs"
                aria-label="Khu vực lập lịch trình"
              >
                {(
                  [
                    ["timeline", "Lịch trình"],
                    ["explore", "Thêm địa điểm"],
                    ["map", "Bản đồ"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    aria-pressed={mobileView === value}
                    key={value}
                    onClick={() => {
                      setMobileView(value);
                      if (value !== "map") setLeftMode(value);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                ref={workspaceRef}
                className={`tp-workspace ${
                  isWideWorkspace ? "is-wide" : "is-narrow"
                } ${
                  isWideWorkspace
                    ? isDesktopMapOpen
                      ? `is-map-open${mapExpanded ? " is-map-expanded" : ""}`
                      : "is-map-collapsed"
                    : `tp-view-${mobileView}`
                }`}
              >
                {/* MAIN CONTENT COLUMN — SINGLE PRIMARY VERTICAL SCROLL */}
                <div ref={leftPaneRef} className="tp-left-pane">
                  {/* TIER 2: TRIP HEADER + INLINE SETTINGS + SINGLE MODE SWITCH */}
                  <div className="tp-workspace-header">
                    <div className="tp-workspace-title-block">
                      <div className="tp-header-chips">
                        <span className="tp-date-pill">
                          <Icon name="calendar" size={13} />
                          <span>
                            {formatDateRangeCompact(
                              trip.start_date,
                              trip.end_date,
                            )}
                            {tripDurationCount !== null
                              ? ` · ${tripDurationCount} ngày`
                              : ""}
                          </span>
                        </span>
                        <span className="tp-state-chip">
                          {states[String(trip.state)] ?? String(trip.state)}
                        </span>
                      </div>
                      <div className="tp-trip-title-row">
                        <h2 className="tp-trip-title" title={String(trip.name)}>
                          {String(trip.name)}
                        </h2>
                        <button
                          type="button"
                          className={`tp-ghost-btn tp-settings-inline-btn ${settings ? "is-active" : ""}`}
                          disabled={disabled}
                          onClick={() => {
                            setSettings((prev) => !prev);
                            setSettingsError("");
                          }}
                          aria-expanded={settings}
                        >
                          <Icon name="filter" size={14} />
                          <span>Cài đặt chuyến đi</span>
                        </button>
                      </div>
                    </div>

                    <div
                      className="tp-mode-switch"
                      role="group"
                      aria-label="Chuyển đổi lịch trình và thêm địa điểm"
                    >
                      <button
                        type="button"
                        className={leftMode === "timeline" ? "is-active" : ""}
                        aria-pressed={leftMode === "timeline"}
                        onClick={switchToTimeline}
                      >
                        Lịch trình
                      </button>
                      <button
                        type="button"
                        className={leftMode === "explore" ? "is-active" : ""}
                        aria-pressed={leftMode === "explore"}
                        onClick={switchToExplore}
                      >
                        Thêm địa điểm
                      </button>
                    </div>
                  </div>

                  {/* COLLAPSED MAP HINT STRIP ON WIDE SCREENS */}
                  <SmoothCollapse
                    open={isWideWorkspace && !isDesktopMapOpen}
                    durationMs={240}
                  >
                    <div className="tp-map-collapsed-strip">
                      <span className="tp-map-collapsed-copy">
                        <Icon name="map" size={15} />
                        <span>
                          {!hasDayCoords && mapPreference === "auto"
                            ? "Chưa có tọa độ trong ngày này — bản đồ đang thu."
                            : "Bản đồ đang thu để mở rộng không gian lập lịch."}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="tp-ghost-btn"
                        onClick={() => setMapPreference("open")}
                      >
                        Hiện bản đồ
                      </button>
                    </div>
                  </SmoothCollapse>

                  {/* COLLAPSIBLE TRIP OVERVIEW */}
                  <TripOverviewPanel
                    trip={trip}
                    days={days}
                    daysStatus={daysStatus}
                    expectedDates={expectedDates}
                    missingDates={missingDates}
                    activeDayId={dayId}
                    activeDayItems={hydratedItems}
                    daySummaries={daySummaries}
                    expanded={overviewExpanded}
                    disabled={disabled}
                    batchState={batchState}
                    onToggleExpanded={() =>
                      setOverviewExpanded((prev) => !prev)
                    }
                    onInitializeMissingDays={() => void createMissingDays()}
                    onCreateSingleDate={(isoDate) =>
                      createSingleDate(isoDate, true)
                    }
                    onSelectDay={(selectedDay) =>
                      void chooseDay(selectedDay, {
                        switchToTimeline: true,
                        focusTimeline: true,
                      })
                    }
                    onRetryDaySummary={(targetDay) =>
                      void fetchSingleDaySummary(
                        tripId,
                        targetDay,
                        request.current,
                      )
                    }
                  />

                  {leftMode === "timeline" ? (
                    <section
                      className="tp-timeline"
                      aria-label="Lịch trình theo ngày"
                    >
                      {/* Rounded Day Pill Tabs */}
                      <div className="tp-days" aria-label="Ngày tham quan">
                        <div
                          role="tablist"
                          aria-label="Danh sách ngày trong lịch trình"
                        >
                          {days.map((value, index) => (
                            <button
                              type="button"
                              role="tab"
                              aria-label={`Ngày ${index + 1} · ${formatDateShortVN(value.date)}`}
                              aria-selected={rowId(value) === dayId}
                              key={rowId(value)}
                              disabled={disabled}
                              onClick={() => void chooseDay(value)}
                            >
                              <strong>Ngày {index + 1}</strong>
                              <small>{formatShortDayPillDate(value.date)}</small>
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="tp-day-add-btn"
                          disabled={disabled || daysStatus === "loading"}
                          onClick={() => setAddingDay(!addingDay)}
                          aria-expanded={addingDay}
                        >
                          + Thêm ngày
                        </button>
                      </div>

                      {daysStatus === "error" && (
                        <div className="tp-days-state-box is-error" role="alert">
                          <span>{daysError || "Chưa tải được danh sách ngày."}</span>
                          <button
                            type="button"
                            onClick={() => void reloadDaysOnly(tripId)}
                          >
                            Thử lại
                          </button>
                        </div>
                      )}

                      <SmoothCollapse
                        open={daysStatus === "ready" && (addingDay || !days.length)}
                        unmountOnExit
                        durationMs={240}
                      >
                        <form
                          className="tp-add-day"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const date = String(
                              new FormData(e.currentTarget).get("date"),
                            );
                            void mutate({
                              tripId,
                              path: `${base}/days`,
                              method: "POST",
                              body: { date },
                              after: async (result) => {
                                setAddingDay(false);
                                await loadDay(tripId, result);
                              },
                            });
                          }}
                        >
                          <div>
                            <strong>
                              {days.length
                                ? "Thêm một ngày tham quan"
                                : "Bắt đầu bằng một ngày tham quan"}
                            </strong>
                            <p>Chọn ngày nằm trong khoảng chuyến đi.</p>
                          </div>
                          <label>
                            Ngày tham quan
                            <input
                              name="date"
                              type="date"
                              min={String(trip.start_date)}
                              max={String(trip.end_date)}
                              defaultValue={
                                missingDates[0] ?? String(trip.start_date)
                              }
                              required
                            />
                          </label>
                          <button
                            type="submit"
                            className="tp-primary"
                            disabled={disabled}
                          >
                            Thêm ngày
                          </button>
                        </form>
                      </SmoothCollapse>

                      {/* Day Header */}
                      <div
                        ref={timelineHeadingRef}
                        tabIndex={-1}
                        className="tp-day-header"
                      >
                        <div className="tp-day-header-top">
                          <div>
                            <span className="tp-day-eyebrow">
                              {hasValidSelectedDay && day
                                ? `NGÀY ${activeDayIndex + 1} · ${formatDayEyebrowDate(day.date)}`
                                : "LỊCH TRÌNH CHUYẾN ĐI"}
                            </span>
                            <h3 className="tp-day-heading">
                              {hasValidSelectedDay && day
                                ? `Ngày ${formatDateShortVN(day.date)}`
                                : daysStatus === "loading"
                                  ? "Đang tải ngày…"
                                  : "Chọn hoặc tạo ngày tham quan"}
                            </h3>
                          </div>

                          {hasValidSelectedDay && day && (
                            <details className="tp-day-menu">
                              <summary aria-label="Tùy chọn ngày">•••</summary>
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void mutate({
                                    tripId,
                                    dayId,
                                    path: dayBase,
                                    body: {
                                      date: new FormData(e.currentTarget).get(
                                        "date",
                                      ),
                                    },
                                  });
                                }}
                              >
                                <label>
                                  Đổi ngày tham quan
                                  <input
                                    name="date"
                                    type="date"
                                    required
                                    min={String(trip.start_date)}
                                    max={String(trip.end_date)}
                                    defaultValue={String(day.date)}
                                  />
                                </label>
                                <button type="submit" disabled={disabled}>
                                  Áp dụng ngày
                                </button>
                              </form>
                              <button
                                type="button"
                                disabled={disabled}
                                className="tp-danger"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      items.length
                                        ? `Xóa ngày này và ${items.length} địa điểm đã thêm?`
                                        : "Xóa ngày tham quan này?",
                                    )
                                  ) {
                                    void mutate({
                                      tripId,
                                      dayId,
                                      path: dayBase,
                                      method: "DELETE",
                                    });
                                  }
                                }}
                              >
                                Xóa ngày tham quan
                              </button>
                            </details>
                          )}
                        </div>

                        <div className="tp-day-summary-chips">
                          <span>
                            <Icon name="pin" size={13} />
                            {items.length} điểm dừng
                          </span>
                          <span>
                            <Icon name="clock" size={13} />
                            {totalDayDurationLabel}
                          </span>
                          <span>
                            <Icon name="price" size={13} />
                            {trip.budget == null || Number(trip.budget) === 0
                              ? "Chưa đặt ngân sách"
                              : `${Number(trip.budget).toLocaleString("vi-VN")} ${String(trip.currency ?? "VND")}`}
                          </span>
                          {tripDestinations.length > 0 && (
                            <span>
                              <Icon name="compass" size={13} />
                              {tripDestinations
                                .map((segment) =>
                                  String(
                                    destinations.find(
                                      (d) =>
                                        String(d.destination_id ?? d.id) ===
                                        String(segment.destination_id),
                                    )?.name ?? "Điểm đến",
                                  ),
                                )
                                .join(", ")}
                            </span>
                          )}
                        </div>
                      </div>

                      {!items.length && (
                        <div className="tp-timeline-empty">
                          <Icon name="route" size={34} />
                          <h4>
                            {hasValidSelectedDay
                              ? "Một ngày, những điểm đến mới."
                              : "Bạn muốn bắt đầu từ ngày nào?"}
                          </h4>
                          <p>
                            {hasValidSelectedDay
                              ? "Tìm một địa điểm và thêm vào ngày. Tuyến đường sẽ được kết nối khi có tọa độ."
                              : "Dùng nút Khởi tạo đủ ngày ở Tổng quan hoặc thêm từng ngày bên trên."}
                          </p>
                          {hasValidSelectedDay && (
                            <button
                              type="button"
                              className="tp-primary"
                              onClick={switchToExplore}
                            >
                              + Khám phá địa điểm
                            </button>
                          )}
                        </div>
                      )}

                      {/* Sequential Timeline Stops (no synthetic 08:00 start times) */}
                      <div className="tp-stops-list">
                        {hydratedItems.map((item, index) => {
                          const id = rowId(item);
                          const name = placeName(item);
                          const snap = snapshot(item);
                          const isSelected = selectedItem === id;
                          const leg = legs.find(
                            (row) =>
                              String(row.from_item_id) === id &&
                              String(row.to_item_id) ===
                                rowId(hydratedItems[index + 1] ?? {}),
                          );
                          const previewText =
                            typeof item.note === "string" && item.note.trim()
                              ? item.note
                              : String(snap.address ?? "");

                          return (
                            <div key={id} className="tp-stop-group">
                              <article
                                data-testid="trip-timeline-item"
                                data-item-id={id}
                                className={`tp-item ${isSelected ? "is-selected" : ""}`}
                                draggable={!disabled && !item.locked}
                                onClick={(event) => {
                                  if (
                                    (event.target as HTMLElement).closest(
                                      "input,textarea,button,summary,details",
                                    )
                                  ) {
                                    return;
                                  }
                                  setSelectedItem(id);
                                }}
                                onDragStart={(e) => {
                                  if (
                                    (e.target as HTMLElement).closest(
                                      "input,textarea,button,select",
                                    )
                                  ) {
                                    e.preventDefault();
                                    return;
                                  }
                                  setDragged(index);
                                }}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  reorder(dragged, index);
                                  setDragged(-1);
                                }}
                              >
                                <div className="tp-stop-rail">
                                  <button
                                    type="button"
                                    className="tp-number"
                                    aria-label={`Xem ${name} trên bản đồ`}
                                    onClick={() => setSelectedItem(id)}
                                  >
                                    {index + 1}
                                  </button>
                                </div>

                                <div className="tp-item-content">
                                  <div className="tp-item-row">
                                    <PlacePhoto
                                      place={snap}
                                      className="tp-stop-thumb"
                                      showEmptyFallback
                                    />

                                    <div className="tp-stop-summary">
                                      <button
                                        type="button"
                                        className="tp-place-name"
                                        onClick={() => setSelectedItem(id)}
                                      >
                                        {name}
                                      </button>
                                      {previewText && (
                                        <p className="tp-stop-sub">
                                          {previewText}
                                        </p>
                                      )}
                                      {item.locked ? (
                                        <span className="tp-locked">
                                          Đã khóa · mở khóa để chỉnh sửa
                                        </span>
                                      ) : null}
                                      {snap.status === "ARCHIVED" && (
                                        <span className="tp-warning">
                                          Địa điểm không còn khả dụng.
                                        </span>
                                      )}
                                    </div>

                                    <div className="tp-stop-right">
                                      <span className="tp-duration-pill">
                                        {formatDurationKnown(
                                          item.duration_minutes,
                                        )}
                                      </span>
                                      <details className="tp-item-menu">
                                        <summary
                                          aria-label={`Thao tác ${name}`}
                                        >
                                          •••
                                        </summary>
                                        <button
                                          type="button"
                                          disabled={disabled}
                                          onClick={() =>
                                            itemChange(item, {
                                              locked: !item.locked,
                                            })
                                          }
                                        >
                                          {item.locked
                                            ? "Mở khóa địa điểm"
                                            : "Khóa địa điểm"}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            disabled ||
                                            Boolean(item.locked) ||
                                            trip.state === "COMPLETED"
                                          }
                                          onClick={() =>
                                            void mutate({
                                              tripId,
                                              dayId,
                                              path: `${base}/snapshots/refresh`,
                                              method: "POST",
                                              body: { item_ids: [id] },
                                            })
                                          }
                                        >
                                          Cập nhật thông tin địa điểm
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            disabled || Boolean(item.locked)
                                          }
                                          className="tp-danger"
                                          onClick={() => {
                                            if (
                                              window.confirm(
                                                `Bỏ ${name} khỏi ngày tham quan?`,
                                              )
                                            ) {
                                              void mutate({
                                                tripId,
                                                dayId,
                                                path: `${dayBase}/items/${id}`,
                                                method: "DELETE",
                                              });
                                            }
                                          }}
                                        >
                                          Bỏ khỏi lịch trình
                                        </button>
                                      </details>
                                    </div>
                                  </div>

                                  <SmoothCollapse open={isSelected} unmountOnExit durationMs={220}>
                                    <div className="tp-item-drawer">
                                      <ItemEditor
                                        key={`${id}-${editorGeneration}`}
                                        item={item}
                                        disabled={
                                          busy ||
                                          loading ||
                                          [
                                            "saving",
                                            "failed",
                                            "conflict",
                                          ].includes(sync)
                                        }
                                        onDirty={() => {
                                          dirtyEditors.current.add(id);
                                          setSync("editing");
                                        }}
                                        onSave={(body) =>
                                          itemChange(item, body)
                                        }
                                      />
                                      <div className="tp-reorder">
                                        <span>
                                          {item.locked
                                            ? "Giữ nguyên vị trí"
                                            : "Kéo để sắp xếp hoặc"}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Đưa ${name} lên`}
                                          disabled={
                                            disabled ||
                                            index === 0 ||
                                            Boolean(item.locked) ||
                                            Boolean(items[index - 1]?.locked)
                                          }
                                          onClick={() =>
                                            reorder(index, index - 1)
                                          }
                                        >
                                          ↑ Lên
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Đưa ${name} xuống`}
                                          disabled={
                                            disabled ||
                                            index === items.length - 1 ||
                                            Boolean(item.locked) ||
                                            Boolean(items[index + 1]?.locked)
                                          }
                                          onClick={() =>
                                            reorder(index, index + 1)
                                          }
                                        >
                                          ↓ Xuống
                                        </button>
                                      </div>
                                    </div>
                                  </SmoothCollapse>
                                </div>
                              </article>

                              {index < items.length - 1 && (
                                <div
                                  data-testid="travel-leg"
                                  data-leg-id={leg?.leg_id}
                                  className="tp-leg"
                                >
                                  <span
                                    className="tp-leg-line"
                                    aria-hidden="true"
                                  />
                                  <div className="tp-leg-inline">
                                    <span className="tp-leg-meta" role="status">
                                      <Icon name="route" size={12} />
                                      {!leg || leg.status === "PENDING"
                                        ? "Đang tính tuyến…"
                                        : leg.status === "SELF_MANAGED"
                                          ? "Tự di chuyển"
                                          : leg.status === "FAILED"
                                            ? "Chưa tính được tuyến"
                                            : `${leg.duration_seconds == null ? "—" : `${Math.ceil(Number(leg.duration_seconds) / 60)} phút`}${leg.distance_m == null ? "" : ` · ${(Number(leg.distance_m) / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} km`}${leg.fallback ? " (chim bay)" : ""}`}
                                    </span>

                                    <div className="tp-leg-select">
                                      <RoundedSelect
                                        label={`Phương tiện từ ${name}`}
                                        compact
                                        fitContent
                                        pill
                                        value={String(leg?.mode ?? "DRIVE")}
                                        disabled={disabled || !leg}
                                        onChange={(modeValue) =>
                                          void mutate({
                                            tripId,
                                            dayId,
                                            path: `${dayBase}/travel-legs/${String(leg?.leg_id)}`,
                                            body: { mode: modeValue },
                                          })
                                        }
                                        options={Object.entries(modes).map(
                                          ([value, label]) => ({
                                            value,
                                            label,
                                          }),
                                        )}
                                      />
                                    </div>

                                    {(leg?.status === "FAILED" ||
                                      leg?.status === "FALLBACK") && (
                                      <button
                                        type="button"
                                        className="tp-leg-retry"
                                        disabled={disabled}
                                        onClick={() =>
                                          void mutate({
                                            tripId,
                                            dayId,
                                            path: `${dayBase}/travel-legs/${String(leg.leg_id)}`,
                                            body: { mode: leg.mode },
                                          })
                                        }
                                      >
                                        Tính lại
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {!!items.length && (
                        <button
                          type="button"
                          className="tp-add-place"
                          onClick={switchToExplore}
                        >
                          + Thêm địa điểm vào ngày
                        </button>
                      )}
                    </section>
                  ) : (
                    /* PLACE EXPLORER MODE — SINGLE PRIMARY SCROLL + ONE STICKY CONTROL HEADER */
                    <aside
                      className="tp-explore"
                      aria-label="Khám phá và thêm địa điểm"
                    >
                      <div className="tp-explore-sticky">
                        <div className="tp-explore-target-bar">
                          {daysStatus === "loading" && (
                            <span className="tp-day-eyebrow" role="status">
                              ĐANG TẢI DANH SÁCH NGÀY…
                            </span>
                          )}
                          {daysStatus === "error" && (
                            <div
                              className="tp-days-state-box is-error"
                              role="alert"
                            >
                              <span>
                                {daysError || "Chưa tải được danh sách ngày."}
                              </span>
                              <button
                                type="button"
                                onClick={() => void reloadDaysOnly(tripId)}
                              >
                                Thử lại
                              </button>
                            </div>
                          )}
                          {daysStatus === "ready" && days.length === 0 && (
                            <div className="tp-days-state-box">
                              <span>
                                Chuyến đi chưa có ngày nào để thêm địa điểm.
                              </span>
                              <div className="tp-days-state-actions">
                                <button
                                  type="button"
                                  className="tp-primary"
                                  disabled={disabled}
                                  onClick={() =>
                                    createSingleDate(
                                      String(trip.start_date),
                                      true,
                                    )
                                  }
                                >
                                  + Tạo Ngày 1 (
                                  {formatDateShortVN(trip.start_date)})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOverviewExpanded(true)}
                                >
                                  Mở tổng quan
                                </button>
                              </div>
                            </div>
                          )}
                          {daysStatus === "ready" && days.length > 0 && (
                            <div className="tp-explore-day-picker">
                              <span className="tp-day-eyebrow">
                                {hasValidSelectedDay && day
                                  ? `THÊM VÀO NGÀY ${activeDayIndex + 1} · ${formatDateDayMonth(day.date)}`
                                  : "CHỌN NGÀY ĐỂ THÊM ĐỊA ĐIỂM"}
                              </span>
                              <div
                                className="tp-explore-day-pills"
                                role="group"
                                aria-label="Chọn ngày đích thêm địa điểm"
                              >
                                {days.map((d, idx) => (
                                  <button
                                    key={rowId(d)}
                                    type="button"
                                    className={`tp-explore-day-pill ${rowId(d) === dayId ? "is-active" : ""}`}
                                    aria-pressed={rowId(d) === dayId}
                                    disabled={disabled}
                                    onClick={() => void chooseDay(d)}
                                  >
                                    Ngày {idx + 1} ·{" "}
                                    {formatDateDayMonth(d.date)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="tp-explore-controls">
                          <label className="tp-explore-search">
                            <span className="tp-sr-only">Tìm địa điểm</span>
                            <input
                              type="search"
                              value={query}
                              placeholder="Tìm tên địa điểm, thành phố…"
                              onChange={(e) => setQuery(e.target.value)}
                            />
                          </label>

                          <div className="tp-filters">
                            <div className="tp-field">
                              <label
                                htmlFor="tp-filter-category"
                                className="tp-sr-only"
                              >
                                Danh mục
                              </label>
                              <RoundedSelect
                                id="tp-filter-category"
                                label="Danh mục"
                                compact
                                value={category}
                                onChange={setCategory}
                                options={[
                                  { value: "", label: "Tất cả danh mục" },
                                  ...categories.map((row) => ({
                                    value: String(row.category_id ?? row.id),
                                    label: String(row.name),
                                  })),
                                ]}
                              />
                            </div>
                            <div className="tp-field">
                              <label
                                htmlFor="tp-filter-destination"
                                className="tp-sr-only"
                              >
                                Điểm đến
                              </label>
                              <RoundedSelect
                                id="tp-filter-destination"
                                label="Điểm đến"
                                compact
                                value={destination}
                                onChange={setDestination}
                                options={[
                                  { value: "", label: "Tất cả điểm đến" },
                                  ...destinations.map((row) => ({
                                    value: String(row.destination_id ?? row.id),
                                    label: String(row.name),
                                  })),
                                ]}
                              />
                            </div>
                          </div>
                        </div>

                        {exploreNotice && (
                          <div className="tp-explore-feedback" role="status">
                            <span>{exploreNotice}</span>
                            {hasValidSelectedDay && (
                              <button
                                type="button"
                                onClick={switchToTimeline}
                              >
                                Xem lịch trình
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {placeError && (
                        <p className="tp-explore-alert" role="alert">
                          {placeError}
                          <button
                            type="button"
                            onClick={() => void findPlaces()}
                          >
                            Thử tải địa điểm lại
                          </button>
                        </p>
                      )}
                      {finding && (
                        <p className="tp-explore-loading" role="status">
                          Đang tìm địa điểm…
                        </p>
                      )}

                      <div className="tp-place-list">
                        {hydratedPlaces.map((place) => {
                          const added = items.some(
                            (item) => String(item.place_id) === rowId(place),
                          );
                          const isSuggested =
                            suggestedPlace &&
                            rowId(suggestedPlace) === rowId(place);
                          return (
                            <article
                              className={`tp-place ${isSuggested ? "is-suggested" : ""}`}
                              key={rowId(place)}
                            >
                              <PlacePhoto place={place} />
                              <div className="tp-place-body">
                                <h4>{String(place.name)}</h4>
                                <p>
                                  {String(
                                    place.address ??
                                      place.destination_name ??
                                      "",
                                  )}
                                </p>
                                <button
                                  type="button"
                                  disabled={
                                    disabled || !hasValidSelectedDay || added
                                  }
                                  onClick={() => addPlaceToActiveDay(place)}
                                >
                                  {added
                                    ? `✓ Đã có trong Ngày ${activeDayIndex + 1}`
                                    : "+ Thêm vào ngày"}
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>

                      {!finding && !places.length && !placeError && (
                        <p className="tp-empty">
                          Chưa tìm thấy địa điểm. Thử tên khác hoặc bỏ bộ lọc.
                        </p>
                      )}
                      {cursor && (
                        <button
                          type="button"
                          className="tp-load-more-places"
                          disabled={finding}
                          onClick={() => void findPlaces(cursor)}
                        >
                          Xem thêm địa điểm
                        </button>
                      )}
                    </aside>
                  )}
                </div>

                {/* RIGHT COLUMN: RESIZABLE & SLIDING INTERACTIVE ROUTE MAP */}
                <aside
                  ref={mapPaneRef}
                  className="tp-map-pane"
                  aria-label="Bản đồ tuyến đường trong ngày"
                  aria-hidden={isDesktopMapHidden || undefined}
                >
                  <TripMap
                    items={hydratedItems}
                    legs={legs}
                    selected={selectedItem}
                    onSelect={setSelectedItem}
                    dayNumber={Math.max(1, activeDayIndex + 1)}
                    disabled={disabled}
                    visible={
                      isWideWorkspace ? isDesktopMapOpen : mobileView === "map"
                    }
                    expanded={mapExpanded}
                    onToggleExpand={
                      isWideWorkspace
                        ? () => setMapExpanded((prev) => !prev)
                        : undefined
                    }
                    layoutKey={`${isWideWorkspace ? "wide" : "narrow"}-${isDesktopMapOpen ? "open" : "closed"}-${mapExpanded ? "expanded" : "compact"}-${mobileView}`}
                    onToggleLock={(item) =>
                      itemChange(item, { locked: !item.locked })
                    }
                  />
                </aside>
              </div>
            </>
          )}

          {tripView === "mine" && !trip && !loading && !newTrip && (
            <div key="empty-scroll" className="tp-suggestions-scroll">
              <div className="tp-timeline-empty tp-empty-studio">
                <Icon name="route" size={44} />
                <h3>
                  {trips.length
                    ? "Mở một chuyến đi để tiếp tục."
                    : "Chưa có chuyến đi nào."}
                </h3>
                <p>
                  Chọn chuyến đi ở trên, tạo hành trình mới hoặc bắt đầu từ một
                  mẫu tham khảo bên dưới.
                </p>
                <button
                  type="button"
                  className="tp-primary"
                  onClick={() => {
                    setTemplateDraft(null);
                    setNewTrip(true);
                    setCreateFormFocusToken((n) => n + 1);
                  }}
                >
                  + Chuyến đi mới
                </button>
              </div>
              <TripSuggestionsSection
                isAuthenticated
                isEmptyTrips={!trips.length}
                onStartPlan={applyTemplateToCreateForm}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function IntercityTransfers({
  travel,
  trip,
  disabled,
  mutate,
}: {
  travel: TravelClient;
  trip: Resource;
  disabled: boolean;
  mutate: (operation: Operation) => Promise<void>;
}) {
  const [items, setItems] = useState<Resource[]>([]),
    [transfers, setTransfers] = useState<Resource[]>([]),
    [error, setError] = useState(""),
    [editing, setEditing] = useState<Resource | null>(null);
  const base = `/trips/${rowId(trip)}/transfers`;

  useEffect(() => {
    let active = true;
    void Promise.all([
      travel.readAll("trip", base),
      travel
        .readAll("trip", `/trips/${rowId(trip)}/days`)
        .then(async (data) => {
          const endpoints: Resource[] = [];
          const concurrency = Math.min(3, data.items.length || 1);
          let idx = 0;
          await Promise.all(
            Array.from({ length: concurrency }, async () => {
              while (idx < data.items.length) {
                const d = data.items[idx++];
                const page = await travel.readAll(
                  "trip",
                  `/trips/${rowId(trip)}/days/${rowId(d)}/items`,
                );
                endpoints.push(...page.items);
              }
            }),
          );
          return endpoints;
        }),
    ])
      .then(([rows, endpoints]) => {
        if (active) {
          setTransfers(rows.items);
          setItems(endpoints);
          setError("");
        }
      })
      .catch((cause) => {
        if (active) setError(errorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, [travel, trip.version]);

  return (
    <section className="tp-intercity">
      <h4>Chặng di chuyển riêng</h4>
      <p className="tp-hint">
        Giữ các chặng đã tạo trước đây hoặc thêm chặng tùy chọn. Các tuyến liền
        nhau trong ngày được quản lý tự động ở lịch trình.
      </p>
      {error && <p role="alert">{error}</p>}
      <form
        key={String(editing?.transfer_id ?? "new")}
        className="tp-form"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          if (form.get("from") === form.get("to")) {
            setError("Chọn hai điểm khác nhau.");
            return;
          }
          void mutate({
            tripId: rowId(trip),
            path: `${base}${editing ? `/${String(editing.transfer_id)}` : ""}`,
            method: editing ? "PATCH" : "POST",
            body: {
              from_item_id: form.get("from"),
              to_item_id: form.get("to"),
              mode: form.get("mode"),
            },
            after: async () => {
              setEditing(null);
            },
          });
        }}
      >
        <div className="tp-field">
          <label htmlFor="tp-transfer-from">Điểm đi</label>
          <RoundedSelect
            id="tp-transfer-from"
            name="from"
            label="Điểm đi"
            required
            defaultValue={String(editing?.from_item_id ?? "")}
            placeholder="Chọn điểm"
            options={[
              { value: "", label: "Chọn điểm" },
              ...items.map((item) => ({
                value: rowId(item),
                label: placeName(item),
              })),
            ]}
          />
        </div>
        <div className="tp-field">
          <label htmlFor="tp-transfer-to">Điểm đến</label>
          <RoundedSelect
            id="tp-transfer-to"
            name="to"
            label="Điểm đến"
            required
            defaultValue={String(editing?.to_item_id ?? "")}
            placeholder="Chọn điểm"
            options={[
              { value: "", label: "Chọn điểm" },
              ...items.map((item) => ({
                value: rowId(item),
                label: placeName(item),
              })),
            ]}
          />
        </div>
        <div className="tp-field">
          <label htmlFor="tp-transfer-mode">Phương tiện</label>
          <RoundedSelect
            id="tp-transfer-mode"
            name="mode"
            label="Phương tiện"
            defaultValue={String(editing?.mode ?? "DRIVE")}
            options={[
              { value: "DRIVE", label: "Ô tô" },
              { value: "WALK", label: "Đi bộ" },
              { value: "BICYCLE", label: "Xe đạp" },
            ]}
          />
        </div>
        <button type="submit" disabled={disabled || items.length < 2}>
          {editing ? "Cập nhật chặng riêng" : "Thêm chặng riêng"}
        </button>
        {editing && (
          <button type="button" onClick={() => setEditing(null)}>
            Hủy chỉnh sửa
          </button>
        )}
      </form>
      {transfers.map((row) => (
        <article key={String(row.transfer_id)}>
          <p>
            {placeName(
              items.find((item) => rowId(item) === row.from_item_id) ?? {},
            )}{" "}
            →{" "}
            {placeName(
              items.find((item) => rowId(item) === row.to_item_id) ?? {},
            )}{" "}
            · {modes[String(row.mode)] ?? String(row.mode)} ·{" "}
            {row.distance_m == null
              ? "Chưa có khoảng cách"
              : `${Number(row.distance_m).toLocaleString("vi-VN")} m`}
            {row.fallback ? " đường chim bay" : ""}
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEditing(row)}
          >
            Sửa chặng riêng
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (window.confirm("Xóa chặng di chuyển riêng này?")) {
                void mutate({
                  tripId: rowId(trip),
                  path: `${base}/${String(row.transfer_id)}`,
                  method: "DELETE",
                });
              }
            }}
          >
            Xóa chặng riêng
          </button>
        </article>
      ))}
    </section>
  );
}
