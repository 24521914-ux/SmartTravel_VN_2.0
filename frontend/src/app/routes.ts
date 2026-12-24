export const SECTION_PATHS = {
  'Khám phá': '/kham-pha',
  'Gợi ý': '/goi-y',
  'Bản đồ': '/ban-do',
  'Bộ sưu tập': '/bo-suu-tap',
  'Chuyến đi': '/chuyen-di',
  'Thông báo': '/thong-bao',
  'Tài khoản': '/tai-khoan',
  'Doanh nghiệp': '/doanh-nghiep',
  'Quản trị': '/quan-tri',
  'Đóng góp': '/dong-gop',
} as const;

export type Section = keyof typeof SECTION_PATHS;

export interface ResolvedRoute {
  section: Section | null;
  canonicalUrl: string | null;
  tripId?: string | null;
  dayId?: string | null;
}

export function isSection(section: string): section is Section {
  return Object.hasOwn(SECTION_PATHS, section);
}

/** Resolve application URLs without interpreting in-page anchors as routes. */
export function resolveRoute({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>): ResolvedRoute {
  const path = pathname.replace(/\/+$/, '') || '/';
  const alias = path === '/' || path === '/app';
  const isLegacyModerationPath = path === '/kiem-duyet';

  // Two-tier Trip routes: /chuyen-di/:tripId (with optional ?ngay=:dayId)
  if (path.startsWith('/chuyen-di/')) {
    const rest = path.slice('/chuyen-di/'.length);
    if (!rest || rest.includes('/')) return { section: null, canonicalUrl: null };
    let tripId = rest;
    try {
      tripId = decodeURIComponent(rest);
    } catch {
      return { section: null, canonicalUrl: null };
    }
    if (!tripId.trim()) return { section: null, canonicalUrl: null };
    const params = new URLSearchParams(search);
    const dayId = params.get('ngay') || null;
    const canonicalUrl = `${SECTION_PATHS['Chuyến đi']}/${encodeURIComponent(tripId)}${search}${hash}`;
    return { section: 'Chuyến đi', canonicalUrl, tripId, dayId };
  }

  const matched = (Object.entries(SECTION_PATHS) as [Section, string][])
    .find(([, routePath]) => routePath === path);

  if (!alias && !matched && !isLegacyModerationPath) return { section: null, canonicalUrl: null };

  let legacySection: Section | null = null;
  let isLegacyModerationHash = false;
  if (hash) {
    try {
      const decoded = decodeURIComponent(hash.replace(/^#\/?/, ''));
      if (decoded === 'Kiểm duyệt') {
        isLegacyModerationHash = true;
        legacySection = 'Quản trị';
      } else if (isSection(decoded)) {
        legacySection = decoded;
      }
    } catch {
      // A malformed old bookmark must not prevent the application from loading.
    }
  }

  if (isLegacyModerationHash || (!legacySection && isLegacyModerationPath)) {
    const params = new URLSearchParams(search);
    if (!params.has('tab')) params.set('tab', 'moderation');
    const canonicalUrl = `${SECTION_PATHS['Quản trị']}?${params.toString()}${isLegacyModerationHash ? '' : hash}`;
    return { section: 'Quản trị', canonicalUrl };
  }

  const section = legacySection ?? matched?.[0] ?? 'Khám phá';
  const canonicalUrl = SECTION_PATHS[section] + search + (legacySection ? '' : hash);
  return { section, canonicalUrl };
}
