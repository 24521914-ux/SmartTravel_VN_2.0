import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { PlaceCard } from '../../shared/patterns/PlaceCard';
import { Button, Card, EmptyState, ErrorState, Icon, Input, Skeleton } from '../../shared/ui';
import { Pagination } from '../../shared/ui/Pagination';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { InteractiveMap, validCoordinates, type MapPoint } from './InteractiveMap';
import { searchAddress, type GeocodedPlace } from './geocoding';
import {
  filterPlacesLocally,
  hydratePlacesWithOpenData,
  isLegacySeededDemoPlace,
  isSyntheticFixtureSuite,
  isTestPlaceRecord,
  loadOpenDataPlaces,
  mergeCatalogWithOpenData,
} from './osmCatalog';
import {
  cachedFirstPlacesPage,
  cachedTaxonomy,
  dedupePlacesById,
  fetchAllRemainingPlaces,
  getCachedMergedCatalog,
  setCachedMergedCatalog,
} from './catalogCache';

export interface MapPanelProps {
  travel: TravelClient;
  busy?: boolean;
}

const PAGE_SIZE = 10;
const idOf = (place: Resource) => String(place.place_id ?? place.id);

export function MapPanel({ travel, busy = false }: MapPanelProps) {
  const { locale, text } = useAppPreferences();
  const [places, setPlaces] = useState<Resource[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [candidates, setCandidates] = useState<GeocodedPlace[]>([]);
  const [external, setExternal] = useState<GeocodedPlace | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupMessage, setLookupMessage] = useState('');
  const masterPlaces = useRef<Resource[] | null>(null);
  const generation = useRef(0);
  const lookupGeneration = useRef(0);

  const addressOf = (place: Resource) =>
    !place.address || place.address === place.name
      ? text('Địa chỉ chi tiết chưa được cập nhật', 'Detailed address not updated')
      : String(place.address);

  const badgeLabelFor = (place: Resource): string => {
    const rawPrice = place.price_min ?? place.price_max;
    if (rawPrice !== null && rawPrice !== undefined && rawPrice !== '' && Number.isFinite(Number(rawPrice))) {
      const price = Number(rawPrice);
      if (price === 0) return text('Miễn phí', 'Free');
      if (price >= 1000) return `${Math.round(price / 1000)}k`;
      return `${price}đ`;
    }
    const name = String((locale === 'en' ? place.name_en ?? place.name : place.name_vi ?? place.name) ?? '').trim();
    if (!name) return text('Điểm đến', 'Place');
    return name.length > 14 ? `${name.slice(0, 12).trimEnd()}…` : name;
  };

  async function loadPlaces(search = '', nextCursor?: string) {
    const request = ++generation.current;
    setLoading(true);
    setError('');
    if (!nextCursor) {
      lookupGeneration.current++;
      setLookupBusy(false);
      setExternal(null);
      setCandidates([]);
      setLookupMessage('');
      setCurrentPage(1);
    }
    try {
      if (!nextCursor && !search && masterPlaces.current) {
        const filtered = filterPlacesLocally(masterPlaces.current, { query: search });
        if (request !== generation.current) return;
        setPlaces(filtered);
        setSelectedId(filtered[0] ? idOf(filtered[0]) : '');
        setCursor(null);
        setAppliedQuery(search);
        return;
      }

      if (!nextCursor && !search) {
        const cached = getCachedMergedCatalog(travel);
        if (cached) {
          masterPlaces.current = cached.places;
          const filtered = filterPlacesLocally(cached.places, { query: search });
          if (request !== generation.current) return;
          setPlaces(filtered);
          setSelectedId(filtered[0] ? idOf(filtered[0]) : '');
          setCursor(null);
          setAppliedQuery(search);
          return;
        }
      }

      const [openData, firstPage] = await Promise.all([
        nextCursor ? Promise.resolve([] as Resource[]) : loadOpenDataPlaces(),
        !nextCursor && !search
          ? cachedFirstPlacesPage(travel, 12)
          : travel.places(search, { cursor: nextCursor, limit: 20 }),
      ]);
      if (request !== generation.current) return;

      const isSyntheticTest = firstPage.items.some(isSyntheticFixtureSuite);
      if (!nextCursor && !search && openData.length && !isSyntheticTest) {
        const cleanFirst = dedupePlacesById(firstPage.items).filter(cp => !isTestPlaceRecord(cp));
        const hasNonDemo = cleanFirst.some(cp => !isLegacySeededDemoPlace(cp));
        const initialSubset = hasNonDemo ? cleanFirst.filter(cp => !isLegacySeededDemoPlace(cp)) : cleanFirst;
        const initialHydrated = hydratePlacesWithOpenData(initialSubset, openData);

        if (!firstPage.next_cursor) {
          const merged = mergeCatalogWithOpenData({
            catalogPlaces: cleanFirst,
            openDataPlaces: openData,
            categories: [],
            geographicUnits: [],
          }).places;
          masterPlaces.current = merged;
          setPlaces(merged);
          setSelectedId(merged[0] ? idOf(merged[0]) : '');
          setCursor(null);
          setAppliedQuery('');
          return;
        }

        if (initialHydrated.length > 0) {
          setPlaces(initialHydrated);
          setSelectedId(prev => (prev && initialHydrated.some(p => idOf(p) === prev) ? prev : idOf(initialHydrated[0])));
          setCursor(null);
          setAppliedQuery('');
          setLoading(false);

          void Promise.all([
            fetchAllRemainingPlaces(travel, firstPage as Page),
            cachedTaxonomy(travel, 'categories').catch(() => [] as Resource[]),
            cachedTaxonomy(travel, 'geographic-units').catch(() => [] as Resource[]),
            cachedTaxonomy(travel, 'destinations').catch(() => [] as Resource[]),
          ])
            .then(([allDb, cats, geos, dests]) => {
              if (request !== generation.current) return;
              const merged = mergeCatalogWithOpenData({
                catalogPlaces: allDb,
                openDataPlaces: openData,
                categories: cats,
                geographicUnits: geos,
                destinations: dests,
              });
              masterPlaces.current = merged.places;
              setCachedMergedCatalog(travel, merged);
              setPlaces(merged.places);
              setSelectedId(prev => {
                if (prev && merged.places.some(p => idOf(p) === prev)) return prev;
                return merged.places[0] ? idOf(merged.places[0]) : '';
              });
            })
            .catch(() => {
              // Keep initial map points if background load fails
            });
          return;
        }

        const [allDb, cats, geos, dests] = await Promise.all([
          fetchAllRemainingPlaces(travel, firstPage as Page),
          cachedTaxonomy(travel, 'categories').catch(() => [] as Resource[]),
          cachedTaxonomy(travel, 'geographic-units').catch(() => [] as Resource[]),
          cachedTaxonomy(travel, 'destinations').catch(() => [] as Resource[]),
        ]);
        if (request !== generation.current) return;
        const merged = mergeCatalogWithOpenData({
          catalogPlaces: allDb,
          openDataPlaces: openData,
          categories: cats,
          geographicUnits: geos,
          destinations: dests,
        });
        masterPlaces.current = merged.places;
        setCachedMergedCatalog(travel, merged);
        setPlaces(merged.places);
        setSelectedId(merged.places[0] ? idOf(merged.places[0]) : '');
        setCursor(null);
        setAppliedQuery('');
        return;
      }

      const cachedOpenData = openData.length ? openData : await loadOpenDataPlaces();
      if (request !== generation.current) return;
      const hydratedItems = hydratePlacesWithOpenData(firstPage.items, cachedOpenData);
      setPlaces(previous =>
        nextCursor ? [...previous, ...hydratedItems.filter(row => !previous.some(p => idOf(p) === idOf(row)))] : hydratedItems,
      );
      if (!nextCursor) setSelectedId(hydratedItems[0] ? idOf(hydratedItems[0]) : '');
      setCursor(firstPage.next_cursor ?? null);
      setAppliedQuery(search);
    } catch (err) {
      if (request === generation.current) setError((err as Error).message);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }

  useEffect(() => {
    void loadPlaces();
    return () => {
      generation.current++;
      lookupGeneration.current++;
    };
  }, [travel]);

  async function lookup() {
    const request = ++lookupGeneration.current;
    setLookupBusy(true);
    setLookupMessage('');
    setCandidates([]);
    try {
      const items = await searchAddress(query);
      if (request !== lookupGeneration.current) return;
      setCandidates(items);
      if (!items.length) {
        setLookupMessage(
          text(
            'Không tìm thấy địa chỉ tại Việt Nam. Thử thêm tỉnh/thành.',
            'No matching address found in Vietnam. Try adding the province/city.',
          ),
        );
      }
    } catch (err) {
      if (request === lookupGeneration.current) setLookupMessage((err as Error).message);
    } finally {
      if (request === lookupGeneration.current) setLookupBusy(false);
    }
  }

  const points = useMemo<MapPoint[]>(
    () =>
      places
        .filter(p => validCoordinates(p.latitude, p.longitude))
        .map(p => ({
          id: idOf(p),
          name: String((locale === 'en' ? p.name_en ?? p.name : p.name_vi ?? p.name) ?? text('Địa điểm', 'Place')),
          address: addressOf(p),
          latitude: Number(p.latitude),
          longitude: Number(p.longitude),
          badgeLabel: badgeLabelFor(p),
        })),
    [places, locale],
  );

  const totalPages = Math.max(1, Math.ceil(places.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedPlaces = useMemo(
    () => places.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [places, safePage],
  );

  const selected = places.find(p => idOf(p) === selectedId);
  const active = external
    ? { ...external, badgeLabel: external.name.length > 14 ? `${external.name.slice(0, 12)}…` : external.name }
    : points.find(p => p.id === selectedId);
  const mapPoints = useMemo(
    () =>
      external
        ? [...points, { ...external, badgeLabel: external.name.length > 14 ? `${external.name.slice(0, 12)}…` : external.name }]
        : points,
    [points, external],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void loadPlaces(query.trim());
  };

  const handleMarkerSelect = (id: string) => {
    if (external?.id === id) return;
    setExternal(null);
    setSelectedId(id);
    const idx = places.findIndex(p => idOf(p) === id);
    if (idx >= 0) {
      setCurrentPage(Math.floor(idx / PAGE_SIZE) + 1);
    }
  };

  const selectPlaceFromList = (pid: string, switchToMapOnMobile = false) => {
    setExternal(null);
    setSelectedId(pid);
    if (switchToMapOnMobile) setMobileView('map');
  };

  return (
    <div data-ui-v2 className="map-view-layout flex min-h-[calc(100dvh-64px)] flex-col bg-[var(--color-background)] lg:min-h-[calc(100dvh-80px)]">
      {/* Compact Top Search Header */}
      <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="m-0 text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-[var(--color-heading)]">
              {text('Bản đồ', 'Map')}
            </h1>
            <span className="text-[13px] font-medium tabular-nums text-[var(--color-text-secondary)]" aria-live="polite">
              {places.length} {text('địa điểm', 'places')}
            </span>
          </div>

          <form className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:flex-1 lg:max-w-[720px]" onSubmit={submit}>
            <div className="min-w-[200px] flex-1">
              <Input
                type="search"
                aria-label={text('Tìm tên địa điểm hoặc địa chỉ', 'Search place name or address')}
                placeholder={text('Tên địa điểm hoặc địa chỉ, ví dụ: Cầu Rồng, Đà Nẵng', 'Place name or address, e.g. Dragon Bridge')}
                value={query}
                maxLength={1024}
                onChange={e => {
                  setQuery(e.target.value);
                  lookupGeneration.current++;
                  setLookupBusy(false);
                  setCandidates([]);
                  setLookupMessage('');
                }}
              />
            </div>
            <Button
              variant="outline"
              size="md"
              type="button"
              disabled={lookupBusy || busy || loading || query.trim().length < 3}
              onClick={() => void lookup()}
            >
              {text('Tra địa chỉ trên bản đồ', 'Lookup address')}
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              icon="search"
              disabled={loading || busy}
              aria-label={text('Tìm', 'Search')}
            >
              {text('Tìm', 'Search')}
            </Button>
          </form>

          {/* Mobile view switcher */}
          <div className="flex w-full items-center gap-2 lg:hidden" role="group" aria-label={text('Chế độ xem', 'View mode')}>
            <Button
              variant={mobileView === 'list' ? 'secondary' : 'outline'}
              size="sm"
              icon="layers"
              aria-pressed={mobileView === 'list'}
              onClick={() => setMobileView('list')}
              className="flex-1"
            >
              {text('Danh sách', 'List')}
            </Button>
            <Button
              variant={mobileView === 'map' ? 'secondary' : 'outline'}
              size="sm"
              icon="map"
              aria-pressed={mobileView === 'map'}
              onClick={() => setMobileView('map')}
              className="flex-1"
            >
              {text('Bản đồ', 'Map')}
            </Button>
          </div>
        </div>
      </header>

      {/* Alerts & Photon opt-in results */}
      {(error || lookupBusy || lookupMessage || candidates.length > 0) && (
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-4 pt-4 sm:px-6">
          {error && <ErrorState message={error} onRetry={() => void loadPlaces(appliedQuery)} />}
          {lookupBusy && (
            <p className="m-0 text-[14px] text-[var(--color-text-secondary)]" role="status">
              {text('Đang tra địa chỉ…', 'Looking up address…')}
            </p>
          )}
          {lookupMessage && (
            <p className="m-0 text-[14px] text-[var(--color-text-secondary)]" role="status">
              {lookupMessage}
            </p>
          )}
          {candidates.length > 0 && (
            <Card
              kind="panel"
              role="region"
              aria-label={text('Kết quả tra cứu địa chỉ', 'Address lookup results')}
              className="flex flex-col gap-3 p-4"
            >
              <div>
                <strong className="text-[15px] text-[var(--color-heading)]">
                  {text('Kết quả tra cứu trên bản đồ', 'Map lookup results')}
                </strong>
                <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                  {text(
                    'Chọn kết quả để xem ghim. Các kết quả này chưa được lưu vào danh sách địa điểm.',
                    'Choose a result to preview the pin. These results are not saved to the catalog.',
                  )}
                </p>
              </div>
              <div className="location-candidates flex max-h-[220px] flex-col gap-2 overflow-y-auto">
                {candidates.map(item => (
                  <Button
                    key={item.id}
                    variant="outline"
                    size="md"
                    className="h-auto justify-start py-2.5 text-left"
                    onClick={() => {
                      setExternal(item);
                      setMobileView('map');
                    }}
                  >
                    <div className="flex flex-col items-start">
                      <strong className="text-[14px] font-semibold text-[var(--color-heading)]">{item.name}</strong>
                      <span className="text-[13px] font-normal text-[var(--color-text-secondary)]">{item.address}</span>
                    </div>
                  </Button>
                ))}
              </div>
              <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                {text('Dữ liệu', 'Data')} ©{' '}
                <a className="text-[var(--color-link)] underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                  OpenStreetMap
                </a>{' '}
                · {text('Tra cứu bởi', 'Geocoding by')}{' '}
                <a className="text-[var(--color-link)] underline" href="https://photon.komoot.io" target="_blank" rel="noreferrer">
                  Photon
                </a>
              </p>
            </Card>
          )}
        </div>
      )}

      {/* Split Workspace: 1-col compact PlaceCard list + Sticky Full-Height Map */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[460px_minmax(0,1fr)] lg:items-start">
        <div
          className={`flex flex-col gap-3 px-4 py-4 sm:px-6 lg:px-5 ${mobileView === 'map' ? 'hidden lg:flex' : 'flex'}`}
          aria-label={text('Danh sách địa điểm trên bản đồ', 'Map places list')}
          aria-busy={loading}
        >
          {loading && places.length === 0 ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2, 3].map(n => (
                <Skeleton key={n} className="h-[116px] w-full rounded-[20px]" />
              ))}
            </div>
          ) : !places.length && !loading && !error ? (
            <EmptyState
              variant="compact"
              icon="compass"
              title={text('Chưa tìm thấy địa điểm', 'No places found')}
              description={text(
                'Bạn có thể thử từ khóa khác hoặc bấm “Tra địa chỉ trên bản đồ”.',
                'Try another keyword or use “Lookup address”.',
              )}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {pagedPlaces.map(p => {
                const pid = idOf(p);
                const isSelected = !external && pid === selectedId;
                return (
                  <PlaceCard
                    key={pid}
                    place={p}
                    variant="compact"
                    selected={isSelected}
                    className="map-place"
                    onSelect={() => selectPlaceFromList(pid, true)}
                    footerSlot={
                      <Button
                        variant="subtle"
                        size="sm"
                        icon="pin"
                        onClick={e => {
                          e.stopPropagation();
                          selectPlaceFromList(pid, true);
                        }}
                      >
                        {text('Xem vị trí', 'Locate')}
                      </Button>
                    }
                  />
                );
              })}
            </div>
          )}

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            ariaLabel={text('Phân trang bản đồ', 'Map pagination')}
            className="pt-2"
          />

          {cursor && (
            <div className="flex justify-center pt-1">
              <Button
                variant="outline"
                size="md"
                disabled={loading || busy}
                onClick={() => void loadPlaces(appliedQuery, cursor)}
              >
                {text('Xem thêm địa điểm', 'Load more places')}
              </Button>
            </div>
          )}
        </div>

        <section
          className={`map-preview flex flex-col border-[var(--color-border)] bg-[var(--color-surface)] lg:sticky lg:top-[80px] lg:h-[calc(100vh-80px)] lg:border-l ${mobileView === 'list' ? 'hidden lg:flex' : 'flex'}`}
          aria-label={text('Vị trí địa điểm', 'Place location')}
        >
          <div className="min-h-[440px] flex-1 lg:min-h-0">
            <InteractiveMap
              points={mapPoints}
              selectedId={active?.id}
              zoomPosition="topright"
              markerStyle="pill"
              enableClustering={true}
              onSelect={handleMarkerSelect}
              className="h-full rounded-none border-0"
            />
          </div>

          <div className="map-preview-header flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <h2 className="m-0 truncate text-[16px] leading-[22px] font-bold text-[var(--color-heading)]">
                {active || selected
                  ? text(
                      `Vị trí: ${active?.name ?? String(selected?.name ?? '')}`,
                      `Location: ${active?.name ?? String(selected?.name ?? '')}`,
                    )
                  : text('Bản đồ Việt Nam', 'Vietnam Map')}
              </h2>
              {active && (
                <>
                  <p className="m-0 truncate text-[13px] text-[var(--color-text-secondary)]">{active.address}</p>
                  <p className="m-0 text-[12px] tabular-nums text-[var(--color-text-secondary)]">
                    {text('Vĩ độ', 'Lat')} {active.latitude.toFixed(6)} · {text('Kinh độ', 'Lon')} {active.longitude.toFixed(6)}
                  </p>
                </>
              )}
              {!active && selected && (
                <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                  {text(
                    'Địa điểm chưa có tọa độ hợp lệ. Quản trị viên cần cập nhật vị trí.',
                    'This place does not have valid coordinates yet.',
                  )}
                </p>
              )}
            </div>
            {active && (
              <a
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 text-[13px] font-semibold text-[var(--color-link)] no-underline transition-colors hover:bg-[var(--selection-bg)]"
                href={`https://www.openstreetmap.org/?mlat=${active.latitude}&mlon=${active.longitude}#map=16/${active.latitude}/${active.longitude}`}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name="map" size={15} />
                <span>{text('Mở OpenStreetMap ↗', 'OpenStreetMap ↗')}</span>
              </a>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
