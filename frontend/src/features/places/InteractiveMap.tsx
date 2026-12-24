import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../../shared/lib/cn';
import { Button } from '../../shared/ui';

export interface MapPoint {
  id: string;
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  badgeLabel?: string;
}

export function validCoordinates(latitude: unknown, longitude: unknown) {
  return (
    latitude !== null &&
    latitude !== undefined &&
    latitude !== '' &&
    longitude !== null &&
    longitude !== undefined &&
    longitude !== '' &&
    Number.isFinite(Number(latitude)) &&
    Math.abs(Number(latitude)) <= 90 &&
    Number.isFinite(Number(longitude)) &&
    Math.abs(Number(longitude)) <= 180
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function InteractiveMap({
  points,
  selectedId,
  onSelect,
  onMove,
  zoomPosition = 'topleft',
  markerStyle = 'dot',
  enableClustering,
  className,
}: {
  points: MapPoint[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onMove?: (latitude: number, longitude: number) => void;
  zoomPosition?: 'topleft' | 'topright';
  markerStyle?: 'dot' | 'pill';
  enableClustering?: boolean;
  className?: string;
}) {
  const { text } = useAppPreferences();
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const callbacks = useRef({ onSelect, onMove });
  callbacks.current = { onSelect, onMove };
  const [tileError, setTileError] = useState(false);

  const shouldCluster = enableClustering ?? (!onMove && points.length > 1);

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, {
      scrollWheelZoom: false,
      fadeAnimation: false,
      zoomControl: false,
    }).setView([16, 107], 5);
    L.control.zoom({ position: zoomPosition }).addTo(instance);
    map.current = instance;

    // Stadia explicitly supports keyless localhost development; production can configure its own provider.
    const localDevelopment = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    const customTiles = import.meta.env.VITE_MAP_TILE_URL;
    const defaultTiles = localDevelopment
      ? 'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}.png'
      : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
    const defaultAttribution =
      localDevelopment && !customTiles
        ? '&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> ' + osmAttribution
        : osmAttribution;
    const layer = L.tileLayer(customTiles || defaultTiles, {
      maxZoom: 19,
      attribution: import.meta.env.VITE_MAP_ATTRIBUTION || defaultAttribution,
    }).addTo(instance);
    tiles.current = layer;
    layer.on('tileerror', () => setTileError(true));
    instance.on('click', event => callbacks.current.onMove?.(event.latlng.lat, event.latlng.lng));
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      tiles.current = null;
    };
  }, [zoomPosition]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;

    const validPoints = points.filter(p => validCoordinates(p.latitude, p.longitude));
    const clusterGroup = shouldCluster
      ? new MarkerClusterGroup({
          showCoverageOnHover: false,
          maxClusterRadius: 48,
          spiderfyOnMaxZoom: true,
          iconCreateFunction(cluster) {
            return L.divIcon({
              html: `<div class="st-marker-cluster">${cluster.getChildCount()}</div>`,
              className: 'st-marker-cluster-wrapper',
              iconSize: L.point(38, 38),
            });
          },
        })
      : null;

    const layerGroup: L.LayerGroup = (clusterGroup ?? L.layerGroup()) as L.LayerGroup;
    layerGroup.addTo(instance);

    let selectedMarker: L.Marker | null = null;
    let selectedLatLng: [number, number] | null = null;

    for (const point of validPoints) {
      const selected = point.id === selectedId;
      const icon =
        markerStyle === 'pill'
          ? L.divIcon({
              className: 'travel-map-marker travel-map-marker-pill',
              html: `<span class="map-pill-badge ${selected ? 'is-selected' : ''}">${escapeHtml(point.badgeLabel || point.name.slice(0, 12))}</span>`,
              iconSize: undefined,
              iconAnchor: [28, 14],
              popupAnchor: [0, -16],
            })
          : L.divIcon({
              className: 'travel-map-marker',
              html: `<span class="${selected ? 'is-selected' : ''}"></span>`,
              iconSize: [30, 30],
              iconAnchor: [15, 15],
            });
      const marker = L.marker([point.latitude, point.longitude], { icon, title: point.name, keyboard: true });
      const popup = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = point.name;
      popup.append(title);
      if (point.address) {
        const address = document.createElement('p');
        address.textContent = point.address;
        popup.append(address);
      }
      marker.bindPopup(popup).on('click', () => callbacks.current.onSelect?.(point.id));
      layerGroup.addLayer(marker);

      if (selected) {
        selectedMarker = marker;
        selectedLatLng = [point.latitude, point.longitude];
      }
    }

    if (selectedMarker && selectedLatLng) {
      if (clusterGroup) {
        clusterGroup.zoomToShowLayer(selectedMarker, () => {
          selectedMarker?.openPopup();
        });
      } else {
        instance.setView(selectedLatLng, 16);
        selectedMarker.openPopup();
      }
    } else if (validPoints.length > 1) {
      const bounds = L.latLngBounds(validPoints.map(p => [p.latitude, p.longitude] as [number, number]));
      if (bounds.isValid()) {
        instance.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
      }
    }

    return () => {
      layerGroup.remove();
    };
  }, [points, selectedId, markerStyle, shouldCluster]);

  return (
    <div className={cn('interactive-map-shell', className)}>
      <div
        ref={element}
        className="interactive-map"
        role="region"
        aria-label={text('Bản đồ địa điểm tương tác', 'Interactive destination map')}
      />
      {tileError && (
        <div className="map-tile-error" role="status">
          <span>
            {text(
              'Không tải được nền bản đồ. Kiểm tra kết nối hoặc mở bản đồ ngoài.',
              'Could not load map tiles. Check your connection or open the external map.',
            )}
          </span>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setTileError(false);
              tiles.current?.redraw();
            }}
          >
            {text('Thử lại', 'Retry')}
          </Button>
        </div>
      )}
    </div>
  );
}
