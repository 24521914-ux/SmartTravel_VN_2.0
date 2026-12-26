import { ApiError, type Resource } from '../../shared/api';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86400000;

export const MAX_TRIP_DAYS = 60;

export type DaySummaryStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface DaySummaryCacheEntry {
  status: DaySummaryStatus;
  items: Resource[];
  tripVersion: number;
  error?: string;
}

export interface OutOfRangeDayInfo {
  day_id: string;
  local_date: string;
  day_no: number;
  item_count: number;
}

export function parseOutOfRangeDays(error: unknown): OutOfRangeDayInfo[] {
  if (!(error instanceof ApiError)) return [];
  const fieldErrors = Array.isArray(error.body?.fieldErrors) ? error.body.fieldErrors : [];
  const out: OutOfRangeDayInfo[] = [];
  for (const entry of fieldErrors) {
    if (!entry || entry.field !== 'out_of_range_day' || typeof entry.message !== 'string') continue;
    try {
      const parsed = JSON.parse(entry.message) as Partial<OutOfRangeDayInfo>;
      if (parsed && typeof parsed.day_id === 'string' && typeof parsed.local_date === 'string') {
        out.push({
          day_id: parsed.day_id,
          local_date: parsed.local_date,
          day_no: Number(parsed.day_no ?? 0),
          item_count: Number(parsed.item_count ?? 0),
        });
      }
    } catch {
      // Ignore malformed field error entry
    }
  }
  return out;
}

export type TripListTab = 'upcoming' | 'draft' | 'past';
export type TransportMode = 'MOTORBIKE' | 'DRIVE' | 'BICYCLE' | 'WALK' | 'SELF_MANAGED';
export type ActivityType = 'VISIT' | 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'CAFE' | 'STAY';

export interface ScheduleWarning {
  code: 'CLOSED_ON_DAY' | 'CLOSED_AT_TIME' | 'OUTSIDE_MEAL_WINDOW' | 'ARRIVE_LATE';
  message: string;
  suggested_start: string | null;
  travel_minutes?: number;
  available_minutes?: number;
}

export interface DayScheduleItem {
  item_id: string;
  rank: number;
  planned_start: string | null;
  activity_type: ActivityType;
  estimated_arrival: string | null;
  estimated_end: string | null;
  wait_minutes: number;
  time_unknown: boolean;
  warnings: ScheduleWarning[];
  notes: string[];
  suggested_start: string | null;
}

export interface DaySchedule {
  day_id: string;
  date: string;
  start_time: string;
  total_distance_m: number | null;
  total_duration_seconds: number | null;
  has_fallback_legs: boolean;
  warning_count: number;
  total_wait_minutes: number;
  items: DayScheduleItem[];
  version?: number;
}

export type TripWarningCode =
  | 'BUDGET_EXCEEDED'
  | 'PRICE_UNKNOWN'
  | 'PLACE_UNAVAILABLE'
  | 'DESTINATION_UNAVAILABLE';

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

export interface TripClassification {
  tab: TripListTab;
  priority: number;
  badgeKey: 'ongoing' | 'planned' | 'ended' | 'draft' | 'completed' | 'cancelled';
  labelVi: string;
  labelEn: string;
  tone: 'info' | 'success' | 'neutral' | 'warning' | 'error';
  pastDue?: boolean;
}

