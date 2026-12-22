const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86400000;

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

export function todayInVietnam(): string {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
  });
}

export function parseIsoCalendarDate(iso: string): CalendarDateParts | null {
  const match = ISO_DATE_RE.exec(String(iso ?? "").trim());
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
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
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
  const raw = String(date ?? "");
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return raw.split("-").reverse().join("/");
  return `${String(parts.day).padStart(2, "0")}/${String(parts.month).padStart(2, "0")}/${parts.year}`;
}

export function formatDateDayMonth(date: unknown): string {
  const raw = String(date ?? "");
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  return `${String(parts.day).padStart(2, "0")}/${String(parts.month).padStart(2, "0")}`;
}

export function formatDateRangeCompact(start: unknown, end: unknown): string {
  const s = parseIsoCalendarDate(String(start ?? ""));
  const e = parseIsoCalendarDate(String(end ?? ""));
  if (s && e) {
    return `${String(s.day).padStart(2, "0")}/${String(s.month).padStart(2, "0")} – ${String(e.day).padStart(2, "0")}/${String(e.month).padStart(2, "0")}`;
  }
  return `${formatDateShortVN(start)} – ${formatDateShortVN(end)}`;
}

export function formatShortDayPillDate(date: unknown): string {
  const raw = String(date ?? "");
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const weekdays = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  return `${weekdays[utc.getUTCDay()]} · ${String(parts.day).padStart(2, "0")}/${String(parts.month).padStart(2, "0")}`;
}

export function formatDayEyebrowDate(date: unknown): string {
  const raw = String(date ?? "");
  const parts = parseIsoCalendarDate(raw);
  if (!parts) return formatDateShortVN(raw);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const weekdays = [
    "CHỦ NHẬT",
    "THỨ HAI",
    "THỨ BA",
    "THỨ TƯ",
    "THỨ NĂM",
    "THỨ SÁU",
    "THỨ BẢY",
  ];
  return `${weekdays[utc.getUTCDay()]}, ${parts.day} THÁNG ${parts.month}`;
}
