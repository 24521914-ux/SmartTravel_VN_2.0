import { RevealOnScroll } from '../../shared/motion/RevealOnScroll';
import { CommunityStories } from './CinematicSections';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PlaceCard } from '../../shared/patterns/PlaceCard';
import { PlaceDetailPage } from './PlaceDetailPage';
import { Button, EmptyState, ErrorState, Icon, Skeleton } from '../../shared/ui';
import type { TravelClient, Resource, Page } from '../../shared/api';
import { useToast } from '../../app/providers/ToastProvider';
import { useAuth } from '../../app/providers/AuthProvider';
import { DestinationFilters } from './DestinationFilters';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import {
  filterPlacesLocally,
  hydratePlaceWithOpenData,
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
import { fetchPublicPreview, readPublicPreview, writePublicPreview, type PublicPreview } from './publicPreview';

export interface ExploreSectionProps {
  travel: TravelClient;
  onNavigateToTrip?: (place?: Resource) => void;
  onNavigate?: (section: string) => void;
  busy?: boolean;
}

interface FeaturedSpot {
  id: string;
  query: string;
  matchKeywords: string[];
  image: string;
  altVi: string;
  altEn: string;
  labelVi: string;
  labelEn: string;
  regionVi: string;
  regionEn: string;
  summaryVi: string;
  summaryEn: string;
}

const FEATURED_SPOTS: FeaturedSpot[] = [
  {
    id: 'tam-coc',
    query: 'Ninh Bình',
    matchKeywords: ['tam cốc', 'tràng an', 'ninh bình'],
    image: '/images/editorial/ninh-binh.webp',
    altVi: 'Núi đá vôi và đồng lúa ven sông tại Tam Cốc, Ninh Bình',
    altEn: 'Limestone karsts and emerald rice fields along Tam Coc, Ninh Binh',
    labelVi: 'Tam Cốc – Non nước',
    labelEn: 'Tam Coc karst valley',
    regionVi: 'Ninh Bình',
    regionEn: 'Ninh Binh',
    summaryVi: 'Dãy núi đá vôi trùng điệp và dòng Ngô Đồng êm ả giữa thung lũng xanh.',
    summaryEn: 'Limestone peaks and the quiet Ngo Dong River through a green valley.',
  },
  {
    id: 'hoi-an',
    query: 'Hội An',
    matchKeywords: ['hội an'],
    image: '/images/editorial/hoi-an.webp',
    altVi: 'Thuyền và đèn lồng trên sông Thu Bồn tại Phố cổ Hội An',
    altEn: 'Lantern-lit boats along the Thu Bon River in Hoi An Old Town',
    labelVi: 'Phố cổ Hội An',
    labelEn: 'Hoi An Old Town',
    regionVi: 'Đà Nẵng',
    regionEn: 'Da Nang',
    summaryVi: 'Thuyền và đèn lồng soi bóng trên sông Thu Bồn khi trời tối.',
    summaryEn: 'Boats and lanterns reflected on the Thu Bon River after dark.',
  },
  {
    id: 'da-lat',
    query: 'Đà Lạt',
    matchKeywords: ['đà lạt', 'xuân hương', 'cầu đất'],
    image: '/images/editorial/da-lat.webp',
    altVi: 'Hồ Xuân Hương và đồi thông trong sương sớm tại Đà Lạt',
    altEn: 'Xuan Huong Lake and pine ridges in morning mist, Da Lat',
    labelVi: 'Hồ Xuân Hương',
    labelEn: 'Xuan Huong Lake',
    regionVi: 'Đà Lạt · Lâm Đồng',
    regionEn: 'Da Lat · Lam Dong',
    summaryVi: 'Hồ nước giữa trung tâm thành phố, bao quanh là phố dốc và hàng thông.',
    summaryEn: 'A lake in the city centre, ringed by hillside streets and pines.',
  },
  {
    id: 'hue',
    query: 'Huế',
    matchKeywords: ['đại nội', 'hoàng thành', 'kinh thành huế'],
    image: '/images/editorial/hue.webp',
    altVi: 'Cổng kiến trúc cổ trong Đại Nội Huế',
    altEn: 'Historic gate inside the Imperial City of Hue',
    labelVi: 'Đại Nội Huế',
    labelEn: 'Imperial City of Hue',
    regionVi: 'Huế',
    regionEn: 'Hue',
    summaryVi: 'Cổng thành và sân điện của kinh đô triều Nguyễn.',
    summaryEn: 'Gates and courtyards of the former Nguyen dynasty capital.',
  },
  {
    id: 'my-khe',
    query: 'Mỹ Khê',
    matchKeywords: ['mỹ khê'],
    image: '/images/editorial/da-nang.webp',
    altVi: 'Bãi cát dài và sóng biển tại Mỹ Khê, Đà Nẵng',
    altEn: 'Long sandy beach and surf at My Khe, Da Nang',
    labelVi: 'Bãi biển Mỹ Khê',
    labelEn: 'My Khe Beach',
    regionVi: 'Đà Nẵng',
    regionEn: 'Da Nang',
    summaryVi: 'Bãi cát dài sát trung tâm thành phố, hợp để đón bình minh.',
    summaryEn: 'A long city beach that suits an early sunrise.',
  },
];

const isFixture = (p: Resource) => /^(Integration\b|P0[0-9][\s_-]|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(String(p.name ?? ''));
const isTestCategory = (row: Resource) => /^(Integration\b|P0\d[\s_-]|synthetic\b|test\b)/i.test(String(row.name ?? ''));
const categoryIcon = (name: string) =>
  /cà phê/i.test(name)
    ? 'coffee'
    : /nhà hàng|ẩm thực|ăn/i.test(name)
      ? 'food'
      : /khách sạn|lưu trú/i.test(name)
        ? 'building'
        : /bảo tàng|văn hóa|di sản|danh lam/i.test(name)
          ? 'layers'
          : /thiên nhiên|sinh thái/i.test(name)
            ? 'leaf'
            : 'compass';

const EXPLORE_PAGE_STEP = 9;

interface MergedExploreCatalog {
  places: Resource[];
  categories: Resource[];
  geographicUnits: Resource[];
  destinations: Resource[];
}

export function ExploreSection({
  travel,
  onNavigateToTrip,
  onNavigate,
  busy = false,
}: ExploreSectionProps) {
  const { showToast } = useToast();
  const { isAuthenticated } = useAuth();
  const { locale, text } = useAppPreferences();
  const [places, setPlaces] = useState<Resource[]>([]);
  const [activeSpot, setActiveSpot] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [previewGeneratedAt, setPreviewGeneratedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedPlace, setSelectedPlace] = useState<Resource | null>(null);
  const [categories, setCategories] = useState<Resource[]>([]);
  const [category, setCategory] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const appliedFilters = useRef<Record<string, string>>({});
  const [destinationsList, setDestinationsList] = useState<Resource[]>([]);
  const [geographicUnits, setGeographicUnits] = useState<Resource[]>([]);
  const [visibleCount, setVisibleCount] = useState(EXPLORE_PAGE_STEP);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const masterCatalog = useRef<MergedExploreCatalog | null>(null);
  const openDataRef = useRef<Resource[]>([]);
  const requestId = useRef(0);
  const results = useRef<HTMLElement>(null);
  const savedScrollYRef = useRef(0);

  async function loadPlaces(searchQuery: string, categoryId: string, nextCursor?: string, forceRefresh = false) {
    const id = ++requestId.current;
    setLoading(true);
    setError(false);
    setPreviewGeneratedAt(null);
    setRefreshing(true);
    let usableInitialData = false;
    let apiReady = false;
    let previewTimestamp = 0;
    const isDefaultRequest = !searchQuery && !categoryId && !nextCursor && !Object.values(appliedFilters.current).some(Boolean);
    if (isDefaultRequest) {
      const displayPreview = (preview: PublicPreview | null) => {
        if (!preview || apiReady || id !== requestId.current || Date.parse(preview.generatedAt) <= previewTimestamp) return;
        previewTimestamp = Date.parse(preview.generatedAt);
        usableInitialData = true;
        setPreviewGeneratedAt(preview.generatedAt);
        setPlaces(preview.items);
        setCursor(null);
        setError(false);
        setLoading(false);
      };
      void readPublicPreview(locale).then(displayPreview);
      void fetchPublicPreview().then(preview => {
        displayPreview(preview);
        if (preview) void writePublicPreview({ ...preview, locale });
      });
    }
    try {
      const hasAppliedFilters = Boolean(
        searchQuery || categoryId || nextCursor || Object.values(appliedFilters.current).some(v => v !== ''),
      );
      const params = new URLSearchParams({ limit: '12' });
      if (searchQuery) params.set('q', searchQuery);
      if (categoryId) params.set('categoryId', categoryId);
      if (nextCursor) params.set('cursor', nextCursor);
      Object.entries(appliedFilters.current).forEach(([key, value]) => {
        if (value !== '') params.set(key, value);
      });

      if (!hasAppliedFilters) {
        if (!forceRefresh) {
          const cached = getCachedMergedCatalog(travel);
          if (cached) {
            apiReady = true;
            usableInitialData = true;
            masterCatalog.current = cached;
            setCategories(cached.categories);
            setDestinationsList(cached.destinations);
            setGeographicUnits(cached.geographicUnits);
            setPlaces(cached.places);
            setCursor(null);
            return;
          }
        }

        // Render the first API page independently of taxonomy and open-data loading.
        const firstPagePromise = cachedFirstPlacesPage(travel, 12, { force: forceRefresh }).then(page => {
          if (id !== requestId.current) return page;
          apiReady = true;
          setPreviewGeneratedAt(null);
          setRefreshing(false);
          usableInitialData = true;
          setPlaces(page.items);
          setCursor(page.next_cursor ?? null);
          setLoading(false);
          setError(false);
          return page;
        });
        const taxonomy = (kind: 'categories' | 'destinations' | 'geographic-units', update: (rows: Resource[]) => void) =>
          cachedTaxonomy(travel, kind, { force: forceRefresh }).then(rows => {
            if (id === requestId.current) update(rows);
            return rows;
          }).catch(() => [] as Resource[]);
        const [openData, firstPage, rawCats, rawDests, rawGeos] = await Promise.all([
          loadOpenDataPlaces(),
          firstPagePromise,
          taxonomy('categories', setCategories),
          taxonomy('destinations', setDestinationsList),
          taxonomy('geographic-units', setGeographicUnits),
        ]);
        if (id !== requestId.current) return;
        if (openData.length) openDataRef.current = openData;
        const isSyntheticTest = firstPage.items.some(isSyntheticFixtureSuite);
        if (openData.length && !isSyntheticTest) {
          const dedupedFirst = dedupePlacesById(firstPage.items);
          const cleanFirst = dedupedFirst.filter(cp => !isTestPlaceRecord(cp));
          const hasNonDemo = cleanFirst.some(cp => !isLegacySeededDemoPlace(cp));
          const initialSubset = hasNonDemo ? cleanFirst.filter(cp => !isLegacySeededDemoPlace(cp)) : cleanFirst;
          const hydratedInitial = hydratePlacesWithOpenData(initialSubset, openData);

          if (!firstPage.next_cursor) {
            const merged = mergeCatalogWithOpenData({
              catalogPlaces: dedupedFirst,
              openDataPlaces: openData,
              categories: rawCats,
              geographicUnits: rawGeos,
              destinations: rawDests,
            });
            masterCatalog.current = merged;
            setCachedMergedCatalog(travel, merged);
            setCategories(merged.categories);
            setDestinationsList(merged.destinations);
            setGeographicUnits(merged.geographicUnits);
            setPlaces(dedupePlacesById(merged.places));
            setCursor(null);
            return;
          }

          setCategories(rawCats);
          setDestinationsList(rawDests);
          setGeographicUnits(rawGeos);
          if (hydratedInitial.length > 0) {
            masterCatalog.current = null;
            setPlaces(hydratedInitial);
            setCursor(firstPage.next_cursor ?? null);
            setLoading(false);

            void fetchAllRemainingPlaces(travel, firstPage, { force: forceRefresh })
              .then(allDbPlaces => {
                if (id !== requestId.current) return;
                const merged = mergeCatalogWithOpenData({
                  catalogPlaces: allDbPlaces,
                  openDataPlaces: openData,
                  categories: rawCats,
                  geographicUnits: rawGeos,
                  destinations: rawDests,
                });
                masterCatalog.current = merged;
                setCachedMergedCatalog(travel, merged);
                setCategories(merged.categories);
                setDestinationsList(merged.destinations);
                setGeographicUnits(merged.geographicUnits);
                setPlaces(dedupePlacesById(merged.places));
                setCursor(null);
              })
              .catch(() => {
                // Keep initial subset usable if background hydration fails
              });
            return;
          }

          const allDbPlaces = await fetchAllRemainingPlaces(travel, firstPage, { force: forceRefresh });
          if (id !== requestId.current) return;
          const merged = mergeCatalogWithOpenData({
            catalogPlaces: allDbPlaces,
            openDataPlaces: openData,
            categories: rawCats,
            geographicUnits: rawGeos,
            destinations: rawDests,
          });
          masterCatalog.current = merged;
          setCachedMergedCatalog(travel, merged);
          setCategories(merged.categories);
          setDestinationsList(merged.destinations);
          setGeographicUnits(merged.geographicUnits);
          setPlaces(dedupePlacesById(merged.places));
          setCursor(null);
          return;
        }
        masterCatalog.current = null;
        setCategories(rawCats);
        setDestinationsList(rawDests);
        setGeographicUnits(rawGeos);
        setPlaces(firstPage.items);
        setCursor(firstPage.next_cursor ?? null);
        return;
      }

      const data = await travel.read<Page>('catalog', `/places?${params}`);
      if (id !== requestId.current) return;
      if (!nextCursor && masterCatalog.current && !data.items.some(isSyntheticFixtureSuite)) {
        const filtered = filterPlacesLocally(
          masterCatalog.current.places,
          { query: searchQuery, categoryId, filters: appliedFilters.current },
          masterCatalog.current.geographicUnits,
        );
        if (filtered.length > 0 || data.items.length === 0) {
          setPlaces(filtered);
          setCursor(null);
          return;
        }
      }
      const cachedOpenData = openDataRef.current.length ? openDataRef.current : await loadOpenDataPlaces();
      if (id !== requestId.current) return;
      if (cachedOpenData.length) openDataRef.current = cachedOpenData;
      const hydratedItems = hydratePlacesWithOpenData(data.items, cachedOpenData);
      setPlaces(old => {
        const next = nextCursor
          ? dedupePlacesById([...old, ...hydratedItems])
          : dedupePlacesById(hydratedItems);
        if (nextCursor && next.filter(p => !isFixture(p)).length <= old.filter(p => !isFixture(p)).length) {
          pendingFocusIndexRef.current = null;
        }
        return next;
      });
      setCursor(data.next_cursor ?? null);
    } catch {
      pendingFocusIndexRef.current = null;
      if (id === requestId.current && !usableInitialData) setError(true);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    void loadPlaces('', '');
    return () => {
      requestId.current++;
    };
  }, [travel]);

  useEffect(() => {
    let active = true;
    setFavoriteIds(new Set());
    setFavoritesLoaded(!isAuthenticated);
    if (isAuthenticated) {
      void travel
        .readAll('community', '/me/favorites')
        .then(data => {
          if (active) {
            setFavoriteIds(new Set(data.items.map(row => String(row.place_id ?? row.id))));
            setFavoritesLoaded(true);
          }
        })
        .catch(() => {
          if (active) showToast(text('Không thể tải danh sách yêu thích.', 'Could not load favorites.'), 'error');
        });
    }
    return () => {
      active = false;
    };
  }, [travel, isAuthenticated, selectedPlace]);

  function search(e: FormEvent) {
    e.preventDefault();
    setAppliedQuery(query.trim());
    pendingFocusIndexRef.current = null;
    setVisibleCount(EXPLORE_PAGE_STEP);
    appliedFilters.current = { ...filters };
    void loadPlaces(query.trim(), category, undefined, true);
    results.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function quickExplore(term: string) {
    const cleanTerm = term.trim();
    setQuery(cleanTerm);
    setAppliedQuery(cleanTerm);
    setCategory('');
    setFilters({});
    appliedFilters.current = {};
    pendingFocusIndexRef.current = null;
    setVisibleCount(EXPLORE_PAGE_STEP);
    void loadPlaces(cleanTerm, '', undefined, true);
    results.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function chooseCategory(id: string) {
    setCategory(id);
    pendingFocusIndexRef.current = null;
    setVisibleCount(EXPLORE_PAGE_STEP);
    void loadPlaces(appliedQuery, id, undefined, true);
  }

  function resetFilters() {
    setQuery('');
    setAppliedQuery('');
    setCategory('');
    setFilters({});
    appliedFilters.current = {};
    pendingFocusIndexRef.current = null;
    setVisibleCount(EXPLORE_PAGE_STEP);
    void loadPlaces('', '', undefined, true);
  }

  async function selectPlace(place: Resource) {
    savedScrollYRef.current = window.scrollY;
    if (place.source === 'geofabrik-osm') {
      setSelectedPlace(place);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    try {
      const detail = await travel.place(String(place.place_id ?? place.id));
      const detailImg = typeof detail.image_url === 'string' && detail.image_url.trim() ? detail.image_url : place.image_url;
      setSelectedPlace(
        hydratePlaceWithOpenData(
          {
            ...detail,
            image_url: detailImg,
            image_author: detail.image_author ?? place.image_author,
            image_license: detail.image_license ?? place.image_license,
            commons_url: detail.commons_url ?? place.commons_url,
          },
          openDataRef.current,
        ),
      );
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      showToast((err as Error).message || text('Không thể tải chi tiết địa điểm.', 'Could not load place details.'), 'error');
    }
  }

  function handleBackFromDetail() {
    const y = savedScrollYRef.current;
    setSelectedPlace(null);
    requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: 'instant' });
    });
  }

  async function favorite(place: Resource, next: boolean) {
    if (!isAuthenticated) {
      showToast(
        text('Vui lòng đăng nhập để lưu địa điểm yêu thích.', 'Please sign in to save favorite places.'),
        'info',
      );
      onNavigate?.('Tài khoản');
      throw new Error('Sign in required');
    }
    try {
      await travel.mutate(
        'community',
        `/me/favorites/${encodeURIComponent(String(place.place_id ?? place.id))}`,
        {},
        next ? 'PUT' : 'DELETE',
      );
      setFavoriteIds(previous => {
        const updated = new Set(previous);
        const id = String(place.place_id ?? place.id);
        if (next) updated.add(id);
        else updated.delete(id);
        return updated;
      });
      showToast(
        next ? text('Đã lưu địa điểm yêu thích.', 'Saved to favorites.') : text('Đã bỏ lưu địa điểm.', 'Removed from favorites.'),
        'success',
      );
    } catch {
      showToast(text('Chưa lưu được thay đổi. Vui lòng thử lại.', 'Could not save change. Please try again.'), 'error');
      throw new Error('Favorite update failed');
    }
  }

  useEffect(() => {
    if (selectedPlace) return;
    const targetIndex = pendingFocusIndexRef.current;
    if (targetIndex === null) return;
    const visibleNow = places.filter(p => !isFixture(p)).slice(0, visibleCount).length;
    if (visibleNow <= targetIndex) return;
    pendingFocusIndexRef.current = null;
    requestAnimationFrame(() => {
      const cards = gridRef.current?.querySelectorAll<HTMLElement>(':scope > article.place-card');
      cards?.[targetIndex]?.focus({ preventScroll: false });
    });
  }, [places, visibleCount, selectedPlace]);

  if (selectedPlace) {
    return (
      <PlaceDetailPage
        place={selectedPlace}
        travel={travel}
        onBack={handleBackFromDetail}
        onAddToTrip={onNavigateToTrip}
        busy={busy || loading}
      />
    );
  }

  const destinations = places.filter(p => !isFixture(p));
  const fixtures = places.filter(isFixture);
  const visible = destinations.slice(0, visibleCount);
  const cleanCategories = categories.filter(c => c.name && (c.category_id ?? c.id) && !isTestCategory(c));
  const cleanDestinations = destinationsList.filter(row => !isTestCategory(row));
  const cleanGeographicUnits = geographicUnits.filter(row => !isTestCategory(row));
  const provinceCount = cleanGeographicUnits.filter(u => u.level === 'PROVINCE').length;
  const canLoadMore = visibleCount < destinations.length || Boolean(cursor);

  function handleLoadMore() {
    const currentVisible = visible.length;
    const nextCount = visibleCount + EXPLORE_PAGE_STEP;
    pendingFocusIndexRef.current = currentVisible;
    setVisibleCount(nextCount);
    if (destinations.length < nextCount && cursor) {
      void loadPlaces(appliedQuery, category, cursor);
    }
  }

  function findMatchedPlace(spot: FeaturedSpot): Resource | null {
    const pool = masterCatalog.current?.places ?? destinations;
    return (
      pool.find(p => {
        const id = String(p.place_id ?? p.id ?? '');
        if (!id || isFixture(p)) return false;
        const haystack = `${p.name ?? ''} ${p.name_vi ?? ''} ${p.name_en ?? ''}`.toLocaleLowerCase('vi');
        return spot.matchKeywords.some(keyword => haystack.includes(keyword));
      }) ?? null
    );
  }

  function stepFeatured(delta: number) {
    setActiveSpot(prev => (prev + delta + FEATURED_SPOTS.length) % FEATURED_SPOTS.length);
  }

  function openFeaturedSpot(spot: FeaturedSpot) {
    const matched = findMatchedPlace(spot);
    if (matched) void selectPlace(matched);
    else quickExplore(spot.query);
  }

  return (
    <div data-ui-v2 className="explore-voyage flex min-h-full flex-col bg-[var(--color-background)]">
      <RevealOnScroll />

      {/* 1. HERO: headline + expanding destination gallery (Figma U01) with the search box in the first view */}
      <section
        aria-labelledby="journey-title"
        className="border-b border-[var(--color-border)] bg-gradient-to-b from-[var(--selection-bg)] via-[var(--color-background)] to-[var(--color-background)]"
      >
        <div className="st-container py-8 lg:py-10">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-10">
            <div className="flex flex-col gap-4">
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--color-link)]">
                {text('Khám phá Việt Nam · SmartTravel', 'Discover Vietnam · SmartTravel')}
              </span>
              <h1
                id="journey-title"
                className="m-0 text-[28px] leading-[36px] font-bold tracking-[-0.02em] text-[var(--color-heading)] sm:text-[44px] sm:leading-[54px] xl:text-[56px] xl:leading-[68px]"
              >
                <span className="ev-line-rise">
                  {text('Khám phá những miền\u00a0đất ', 'Discover places ')}
                  <em className="font-[family-name:var(--font-display)] font-semibold italic text-[var(--color-link)]">
                    {text('diệu kỳ', 'beyond ordinary')}
                  </em>
                </span>
              </h1>
              <p className="m-0 max-w-[56ch] text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
                {text(
                  'Tìm điểm đến theo tỉnh thành, ngân sách và sở thích, sau đó sắp xếp hành trình từng ngày ngay trên một không gian.',
                  'Search destinations by province, budget, and preferences, then organize your day-by-day itinerary in one workspace.',
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="outline" size="md" icon="route" onClick={() => onNavigateToTrip?.()}>
                  {text('Tạo lịch trình', 'Plan a trip')}
                </Button>
                <Button variant="subtle" size="md" icon="sparkle" onClick={() => onNavigate?.('Gợi ý')}>
                  {text('Xem gợi ý', 'Recommendations')}
                </Button>
              </div>
            </div>

            {/* Search comes right after the headline so it stays in the first view on phones */}
            <div className="rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)] sm:p-5 lg:col-span-2 lg:row-start-2">
              <DestinationFilters
                query={query}
                onQueryChange={setQuery}
                filters={filters}
                onFiltersChange={setFilters}
                destinations={cleanDestinations}
                geographicUnits={cleanGeographicUnits}
                appliedCount={
                  Object.values(appliedFilters.current).filter(Boolean).length +
                  Number(Boolean(appliedQuery)) +
                  Number(Boolean(category))
                }
                onSubmit={search}
                onReset={resetFilters}
                busy={busy || loading}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-start-1">
              <div
                role="group"
                aria-label={text('Điểm đến tiêu biểu', 'Featured destinations')}
                className="flex h-[240px] gap-2 sm:h-[300px] sm:gap-3 xl:h-[340px]"
              >
                {FEATURED_SPOTS.map((spot, idx) => {
                  const active = idx === activeSpot;
                  const label = locale === 'en' ? spot.labelEn : spot.labelVi;
                  return (
                    <div
                      key={`card-${spot.id}`}
                      role="button"
                      tabIndex={0}
                      data-active={active}
                      onClick={() => openFeaturedSpot(spot)}
                      onPointerEnter={e => {
                        if (e.pointerType === 'mouse') setActiveSpot(idx);
                      }}
                      onFocus={() => setActiveSpot(idx)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openFeaturedSpot(spot);
                        }
                      }}
                      aria-label={text(`Xem chi tiết ${label}`, `View ${label}`)}
                      className="st-hero-panel relative cursor-pointer overflow-hidden rounded-[16px] bg-[var(--color-surface-subtle)] shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[3px]"
                    >
                      <img
                        src={spot.image}
                        alt={locale === 'en' ? spot.altEn : spot.altVi}
                        width="640"
                        height="480"
                        loading={idx === 0 ? 'eager' : 'lazy'}
                        fetchPriority={idx === 0 ? 'high' : 'auto'}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      {active && (
                        <div className="animate-in fade-in-0 absolute inset-x-0 bottom-0 flex flex-col items-start gap-1.5 bg-gradient-to-t from-[var(--image-scrim)] via-[var(--image-scrim)] to-transparent p-4 pt-16 text-[var(--image-fg)] duration-200 sm:p-5 sm:pt-20">
                          <span className="inline-flex items-center gap-1.5 text-[12px] leading-[18px] font-semibold">
                            <Icon name="pin" size={13} />
                            {locale === 'en' ? spot.regionEn : spot.regionVi}
                          </span>
                          <strong className="text-[18px] leading-[26px] font-semibold sm:text-[20px] sm:leading-[28px]">
                            {label}
                          </strong>
                          <span className="hidden text-[14px] leading-[20px] sm:block">
                            {locale === 'en' ? spot.summaryEn : spot.summaryVi}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] leading-[20px] tabular-nums text-[var(--color-text-secondary)]" aria-live="polite">
                  <span className="font-semibold text-[var(--color-link)]">
                    {activeSpot + 1} / {FEATURED_SPOTS.length}
                  </span>{' '}
                  {locale === 'en' ? FEATURED_SPOTS[activeSpot].labelEn : FEATURED_SPOTS[activeSpot].labelVi}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    icon="arrowLeft"
                    aria-label={text('Điểm đến trước', 'Previous destination')}
                    onClick={() => stepFeatured(-1)}
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    icon="arrow"
                    aria-label={text('Điểm đến tiếp theo', 'Next destination')}
                    onClick={() => stepFeatured(1)}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. DESTINATION RESULTS + CATEGORY BAR + SWITCH TO MAP */}
      <section
        ref={results}
        id="diem-den"
        aria-labelledby="destinations-title"
        aria-busy={loading}
        className="st-container flex flex-col gap-5 py-8 lg:py-10"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2
              id="destinations-title"
              className="m-0 text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-[var(--color-heading)] sm:text-[28px] sm:leading-[36px]"
            >
              {text('Điểm đến nổi bật', 'Top destinations')}
            </h2>
            <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)] sm:text-[16px] sm:leading-[24px]">
              {appliedQuery
                ? text(`Kết quả khám phá cho “${appliedQuery}”`, `Showing results for “${appliedQuery}”`)
                : text(
                    'Chọn danh mục hoặc chuyển sang bản đồ để xem vị trí trực quan.',
                    'Choose a category or switch to map view to explore locations.',
                  )}
            </p>
          </div>
          <Button variant="outline" size="md" icon="map" onClick={() => onNavigate?.('Bản đồ')}>
            {text('Xem trên bản đồ', 'Map view')}
          </Button>
        </div>

        {categories.length > 0 && (
          <div className="flex flex-col gap-2">
            <div
              className="explore-categories -mx-1.5 flex items-center gap-2 overflow-x-auto p-1.5"
              aria-label={text('Lọc theo danh mục', 'Filter by category')}
            >
              <Button
                variant={!category ? 'secondary' : 'outline'}
                size="sm"
                icon="compass"
                aria-pressed={!category}
                onClick={() => chooseCategory('')}
                className="shrink-0 whitespace-nowrap"
              >
                {text('Tất cả', 'All')}
              </Button>
              {cleanCategories.map(c => {
                const id = String(c.category_id ?? c.id);
                const active = category === id;
                return (
                  <Button
                    key={id}
                    variant={active ? 'secondary' : 'outline'}
                    size="sm"
                    icon={categoryIcon(String(c.name))}
                    aria-pressed={active}
                    onClick={() => chooseCategory(id)}
                    className="shrink-0 whitespace-nowrap"
                  >
                    {String(locale === 'en' ? c.name_en ?? c.name : c.name_vi ?? c.name)}
                  </Button>
                );
              })}
            </div>
            {categories.some(isTestCategory) && (
              <details className="explore-category-fixtures text-[13px] text-[var(--color-text-secondary)]">
                <summary className="cursor-pointer py-1">
                  {text('Danh mục kiểm thử', 'Test categories')} ({categories.filter(isTestCategory).length})
                </summary>
                <div className="flex flex-wrap gap-2 p-1.5">
                  {categories
                    .filter(c => c.name && (c.category_id ?? c.id) && isTestCategory(c))
                    .map(c => {
                      const id = String(c.category_id ?? c.id);
                      return (
                        <Button
                          key={id}
                          variant={category === id ? 'secondary' : 'outline'}
                          size="sm"
                          aria-pressed={category === id}
                          onClick={() => chooseCategory(id)}
                        >
                          {String(c.name)}
                        </Button>
                      );
                    })}
                </div>
              </details>
            )}
          </div>
        )}

        {previewGeneratedAt && (
          <p
            role="status"
            className="ev-preview-status m-0 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-info-bg)] px-4 py-2.5 text-[14px] text-[var(--status-info-fg)]"
          >
            {text('Dữ liệu đã lưu', 'Saved places')} | {new Date(previewGeneratedAt).toLocaleString(locale === 'en' ? 'en-GB' : 'vi-VN')}
            {' | '}
            {refreshing
              ? text('Đang cập nhật dữ liệu...', 'Updating places...')
              : text('Chưa kết nối được máy chủ. Bạn vẫn có thể xem các địa điểm đã lưu.', 'Server unavailable. You can still browse saved places.')}
          </p>
        )}

        {error ? (
          <ErrorState onRetry={() => void loadPlaces(appliedQuery, category)} />
        ) : loading && !places.length ? (
          <div
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
            aria-label={text('Đang tải điểm đến', 'Loading destinations')}
          >
            {[0, 1, 2, 3, 4, 5].map(n => (
              <Skeleton key={n} className="h-[340px] w-full rounded-[20px]" />
            ))}
          </div>
        ) : (
          <>
            {visible.length > 0 && (
              <div
                ref={gridRef}
                className="journey-destinations grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
                aria-label={text('Danh sách điểm đến', 'Destinations list')}
              >
                {visible.map((p, idx) => (
                  <PlaceCard
                    key={String(p.place_id ?? p.id)}
                    place={p}
                    variant="default"
                    tabIndex={-1}
                    imagePriority={idx < 3 ? 'high' : 'auto'}
                    isFavorite={favoriteIds.has(String(p.place_id ?? p.id))}
                    onSelect={place => void selectPlace(place)}
                    onToggleFavorite={favorite}
                    busy={busy || loading}
                    favoriteDisabled={!favoritesLoaded}
                  />
                ))}
              </div>
            )}

            {!visible.length && (
              <EmptyState
                variant="compact"
                icon="compass"
                title={
                  fixtures.length
                    ? text('Dữ liệu du lịch trực tuyến đang được đồng bộ', 'Travel listings are being synchronized')
                    : text('Chưa tìm thấy điểm đến', 'No destinations found')
                }
                description={
                  fixtures.length
                    ? text(
                        'Danh mục Catalog đang chờ nạp điểm đến thực tế. Bạn có thể mở dữ liệu kiểm thử bên dưới hoặc điều chỉnh bộ lọc.',
                        'The catalog is waiting for live destinations. You can view the test records below or adjust your filters.',
                      )
                    : text('Thử một từ khóa khác hoặc chọn lại bộ lọc.', 'Try another search or adjust your filters.')
                }
              />
            )}

            {fixtures.length > 0 && (
              <details className="journey-data-note border-t border-[var(--color-border)] pt-4 text-[14px] text-[var(--color-text-secondary)]">
                <summary className="cursor-pointer py-2 font-medium">
                  {text(
                    `Danh mục có dữ liệu kiểm thử (${fixtures.length} bản ghi trong trang này)`,
                    `Test data (${fixtures.length} records on this page)`,
                  )}
                </summary>
                <p className="mb-4 mt-1">
                  {text(
                    'Giữ nguyên tên và dữ liệu từ API. Các bản ghi này không được giới thiệu như điểm đến du lịch.',
                    'Names and records are shown as returned by the API. These are not presented as travel destinations.',
                  )}
                </p>
                <div className="journey-destinations grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                  {fixtures.map(p => (
                    <PlaceCard
                      key={String(p.place_id ?? p.id)}
                      place={p}
                      variant="default"
                      onSelect={place => void selectPlace(place)}
                      busy={busy || loading}
                    />
                  ))}
                </div>
              </details>
            )}
          </>
        )}

        {!error && visible.length > 0 && (
          <div className="journey-more flex flex-col items-center gap-3 pt-2">
            <p
              data-testid="explore-visible-count"
              aria-live="polite"
              className="m-0 text-[14px] leading-[20px] tabular-nums text-[var(--color-text-secondary)]"
            >
              {cursor === null
                ? text(
                    `Đang xem ${visible.length}/${destinations.length} địa điểm`,
                    `Showing ${visible.length}/${destinations.length} places`,
                  )
                : text(
                    `Đang xem ${visible.length}+ địa điểm`,
                    `Showing ${visible.length}+ places`,
                  )}
            </p>
            {canLoadMore && (
              <Button
                variant="outline"
                size="md"
                icon="arrow"
                disabled={busy || loading}
                onClick={handleLoadMore}
              >
                {loading
                  ? text('Đang tải thêm...', 'Loading more...')
                  : text('Xem thêm điểm đến', 'Load more destinations')}
              </Button>
            )}
          </div>
        )}
      </section>

      {/* 3. SINGLE COMPACT GUIDE SECTION (merges the 3 old Zig-Zag bands) */}
      <section
        aria-labelledby="plan-title"
        className="ev-guide-section border-t border-[var(--color-border)] bg-[var(--color-surface)] py-12"
      >
        <div className="st-container flex flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4" data-ev-reveal="float">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--color-link)]">
                {text('Cách sử dụng', 'How it works')}
              </span>
              <h2
                id="plan-title"
                className="m-0 text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-[var(--color-heading)] sm:text-[28px] sm:leading-[36px]"
              >
                {text('Chuyến đi theo cách của bạn', 'Your trip, your way')}
              </h2>
            </div>
          </div>

          <ol className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-3">
            <li
              data-ev-reveal="float-stagger"
              className="flex items-start gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 [--ev-delay:40ms]"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--selection-bg)] text-[var(--selection-fg)]">
                <Icon name="search" size={18} />
              </span>
              <div className="flex flex-col gap-1">
                <strong className="text-[15px] font-semibold text-[var(--color-heading)]">
                  {text('1. Chọn điểm đến', '1. Pick destinations')}
                </strong>
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {text(
                    'Tìm theo tỉnh thành, danh mục, ngân sách hoặc gợi ý theo sở thích.',
                    'Filter by province, category, budget, or tailored recommendations.',
                  )}
                </p>
              </div>
            </li>
            <li
              data-ev-reveal="float-stagger"
              className="flex items-start gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 [--ev-delay:110ms]"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--selection-bg)] text-[var(--selection-fg)]">
                <Icon name="route" size={18} />
              </span>
              <div className="flex flex-col gap-1">
                <strong className="text-[15px] font-semibold text-[var(--color-heading)]">
                  {text('2. Sắp xếp từng ngày', '2. Arrange each day')}
                </strong>
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {text(
                    'Thêm điểm dừng vào từng ngày, kéo-thả thứ tự và theo dõi trên bản đồ.',
                    'Add stops per day, reorder easily, and inspect routes on the map.',
                  )}
                </p>
              </div>
            </li>
            <li
              data-ev-reveal="float-stagger"
              className="flex items-start gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 [--ev-delay:180ms]"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--selection-bg)] text-[var(--selection-fg)]">
                <Icon name="layers" size={18} />
              </span>
              <div className="flex flex-col gap-1">
                <strong className="text-[15px] font-semibold text-[var(--color-heading)]">
                  {text('3. Lưu & chia sẻ', '3. Save & share')}
                </strong>
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {text(
                    'Gom điểm yêu thích vào bộ sưu tập và cập nhật lịch trình bất cứ lúc nào.',
                    'Group favorites into collections and update your trip whenever plans change.',
                  )}
                </p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      {/* 4. COMPACT COMMUNITY BAND */}
      <section
        aria-labelledby="confidence-title"
        className="border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] py-10"
      >
        <div className="st-container flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-4" data-ev-reveal="float">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--color-link)]">
                {text('Cộng đồng du khách', 'Traveler community')}
              </span>
              <h2
                id="confidence-title"
                className="m-0 text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-[var(--color-heading)]"
              >
                {text('Trải nghiệm thực từ du khách', 'Grounded in real journeys')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <div className="flex flex-col">
                <strong className="text-[20px] leading-[26px] font-bold text-[var(--color-heading)]">
                  {destinations.length > 0 ? `${destinations.length}+` : '—'}
                </strong>
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {text('Điểm đến khả dụng', 'Catalog places')}
                </span>
              </div>
              <div className="flex flex-col">
                <strong className="text-[20px] leading-[26px] font-bold text-[var(--color-heading)]">
                  {provinceCount > 0 ? provinceCount : '—'}
                </strong>
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {text('Tỉnh/thành có dữ liệu', 'Covered provinces')}
                </span>
              </div>
              <div className="flex flex-col">
                <strong className="text-[20px] leading-[26px] font-bold text-[var(--color-heading)]">
                  {cleanCategories.length > 0 ? cleanCategories.length : '—'}
                </strong>
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {text('Danh mục', 'Categories')}
                </span>
              </div>
            </div>
          </div>

          <CommunityStories travel={travel} places={destinations} />
        </div>
      </section>
    </div>
  );
}