export function todayInVietnam(): string {
  return new Date().toLocaleDateString('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

export function parseIsoCalendarDate(iso: string): CalendarDateParts | null {
  const match = ISO_DATE_RE.exec(String(iso ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function toUtcMidnightMs(iso: string): number | null {
  const parts = parseIsoCalendarDate(iso);
  if (!parts) return null;
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function formatIsoFromUtc(utc: Date): string {
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function compareIsoDates(a: string, b: string): number {
  const am = toUtcMidnightMs(a);
  const bm = toUtcMidnightMs(b);
  if (am === null || bm === null) return String(a).localeCompare(String(b));
  return am - bm;
}

export function addDaysIso(isoDate: string, daysToAdd: number): string {
  const parts = parseIsoCalendarDate(isoDate);
  if (!parts) return isoDate;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + daysToAdd));
  return formatIsoFromUtc(utc);
}

export function countInclusiveDays(startIso: string, endIso: string): number | null {
  const s = toUtcMidnightMs(startIso);
  const e = toUtcMidnightMs(endIso);
  if (s === null || e === null || e < s) return null;
  return Math.round((e - s) / MS_PER_DAY) + 1;
}

export function enumerateIsoDates(
  startIso: string,
  endIso: string,
  maxDays = 366,
): string[] {
  const count = countInclusiveDays(startIso, endIso);
  if (count === null) return [];
  const total = Math.min(count, maxDays);
  const out: string[] = [];
  for (let i = 0; i < total; i += 1) {
    out.push(addDaysIso(startIso, i));
  }
  return out;
}

export function formatDateShortVN(date: unknown): string {
  const raw = String(date ?? '');
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return raw.split('-').reverse().join('/');
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}

export function formatDateDayMonth(date: unknown, locale: 'vi' | 'en' = 'vi'): string {
  const raw = String(date ?? '');
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  return locale === 'en' ? `${mm}/${dd}` : `${dd}/${mm}`;
}

export function formatDateRangeCompact(start: unknown, end: unknown, locale: 'vi' | 'en' = 'vi'): string {
  const s = parseIsoCalendarDate(String(start ?? ''));
  const e = parseIsoCalendarDate(String(end ?? ''));
  if (s && e) {
    if (s.year === e.year && s.month === e.month) {
      const sd = String(s.day).padStart(2, '0');
      const ed = String(e.day).padStart(2, '0');
      const mm = String(s.month).padStart(2, '0');
      if (locale === 'en') return `${mm}/${sd}–${ed}`;
      return `${sd}–${ed}/${mm}`;
    }
    return `${formatDateDayMonth(start, locale)} – ${formatDateDayMonth(end, locale)}`;
  }
  return `${formatDateShortVN(start)} – ${formatDateShortVN(end)}`;
}

export function formatShortDayPillDate(date: unknown, locale: 'vi' | 'en' = 'vi'): string {
  const raw = String(date ?? '');
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const weekdaysVi = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const weekdaysEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const w = (locale === 'en' ? weekdaysEn : weekdaysVi)[utc.getUTCDay()];
  return `${w} · ${formatDateDayMonth(raw, locale)}`;
}

export function formatDayEyebrowDate(date: unknown, locale: 'vi' | 'en' = 'vi'): string {
  const raw = String(date ?? '');
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (locale === 'en') {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${days[utc.getUTCDay()]}, ${months[parts.month - 1]} ${parts.day}`;
  }
  const weekdays = [
    'Chủ Nhật',
    'Thứ Hai',
    'Thứ Ba',
    'Thứ Tư',
    'Thứ Năm',
    'Thứ Sáu',
    'Thứ Bảy',
  ];
  return `${weekdays[utc.getUTCDay()]}, ${formatDateDayMonth(raw, 'vi')}`;
}

export function formatDurationShort(raw: unknown, locale: 'vi' | 'en' = 'vi'): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  if (minutes === 0) return locale === 'en' ? '0m' : '0p';
  if (minutes < 60) return locale === 'en' ? `${minutes}m` : `${minutes}p`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (locale === 'en') return rem ? `${hours}h${String(rem).padStart(2, '0')}` : `${hours}h`;
  return rem ? `${hours}g${String(rem).padStart(2, '0')}` : `${hours}g`;
}

export function classifyTrip(trip: Resource, todayIso = todayInVietnam()): TripClassification {
  const state = String(trip.state ?? 'DRAFT').toUpperCase();
  const start = String(trip.start_date ?? '');
  const end = String(trip.end_date ?? '');
  const hasRange = Boolean(parseIsoCalendarDate(start) && parseIsoCalendarDate(end));

  if (state === 'COMPLETED') {
    return {
      tab: 'past',
      priority: 1,
      badgeKey: 'completed',
      labelVi: 'Hoàn tất',
      labelEn: 'Completed',
      tone: 'success',
    };
  }
  if (state === 'CANCELLED') {
    return {
      tab: 'past',
      priority: 2,
      badgeKey: 'cancelled',
      labelVi: 'Đã hủy',
      labelEn: 'Cancelled',
      tone: 'error',
    };
  }
  if (state === 'PLANNED') {
    if (hasRange && compareIsoDates(end, todayIso) < 0) {
      return {
        tab: 'past',
        priority: 0,
        badgeKey: 'ended',
        labelVi: 'Đã kết thúc',
        labelEn: 'Ended',
        tone: 'neutral',
      };
    }
    if (hasRange && compareIsoDates(start, todayIso) <= 0 && compareIsoDates(todayIso, end) <= 0) {
      return {
        tab: 'upcoming',
        priority: 0,
        badgeKey: 'ongoing',
        labelVi: 'Đang diễn ra',
        labelEn: 'Ongoing',
        tone: 'info',
      };
    }
    return {
      tab: 'upcoming',
      priority: 1,
      badgeKey: 'planned',
      labelVi: 'Đã lên kế hoạch',
      labelEn: 'Planned',
      tone: 'success',
    };
  }

  return {
    tab: 'draft',
    priority: 0,
    badgeKey: 'draft',
    labelVi: 'Nháp',
    labelEn: 'Draft',
    tone: 'warning',
    pastDue: Boolean(parseIsoCalendarDate(end) && compareIsoDates(end, todayIso) < 0),
  };
}

export function sortTripsForTab(
  trips: Resource[],
  tab: TripListTab,
  todayIso = todayInVietnam(),
): Resource[] {
  const filtered = trips
    .map(trip => ({ trip, meta: classifyTrip(trip, todayIso) }))
    .filter(item => item.meta.tab === tab);

  filtered.sort((a, b) => {
    if (tab === 'upcoming') {
      if (a.meta.priority !== b.meta.priority) return a.meta.priority - b.meta.priority;
      return compareIsoDates(String(a.trip.start_date ?? ''), String(b.trip.start_date ?? ''));
    }
    if (tab === 'draft') {
      return compareIsoDates(String(a.trip.start_date ?? ''), String(b.trip.start_date ?? ''));
    }
    return compareIsoDates(String(b.trip.end_date ?? ''), String(a.trip.end_date ?? ''));
  });
  return filtered.map(item => item.trip);
}

const KNOWN_WARNINGS = new Set<TripWarningCode>([
  'BUDGET_EXCEEDED',
  'PRICE_UNKNOWN',
  'PLACE_UNAVAILABLE',
  'DESTINATION_UNAVAILABLE',
]);

export function parseTripWarnings(headers: Headers): TripWarningCode[] {
  const raw = headers.get('X-Trip-Warnings') ?? headers.get('x-trip-warnings') ?? '';
  if (!raw.trim()) return [];
  const seen = new Set<TripWarningCode>();
  for (const part of raw.split(',')) {
    const code = part.trim().toUpperCase() as TripWarningCode;
    if (KNOWN_WARNINGS.has(code)) seen.add(code);
  }
  return [...seen];
}
