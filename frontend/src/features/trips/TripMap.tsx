import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { Resource } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Icon } from '../../shared/ui';
import { placeImageCandidates } from '../places/media';
import { formatDurationShort } from './tripDateUtils';
import { cn } from '../../shared/lib/cn';

export const rowId = (row: Resource) =>
  String(
    row.item_id ??
      row.place_id ??
      row.leg_id ??
      row.trip_id ??
      row.day_id ??
      row.id ??
      '',
  );

export const snapshot = (item: Resource): Resource =>
  (item.snapshot ?? item) as Resource;

export const placeName = (item: Resource) =>
  String(item.place_name ?? snapshot(item).name ?? 'Địa điểm đã lưu');

export function imageUrl(row: Resource): string | undefined {
  return placeImageCandidates(row)[0] || undefined;
}

export interface TripMapProps {
  items: Resource[];
  legs: Resource[];
  selected: string;
  onSelect: (id: string) => void;
  dayNumber?: number;
  visible?: boolean;
  layoutKey?: string | number;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export function TripMap({
  items,
  legs,
  selected,
  onSelect,
  dayNumber = 1,
  visible = true,
  layoutKey,
  expanded = false,
  onToggleExpand,
}: TripMapProps) {
  const { locale, text } = useAppPreferences();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const tileLayer = useRef<L.TileLayer | null>(null);
  const fitRef = useRef<(() => void) | null>(null);
  const prevSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const providerIdxRef = useRef(0);
  const tileLoadedRef = useRef(false);
  const tileErrorCountRef = useRef(0);
  const [tilesFailed, setTilesFailed] = useState(false);

  const attachTileProvider = (instance: L.Map, startIdx: number) => {
    const localDevelopment = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    const customUrl = import.meta.env.VITE_MAP_TILE_URL;
    const providers: Array<{ url: string; attribution: string; subdomains?: string }> = [];
    if (customUrl) {
      providers.push({
        url: customUrl,
        attribution:
          import.meta.env.VITE_MAP_ATTRIBUTION ||
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      });
    }
    if (localDevelopment) {
      providers.push({
        url: 'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}.png',
        attribution:
          '&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      });
    }
    providers.push({
      url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      subdomains: 'abcd',
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    });
    providers.push({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });

    const idx = Math.max(0, Math.min(startIdx, providers.length - 1));
    providerIdxRef.current = idx;
    tileLoadedRef.current = false;
    tileErrorCountRef.current = 0;

    if (tileLayer.current) {
      tileLayer.current.remove();
      tileLayer.current = null;
    }

    const spec = providers[idx];
    const nextLayer = L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: 19,
      ...(spec.subdomains ? { subdomains: spec.subdomains } : {}),
    });

    nextLayer.on('tileload', () => {
      tileLoadedRef.current = true;
      tileErrorCountRef.current = 0;
      setTilesFailed(false);
    });

    nextLayer.on('tileerror', () => {
      tileErrorCountRef.current += 1;
      if (!tileLoadedRef.current || tileErrorCountRef.current >= 2) {
        if (providerIdxRef.current + 1 < providers.length) {
          attachTileProvider(instance, providerIdxRef.current + 1);
        } else {
          setTilesFailed(true);
        }
      }
    });

    nextLayer.addTo(instance);
    tileLayer.current = nextLayer;
  };

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, {
      scrollWheelZoom: false,
      zoomControl: false,
      fadeAnimation: false,
    }).setView([16.0544, 108.2022], 6);
    map.current = instance;
    attachTileProvider(instance, 0);
    layer.current = L.layerGroup().addTo(instance);
    const observer = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      const w = Math.round(rect?.width ?? 0);
      const h = Math.round(rect?.height ?? 0);
      const prev = prevSizeRef.current;
      prevSizeRef.current = { w, h };
      if (w <= 0 || h <= 0) return;
      instance.invalidateSize({ animate: false });
      const becameVisible = prev.w === 0 || prev.h === 0;
      const changedSignificantly = Math.abs(w - prev.w) > 16 || Math.abs(h - prev.h) > 16;
      if (becameVisible || changedSignificantly) {
        requestAnimationFrame(() => fitRef.current?.());
      }
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      tileLayer.current?.remove();
      tileLayer.current = null;
      instance.remove();
      map.current = null;
    };
  }, []);

  const points = items
    .map((item, index) => {
      const data = snapshot(item);
      const lat = Number(data.latitude);
      const lon = Number(data.longitude);
      return data.latitude != null &&
        data.longitude != null &&
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lon) <= 180
        ? { item, index, lat, lon }
        : null;
    })
    .filter((p): p is NonNullable<typeof p> => p != null);

  useEffect(() => {
    const instance = map.current;
    const group = layer.current;
    if (!instance || !group) return;
    group.clearLayers();

    const routeColor = readToken('--brand-navy', 'currentColor');
    const fallbackColor = readToken('--color-text-secondary', 'gray');
    const selectedBg = readToken('--brand-navy', 'black');
    const selectedFg = readToken('--footer-fg', 'white');
    const defaultBg = readToken('--footer-fg', 'white');
    const defaultFg = readToken('--brand-navy', 'black');

    for (let i = 0; i < points.length - 1; i += 1) {
      const fromPt = points[i];
      const toPt = points[i + 1];
      const idA = rowId(fromPt.item);
      const idB = rowId(toPt.item);
      const leg = legs.find(
        l => String(l.from_item_id) === idA && String(l.to_item_id) === idB,
      );
      if (leg?.mode === 'SELF_MANAGED') continue;

      const geometry = leg?.geometry as { type?: string; coordinates?: number[][] } | null | undefined;
      const line =
        geometry?.type === 'LineString' && Array.isArray(geometry.coordinates) && !leg?.fallback
          ? geometry.coordinates
              .filter(
                p =>
                  p.length >= 2 &&
                  Number.isFinite(p[0]) &&
                  Number.isFinite(p[1]) &&
                  Math.abs(p[1]) <= 90 &&
                  Math.abs(p[0]) <= 180,
              )
              .map(p => [p[1], p[0]] as L.LatLngTuple)
          : [];

      if (line.length > 1) {
        L.polyline(line, {
          className: 'st-trip-route',
          color: routeColor,
          weight: 3.5,
          opacity: 0.9,
        }).addTo(group);
      } else {
        const fallbackLine = L.polyline(
          [
            [fromPt.lat, fromPt.lon],
            [toPt.lat, toPt.lon],
          ],
          {
            className: 'st-trip-route-fallback',
            color: fallbackColor,
            weight: 2.5,
            dashArray: '6 6',
            opacity: 0.72,
          },
        ).addTo(group);
        fallbackLine.bindTooltip(
          text('Đường chim bay', 'Straight-line estimate'),
          { sticky: true },
        );
      }
    }

    points.forEach(point => {
      const id = rowId(point.item);
      const isSelected = selected === id;
      const bg = isSelected ? selectedBg : defaultBg;
      const fg = isSelected ? selectedFg : defaultFg;
      const ring = isSelected ? '3px solid var(--footer-fg)' : '2px solid var(--brand-navy)';
      const size = isSelected ? 36 : 30;
      const marker = L.marker([point.lat, point.lon], {
        title: `${point.index + 1}. ${placeName(point.item)}`,
        zIndexOffset: isSelected ? 400 : 0,
        icon: L.divIcon({
          className: cn('tp-map-marker', isSelected && 'is-selected'),
          html: `<span style="display:flex;width:${size}px;height:${size}px;align-items:center;justify-content:center;border-radius:9999px;background:${bg};color:${fg};border:${ring};font-size:13px;font-weight:700;box-shadow:var(--shadow-card);">${point.index + 1}</span>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      }).addTo(group);

      marker.bindTooltip(
        document.createTextNode(placeName(point.item)) as unknown as HTMLElement,
        { direction: 'top', offset: [0, -16] },
      );
      marker.on('click', () => onSelect(id));
    });

    const fit = () => {
      const el = container.current;
      if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return;
      instance.invalidateSize({ animate: false });
      if (points.length === 1) {
        instance.setView([points[0].lat, points[0].lon], 15, { animate: false });
      } else if (points.length > 1) {
        instance.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lon])), {
          padding: [48, 48],
          maxZoom: 15,
          animate: false,
        });
      }
    };

    fitRef.current = fit;
    if (visible) {
      fit();
      const rafId = requestAnimationFrame(fit);
      return () => cancelAnimationFrame(rafId);
    }
    return undefined;
  }, [items, legs, selected, visible]);

  useEffect(() => {
    if (!visible) return;
    const rafId = requestAnimationFrame(() => fitRef.current?.());
    const t1 = window.setTimeout(() => fitRef.current?.(), 240);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
    };
  }, [visible, layoutKey]);

  const totalDistanceMeters = legs.reduce(
    (sum, leg) => sum + (leg.distance_m != null ? Number(leg.distance_m) : 0),
    0,
  );
  const hasDistance = legs.some(leg => leg.distance_m != null);
  const knownDurationLegs = legs.filter(leg => leg.duration_seconds != null);
  const totalDurationSeconds = knownDurationLegs.reduce(
    (sum, leg) => sum + Number(leg.duration_seconds),
    0,
  );
  const hasDuration = knownDurationLegs.length > 0;
  const partialDuration =
    hasDuration &&
    legs.some(leg => leg.duration_seconds == null && leg.mode !== 'SELF_MANAGED');
  const durationLabel = hasDuration
    ? formatDurationShort(Math.round(totalDurationSeconds / 60), locale)
    : null;

  return (
    <div className="relative isolate h-full min-h-[380px] w-full overflow-hidden rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] lg:rounded-none lg:border-0 lg:border-l">
      <div
        ref={container}
        className="h-full min-h-[380px] w-full"
        aria-label={text('Bản đồ lịch trình tương tác', 'Interactive itinerary map')}
      />

      {!points.length && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="flex max-w-[260px] flex-col items-center gap-2 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-4 text-center shadow-[var(--shadow-card)]">
            <Icon name="map" size={28} className="text-[var(--color-text-secondary)]" />
            <strong className="text-[14px] text-[var(--color-heading)]">
              {text('Chưa có tọa độ trên bản đồ', 'No coordinates on map yet')}
            </strong>
            <span className="text-[12px] text-[var(--color-text-secondary)]">
              {text(
                'Thêm địa điểm có vị trí để xem tuyến và ghim thứ tự.',
                'Add places with coordinates to preview pins and route order.',
              )}
            </span>
          </div>
        </div>
      )}

      {/* Top-left compact route summary */}
      <div className="pointer-events-none absolute left-3 top-3 z-[var(--z-table-sticky)] flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-1.5 text-[12px] font-semibold text-[var(--color-heading)] shadow-[var(--shadow-card)]">
        <Icon name="route" size={14} className="text-[var(--color-link)]" />
        <span data-testid="trip-map-summary">
          {text(`Ngày ${dayNumber} · ${items.length} điểm`, `Day ${dayNumber} · ${items.length} stops`)}
          {hasDistance && totalDistanceMeters > 0
            ? ` · ${(totalDistanceMeters / 1000).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 })} km`
            : ''}
          {durationLabel
            ? ` · ${partialDuration ? '~' : ''}${durationLabel}${partialDuration ? text(' (một phần)', ' (partial)') : ''}`
            : ''}
        </span>
      </div>

      {/* Top-right expand & zoom controls */}
      <div className="absolute right-3 top-3 z-[var(--z-table-sticky)] flex items-center gap-1.5">
        {onToggleExpand && (
          <Button
            variant="outline"
            size="sm"
            className="bg-[var(--color-surface)]/95"
            aria-expanded={expanded}
            aria-label={
              expanded
                ? text('Thu nhỏ khung bản đồ', 'Collapse map panel')
                : text('Phóng to khung bản đồ', 'Expand map panel')
            }
            onClick={onToggleExpand}
          >
            <Icon name={expanded ? 'arrow' : 'arrowLeft'} size={14} />
            <span className="hidden sm:inline">
              {expanded ? text('Thu nhỏ', 'Shrink') : text('Mở rộng', 'Expand')}
            </span>
          </Button>
        )}
        {points.length > 0 && (
          <div
            role="group"
            aria-label={text('Điều khiển thu phóng bản đồ', 'Map zoom controls')}
            className="flex overflow-hidden rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)]/95 shadow-[var(--shadow-card)]"
          >
            <Button
              variant="subtle"
              size="sm"
              className="rounded-none px-2.5"
              aria-label={text('Phóng to bản đồ', 'Zoom in')}
              onClick={() => map.current?.zoomIn()}
            >
              +
            </Button>
            <Button
              variant="subtle"
              size="sm"
              className="rounded-none border-l border-[var(--color-border)] px-2.5"
              aria-label={text('Thu nhỏ bản đồ', 'Zoom out')}
              onClick={() => map.current?.zoomOut()}
            >
              −
            </Button>
          </div>
        )}
      </div>

      {(tilesFailed || (items.length > 0 && items.length - points.length > 0)) && (
        <div
          role="status"
          className="absolute bottom-3 left-3 z-[var(--z-table-sticky)] flex items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-1.5 text-[12px] text-[var(--color-text-secondary)] shadow-[var(--shadow-card)]"
        >
          {tilesFailed ? (
            <>
              <span>
                {text(
                  'Không tải được nền bản đồ. Các ghim đã lưu vẫn hiển thị.',
                  'Map tiles failed to load. Saved pins remain visible.',
                )}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setTilesFailed(false);
                  if (map.current) attachTileProvider(map.current, 0);
                }}
              >
                {text('Thử lại', 'Retry')}
              </Button>
            </>
          ) : (
            <span>
              {text(
                `${items.length - points.length} địa điểm chưa có tọa độ.`,
                `${items.length - points.length} stop(s) missing coordinates.`,
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
