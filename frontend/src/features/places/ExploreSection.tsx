import { CinematicMotion } from '../../shared/motion/CinematicMotion';
import { CommunityStories } from './CinematicSections';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type TouchEvent } from 'react';
import { PlaceCard } from './PlaceCard';
import { PlaceDetailPage } from './PlaceDetailPage';
import { Icon, ErrorState, EmptyState } from '../../shared/ui';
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
import './explore-voyage.css';

export interface ExploreSectionProps {
  travel: TravelClient;
  onNavigateToTrip?: (place?: Resource) => void;
  onNavigateToTripSuggestions?: () => void;
  onNavigate?: (section: string) => void;
  busy?: boolean;
}

interface HeroSlide {
  id: string;
  query: string;
  matchKeywords: string[];
  image: string;
  altVi: string;
  altEn: string;
  regionVi: string;
  regionEn: string;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'tam-coc',
    query: 'Ninh Bình',
    matchKeywords: ['tam cốc', 'tràng an', 'ninh bình'],
    image: '/images/editorial/ninh-binh.webp',
    altVi: 'Núi đá vôi và đồng lúa ven sông tại Tam Cốc, Ninh Bình',
    altEn: 'Limestone karsts and emerald rice fields along Tam Coc, Ninh Binh',
    regionVi: 'Ninh Bình',
    regionEn: 'Ninh Binh',
    titleVi: 'Tam Cốc – Non nước',
    titleEn: 'Tam Coc Karst Valley',
    descVi: 'Dãy núi đá vôi trùng điệp và dòng Ngô Đồng êm ả giữa thung lũng xanh.',
    descEn: 'Limestone peaks and calm river caves winding through green rice valleys.',
  },
  {
    id: 'hoi-an',
    query: 'Hội An',
    matchKeywords: ['hội an'],
    image: '/images/editorial/hoi-an.webp',
    altVi: 'Thuyền và đèn lồng trên sông Thu Bồn tại Phố cổ Hội An',
    altEn: 'Lantern-lit boats along the Thu Bon River in Hoi An Old Town',
    regionVi: 'Quảng Nam · Đà Nẵng',
    regionEn: 'Hoi An · Central',
    titleVi: 'Phố cổ Hội An',
    titleEn: 'Hoi An Old Town',
    descVi: 'Mái ngói rêu phong, phố đèn lồng bên sông Hoài và ẩm thực bản địa lâu đời.',
    descEn: 'Yellow merchant houses, riverside lanterns, and timeless central Vietnam cuisine.',
  },
  {
    id: 'da-lat',
    query: 'Đà Lạt',
    matchKeywords: ['đà lạt', 'xuân hương', 'cầu đất'],
    image: '/images/editorial/da-lat.webp',
    altVi: 'Hồ Xuân Hương và đồi thông trong sương sớm tại Đà Lạt',
    altEn: 'Xuan Huong Lake and pine ridges in morning mist, Da Lat',
    regionVi: 'Lâm Đồng',
    regionEn: 'Lam Dong',
    titleVi: 'Cao nguyên Đà Lạt',
    titleEn: 'Da Lat Highlands',
    descVi: 'Không khí se lạnh, đồi thông lộng gió và những góc cà phê bình yên bên hồ.',
    descEn: 'Cool pine air, lakeside walks, and quiet coffee hills above the clouds.',
  },
  {
    id: 'hue',
    query: 'Huế',
    matchKeywords: ['huế', 'đại nội'],
    image: '/images/editorial/hue.webp',
    altVi: 'Cổng thành cổ kính tại Đại Nội Huế',
    altEn: 'Historic citadel gate of the Imperial City of Hue',
    regionVi: 'Thừa Thiên Huế',
    regionEn: 'Hue',
    titleVi: 'Cố đô Huế',
    titleEn: 'Imperial Hue',
    descVi: 'Quần thể di tích cung đình trầm mặc bên dòng Hương Giang thơ mộng.',
    descEn: 'Royal citadels, garden temples, and tranquil river views along the Perfume River.',
  },
  {
    id: 'da-nang',
    query: 'Đà Nẵng',
    matchKeywords: ['mỹ khê', 'đà nẵng', 'ngũ hành sơn'],
    image: '/images/editorial/da-nang.webp',
    altVi: 'Bãi biển Mỹ Khê với làn nước xanh và bãi cát mịn tại Đà Nẵng',
    altEn: 'My Khe Beach coastline with clear water and sandy shore in Da Nang',
    regionVi: 'Đà Nẵng',
    regionEn: 'Da Nang',
    titleVi: 'Biển xanh Đà Nẵng',
    titleEn: 'Da Nang Coastline',
    descVi: 'Bờ cát mịn kéo dài, bán đảo Sơn Trà và những cây cầu rực sáng về đêm.',
    descEn: 'Sweeping sandy beaches, Son Tra Peninsula, and lively riverfront evenings.',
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

interface MergedExploreCatalog {
  places: Resource[];
  categories: Resource[];
  geographicUnits: Resource[];
  destinations: Resource[];
}

export function ExploreSection({
  travel,
  onNavigateToTrip,
  onNavigateToTripSuggestions,
  onNavigate,
  busy = false,
}: ExploreSectionProps) {
  const { showToast } = useToast();
  const { isAuthenticated } = useAuth();
  const { locale, text } = useAppPreferences();
  const [places, setPlaces] = useState<Resource[]>([]);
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
  const [expanded, setExpanded] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [brokenSlides, setBrokenSlides] = useState<Set<string>>(new Set());
  const touchStartX = useRef<number | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const masterCatalog = useRef<MergedExploreCatalog | null>(null);
  const openDataRef = useRef<Resource[]>([]);
  const requestId = useRef(0);
  const results = useRef<HTMLElement>(null);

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
          loadOpenDataPlaces(), firstPagePromise,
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
            setPlaces(merged.places);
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
                setPlaces(merged.places);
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
          setPlaces(merged.places);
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
        setPlaces(filtered);
        setCursor(null);
        return;
      }
      const cachedOpenData = openDataRef.current.length ? openDataRef.current : await loadOpenDataPlaces();
      if (id !== requestId.current) return;
      if (cachedOpenData.length) openDataRef.current = cachedOpenData;
      const hydratedItems = hydratePlacesWithOpenData(data.items, cachedOpenData);
      setPlaces(old =>
        nextCursor
          ? [...old, ...hydratedItems.filter(p => !old.some(x => (x.place_id ?? x.id) === (p.place_id ?? p.id)))]
          : hydratedItems,
      );
      setCursor(data.next_cursor ?? null);
    } catch {
      if (id === requestId.current && !usableInitialData) setError(true);
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }

  useEffect(() => {
    void loadPlaces('', '');
    return () => {
      requestId.current++;
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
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
    setExpanded(true);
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
    setExpanded(true);
    void loadPlaces(cleanTerm, '', undefined, true);
    results.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function chooseCategory(id: string) {
    setCategory(id);
    setExpanded(true);
    void loadPlaces(appliedQuery, id, undefined, true);
  }

  function resetFilters() {
    setQuery('');
    setAppliedQuery('');
    setCategory('');
    setFilters({});
    appliedFilters.current = {};
    setExpanded(false);
    void loadPlaces('', '', undefined, true);
  }

  async function selectPlace(place: Resource) {
    if (place.source === 'geofabrik-osm') {
      setSelectedPlace(place);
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
    } catch (err) {
      showToast((err as Error).message || text('Không thể tải chi tiết địa điểm.', 'Could not load place details.'), 'error');
    }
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

  if (selectedPlace) {
    return (
      <PlaceDetailPage
        place={selectedPlace}
        travel={travel}
        onBack={() => setSelectedPlace(null)}
        onAddToTrip={onNavigateToTrip}
        busy={busy || loading}
      />
    );
  }

  const destinations = places.filter(p => !isFixture(p));
  const fixtures = places.filter(isFixture);
  const visible = expanded ? destinations : destinations.slice(0, 9);
  const cleanCategories = categories.filter(c => c.name && (c.category_id ?? c.id) && !isTestCategory(c));
  const cleanDestinations = destinationsList.filter(row => !isTestCategory(row));
  const cleanGeographicUnits = geographicUnits.filter(row => !isTestCategory(row));
  const provinceCount = cleanGeographicUnits.filter(u => u.level === 'PROVINCE').length;
  const hasMoreLocal = !expanded && destinations.length > 9;
  const canLoadMore = hasMoreLocal || Boolean(cursor);

  const activeSlide = HERO_SLIDES[activeSlideIndex] ?? HERO_SLIDES[0];

  function findMatchedPlace(slide: HeroSlide): Resource | null {
    const pool = masterCatalog.current?.places ?? destinations;
    return (
      pool.find(p => {
        const id = String(p.place_id ?? p.id ?? '');
        if (!id || isFixture(p)) return false;
        const haystack = `${p.name ?? ''} ${p.name_vi ?? ''} ${p.name_en ?? ''}`.toLocaleLowerCase('vi');
        return slide.matchKeywords.some(keyword => haystack.includes(keyword));
      }) ?? null
    );
  }

  function openSlideDestination(slide: HeroSlide) {
    const matched = findMatchedPlace(slide);
    if (matched) {
      void selectPlace(matched);
    } else {
      quickExplore(slide.query);
    }
  }

  function stepSlide(delta: -1 | 1) {
    setActiveSlideIndex(prev => (prev + delta + HERO_SLIDES.length) % HERO_SLIDES.length);
  }

  function clearSlideHoverTimer() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }

  function handleSlidePointerEnter(index: number, pointerType: string) {
    if (pointerType !== 'mouse') return;
    clearSlideHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      setActiveSlideIndex(index);
    }, 65);
  }

  function handleGalleryKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepSlide(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepSlide(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveSlideIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveSlideIndex(HERO_SLIDES.length - 1);
    }
  }

  function handleGalleryTouchStart(event: TouchEvent<HTMLDivElement>) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function handleGalleryTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) >= 36) {
      stepSlide(delta < 0 ? 1 : -1);
    }
  }

  return (
    <div className="travel-landing explore-voyage">
      <CinematicMotion />

      {/* 1. TWO-REGION HERO WITH SLIDING DESTINATION GALLERY & 3 PRIMARY ACTIONS */}
      <section className="ev-hero-split journey-hero" aria-labelledby="journey-title">
        <div className="ev-hero-pattern-dots" aria-hidden="true" />
        <svg
          className="ev-hero-motifs"
          viewBox="0 0 1440 620"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          {/* Topographic contour waves (top-left) */}
          <path
            className="ev-motif-contour"
            d="M-60 150 C110 80 250 185 430 120 C560 72 640 -10 740 -30"
          />
          <path
            className="ev-motif-contour"
            d="M-80 215 C95 145 275 245 465 175 C605 124 685 38 800 5"
          />
          <path
            className="ev-motif-contour"
            d="M-90 280 C115 215 290 300 495 235 C635 190 730 105 860 65"
          />
          {/* Topographic contour waves (bottom-right) */}
          <path
            className="ev-motif-contour"
            d="M840 650 C980 540 1160 590 1320 495 C1405 445 1465 390 1510 340"
          />
          <path
            className="ev-motif-contour"
            d="M930 660 C1060 580 1215 620 1365 535 C1435 495 1485 450 1525 405"
          />
          {/* Dashed travel route arc linking copy toward gallery */}
          <path
            className="ev-motif-route"
            d="M112 520 C310 585 520 515 685 415 C785 354 830 225 910 150"
            strokeDasharray="6 7"
            strokeLinecap="round"
          />
          <circle className="ev-motif-node" cx="112" cy="520" r="4.5" />
          <circle className="ev-motif-node" cx="556" cy="482" r="3.5" />
          <circle className="ev-motif-node" cx="732" cy="382" r="4" />
          {/* Minimalist compass rose (bottom-left) */}
          <g className="ev-motif-compass" transform="translate(82 478)">
            <circle cx="0" cy="0" r="48" />
            <circle cx="0" cy="0" r="36" strokeDasharray="3 5" />
            <line x1="0" y1="-58" x2="0" y2="58" />
            <line x1="-58" y1="0" x2="58" y2="0" />
            <polygon points="0,-32 6,0 0,32 -6,0" fill="currentColor" opacity="0.28" stroke="none" />
          </g>
        </svg>
        <div className="ev-wrap ev-hero-split-grid">
          <div className="ev-hero-copy">
            <span className="ev-hero-eyebrow">{text('KHÁM PHÁ VIỆT NAM · SMARTTRAVEL', 'DISCOVER VIETNAM · SMARTTRAVEL')}</span>
            <h1 id="journey-title">
              <span className="ev-line-mask">
                <span className="ev-line-rise">{text('Khám phá những', 'Discover Places')}</span>
              </span>
              <span className="ev-line-mask">
                <span className="ev-line-rise ev-line-rise-2">
                  <span>{text('miền đất ', 'Beyond ')}</span>
                  <em>{text('diệu kỳ', 'Ordinary')}</em>
                </span>
              </span>
            </h1>
            <p className="ev-hero-subtitle">
              {text(
                'Tìm kiếm điểm đến theo tỉnh thành và ngân sách, xem gợi ý phù hợp theo sở thích rồi sắp xếp hành trình từng ngày ngay trên một không gian.',
                'Search destinations by province and budget, explore personalized recommendations, and organize your day-by-day itinerary in one workspace.',
              )}
            </p>
            <div className="ev-hero-actions" role="group" aria-label={text('Hành động chính', 'Primary actions')}>
              <a
                className="ev-btn-coral"
                href="#diem-den"
                onClick={e => {
                  e.preventDefault();
                  results.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                }}
              >
                <span>{text('Khám phá điểm đến', 'Explore Destinations')}</span>
                <span className="ev-btn-coral-badge" aria-hidden="true">
                  <Icon name="arrow" size={14} />
                </span>
              </a>
              <button type="button" className="ev-hero-secondary" onClick={() => onNavigateToTrip?.()}>
                <Icon name="route" size={16} />
                <span>{text('Tạo lịch trình', 'Plan a Trip')}</span>
              </button>
              <button
                type="button"
                className="ev-hero-tertiary"
                onClick={() => onNavigate?.('Gợi ý')}
                title={text('Gợi ý địa điểm theo sở thích, thời tiết và ngân sách', 'Destination recommendations by preferences, weather, and budget')}
              >
                <Icon name="sparkle" size={16} />
                <span>{text('Xem gợi ý AI', 'AI Recommendations')}</span>
              </button>
            </div>
          </div>

          <div
            className="ev-hero-gallery-wrap"
            role="region"
            aria-roledescription="carousel"
            aria-label={text('Bộ sưu tập ảnh điểm đến Việt Nam', 'Vietnam destination photo gallery')}
            onKeyDown={handleGalleryKeyDown}
            onTouchStart={handleGalleryTouchStart}
            onTouchEnd={handleGalleryTouchEnd}
          >
            <div className="ev-hero-gallery" role="list">
              {HERO_SLIDES.map((slide, index) => {
                const isActive = activeSlideIndex === index;
                const title = locale === 'en' ? slide.titleEn : slide.titleVi;
                const region = locale === 'en' ? slide.regionEn : slide.regionVi;
                const desc = locale === 'en' ? slide.descEn : slide.descVi;
                const matched = findMatchedPlace(slide);
                const imgBroken = brokenSlides.has(slide.id);

                return (
                  <article
                    key={slide.id}
                    role="listitem"
                    className={`ev-gallery-card ${isActive ? 'is-active' : ''}`}
                    aria-current={isActive ? 'true' : undefined}
                    onPointerEnter={e => handleSlidePointerEnter(index, e.pointerType)}
                    onPointerLeave={clearSlideHoverTimer}
                  >
                    {!imgBroken ? (
                      <img
                        src={slide.image}
                        alt={locale === 'en' ? slide.altEn : slide.altVi}
                        width="900"
                        height="1200"
                        loading={index === 0 ? 'eager' : 'lazy'}
                        fetchPriority={index === 0 ? 'high' : 'auto'}
                        onError={() => setBrokenSlides(prev => new Set(prev).add(slide.id))}
                      />
                    ) : (
                      <div className="ev-gallery-fallback" aria-hidden="true">
                        <Icon name="compass" size={32} />
                      </div>
                    )}
                    <div className="ev-gallery-shade" aria-hidden="true" />
                    <div className="ev-gallery-body">
                      <button
                        type="button"
                        className="ev-gallery-select"
                        aria-expanded={isActive}
                        aria-label={text(`Chọn ảnh ${title}`, `Select ${title}`)}
                        onClick={() => setActiveSlideIndex(index)}
                        onFocus={() => setActiveSlideIndex(index)}
                      >
                        <span className="ev-gallery-region">
                          <Icon name="pin" size={12} />
                          <span>{region}</span>
                        </span>
                        <h2 className="ev-gallery-title">{title}</h2>
                      </button>
                      <div className="ev-gallery-expandable" aria-hidden={!isActive}>
                        <p className="ev-gallery-desc">{desc}</p>
                        <button
                          type="button"
                          className="ev-gallery-open"
                          tabIndex={isActive ? 0 : -1}
                          onClick={() => openSlideDestination(slide)}
                        >
                          <span>
                            {matched
                              ? text('Xem chi tiết', 'View details')
                              : text(`Khám phá ${region}`, `Explore ${region}`)}
                          </span>
                          <Icon name="arrow" size={14} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="ev-hero-gallery-controls">
              <div className="ev-gallery-status" aria-live="polite">
                <span className="ev-gallery-counter">
                  {String(activeSlideIndex + 1).padStart(2, '0')} / {String(HERO_SLIDES.length).padStart(2, '0')}
                </span>
                <span className="ev-gallery-current-name">
                  {locale === 'en' ? activeSlide.titleEn : activeSlide.titleVi}
                </span>
              </div>
              <div className="ev-gallery-dots" role="tablist" aria-label={text('Chọn ảnh điểm đến', 'Select slide')}>
                {HERO_SLIDES.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={activeSlideIndex === idx}
                    aria-label={text(`Ảnh ${idx + 1}: ${slide.titleVi}`, `Slide ${idx + 1}: ${slide.titleEn}`)}
                    className={`ev-gallery-dot ${activeSlideIndex === idx ? 'is-active' : ''}`}
                    onClick={() => setActiveSlideIndex(idx)}
                  />
                ))}
              </div>
              <div className="ev-gallery-arrows">
                <button
                  type="button"
                  className="ev-gallery-arrow"
                  aria-label={text('Ảnh trước', 'Previous destination')}
                  onClick={() => stepSlide(-1)}
                >
                  <Icon name="arrowLeft" size={16} />
                </button>
                <button
                  type="button"
                  className="ev-gallery-arrow"
                  aria-label={text('Ảnh tiếp theo', 'Next destination')}
                  onClick={() => stepSlide(1)}
                >
                  <Icon name="arrow" size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. DESTINATION EXPLORER + 3x3 PHOTO CARD GRID */}
      <section
        className="ev-section ev-section-light"
        ref={results}
        id="diem-den"
        aria-labelledby="destinations-title"
        aria-busy={loading}
      >
        <div className="ev-wrap">
          <div className="ev-section-header">
            <div className="ev-section-heading-group" data-ev-reveal="float">
              <span className="ev-eyebrow">{text('KHÁM PHÁ ĐIỂM ĐẾN', 'TOP DESTINATIONS')}</span>
              <h2 id="destinations-title">
                {text('Bản đồ sẽ đưa bạn', 'Where will the map')}
                <br />
                {text('đến ', 'take you ')}
                <em>{text('đâu tiếp theo?', 'next?')}</em>
              </h2>
              <p className="ev-section-lead">
                {appliedQuery
                  ? text(`Kết quả khám phá cho “${appliedQuery}”`, `Showing results for “${appliedQuery}”`)
                  : text(
                      'Tìm kiếm theo tỉnh thành, khu vực du lịch hoặc mức ngân sách phù hợp cho hành trình sắp tới.',
                      'Search by province, travel area, or budget to uncover destinations tailored to your pace.',
                    )}
              </p>
            </div>
            <button type="button" className="ev-pill-outline" onClick={() => onNavigate?.('Bản đồ')}>
              <Icon name="map" size={16} />
              <span>{text('Mở bản đồ', 'Open Map')}</span>
            </button>
          </div>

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

          {categories.length > 0 && (
            <div className="ev-categories-wrap">
              <p className="explore-category-label">
                {text('Bạn muốn khám phá điều gì?', 'What would you like to explore?')}
              </p>
              <div className="explore-categories" aria-label={text('Lọc theo danh mục', 'Filter by category')}>
                <button type="button" aria-pressed={!category} onClick={() => chooseCategory('')}>
                  <Icon name="compass" size={16} />
                  <span>{text('Tất cả', 'All')}</span>
                </button>
                {cleanCategories.map(c => {
                  const id = String(c.category_id ?? c.id);
                  return (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={category === id}
                      onClick={() => chooseCategory(id)}
                    >
                      <Icon name={categoryIcon(String(c.name))} size={16} />
                      <span>{String(locale === 'en' ? c.name_en ?? c.name : c.name_vi ?? c.name)}</span>
                    </button>
                  );
                })}
              </div>
              {categories.some(isTestCategory) && (
                <details className="explore-category-fixtures">
                  <summary>
                    {text('Danh mục kiểm thử', 'Test categories')} ({categories.filter(isTestCategory).length})
                  </summary>
                  <div className="explore-categories">
                    {categories.filter(c => c.name && (c.category_id ?? c.id) && isTestCategory(c)).map(c => {
                      const id = String(c.category_id ?? c.id);
                      return (
                        <button
                          type="button"
                          key={id}
                          aria-pressed={category === id}
                          onClick={() => chooseCategory(id)}
                        >
                          {String(c.name)}
                        </button>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          )}

          {previewGeneratedAt && (
            <p role="status" className="ev-preview-status">
              {text('Dữ liệu đã lưu', 'Saved places')} | {new Date(previewGeneratedAt).toLocaleString(locale === 'en' ? 'en-GB' : 'vi-VN')}
              {' | '}{refreshing ? text('Đang cập nhật dữ liệu...', 'Updating places...') : text('Chưa kết nối được máy chủ. Bạn vẫn có thể xem các địa điểm đã lưu.', 'Server unavailable. You can still browse saved places.')}
            </p>
          )}
          {error ? (
            <ErrorState onRetry={() => void loadPlaces(appliedQuery, category)} />
          ) : loading && !places.length ? (
            <div className="journey-skeletons ev-skeletons" aria-label={text('Đang tải điểm đến', 'Loading destinations')}>
              {[0, 1, 2, 3, 4, 5].map(n => (
                <div key={n} className="journey-skeleton" />
              ))}
            </div>
          ) : (
            <>
              {visible.length > 0 && (
                <div
                  className="ev-places-grid journey-destinations"
                  aria-label={text('Danh sách điểm đến', 'Destinations list')}
                >
                  {visible.map(p => (
                    <PlaceCard
                      key={String(p.place_id ?? p.id)}
                      place={p}
                      variant="voyage"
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
                <details className="journey-data-note">
                  <summary>
                    {text(
                      `Danh mục có dữ liệu kiểm thử (${fixtures.length} bản ghi trong trang này)`,
                      `Test data (${fixtures.length} records on this page)`,
                    )}
                  </summary>
                  <p>
                    {text(
                      'Giữ nguyên tên và dữ liệu từ API. Các bản ghi này không được giới thiệu như điểm đến du lịch.',
                      'Names and records are shown as returned by the API. These are not presented as travel destinations.',
                    )}
                  </p>
                  <div className="ev-places-grid journey-destinations">
                    {fixtures.map(p => (
                      <PlaceCard
                        key={String(p.place_id ?? p.id)}
                        place={p}
                        variant="voyage"
                        onSelect={place => void selectPlace(place)}
                        busy={busy || loading}
                      />
                    ))}
                  </div>
                </details>
              )}
            </>
          )}

          {!error && visible.length > 0 && canLoadMore && (
            <div className="journey-more">
              <button
                type="button"
                className="ev-pill-dark"
                disabled={busy || loading}
                onClick={() => {
                  if (hasMoreLocal) setExpanded(true);
                  else if (cursor) void loadPlaces(appliedQuery, category, cursor);
                }}
              >
                <span>
                  {loading
                    ? text('Đang tải thêm...', 'Loading more...')
                    : text('Xem thêm điểm đến', 'Load more destinations')}
                </span>
                <Icon name="arrow" size={16} />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. MERGED CONCISE GUIDE SECTION — "CHUYẾN ĐI THEO CÁCH CỦA BẠN" */}
      <section className="ev-section ev-section-white ev-guide-section" aria-labelledby="plan-title">
        <div className="ev-wrap ev-guide-grid">
          <div className="ev-guide-copy" data-ev-reveal="float">
            <span className="ev-eyebrow">{text('CÁCH SỬ DỤNG', 'HOW IT WORKS')}</span>
            <h2 id="plan-title">
              {text('Chuyến đi ', 'Your trip, ')}
              <em>{text('theo cách của bạn.', 'your way.')}</em>
            </h2>
            <p className="ev-guide-lead">
              {text(
                'Ba bước gọn nhẹ để biến danh sách điểm muốn đến thành lịch trình rõ ràng.',
                'Three simple steps to turn saved places into a clear itinerary.',
              )}
            </p>

            <ol className="ev-steps-list">
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '40ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="search" size={16} />
                </span>
                <div>
                  <strong>{text('Chọn điểm đến', 'Pick destinations')}</strong>
                  <p>
                    {text(
                      'Tìm theo tỉnh thành, danh mục, ngân sách hoặc xem gợi ý phù hợp sở thích.',
                      'Filter by province, category, budget, or browse tailored recommendations.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '110ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="route" size={16} />
                </span>
                <div>
                  <strong>{text('Sắp xếp từng ngày', 'Arrange each day')}</strong>
                  <p>
                    {text(
                      'Thêm điểm dừng vào từng ngày tham quan và theo dõi vị trí trực quan trên bản đồ.',
                      'Place stops across daily slots and inspect coordinates on the trip map.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '180ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="check" size={16} />
                </span>
                <div>
                  <strong>{text('Lưu và tiếp tục chỉnh sửa', 'Save and refine anytime')}</strong>
                  <p>
                    {text(
                      'Lưu lịch trình trong tài khoản cá nhân để mở lại và điều chỉnh khi kế hoạch đổi.',
                      'Keep your itinerary in your account to revisit and update whenever plans change.',
                    )}
                  </p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="ev-underline-cta"
              onClick={() => {
                if (onNavigateToTripSuggestions) onNavigateToTripSuggestions();
                else onNavigateToTrip?.();
              }}
            >
              <span>{text('Xem gợi ý lịch trình', 'Browse itinerary suggestions')}</span>
              <Icon name="arrow" size={16} />
            </button>
          </div>

          <div className="ev-guide-visual" data-ev-reveal="float">
            <img
              src="/images/editorial/hoi-an.webp"
              alt={text('Phố cổ Hội An bên dòng sông Thu Bồn rực sáng đèn lồng', 'Lantern-lit Hoi An Old Town along the Thu Bon River')}
              width="960"
              height="680"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* 3B. COLLECTIONS FEATURE SHOWCASE — REVERSED (IMAGE LEFT, COPY RIGHT) */}
      <section
        className="ev-section ev-section-light ev-guide-section ev-guide-collections"
        aria-labelledby="collections-guide-title"
      >
        <div className="ev-wrap ev-guide-grid ev-guide-grid--reversed">
          <div className="ev-guide-copy" data-ev-reveal="float">
            <span className="ev-eyebrow">{text('BỘ SƯU TẬP CÁ NHÂN', 'CURATED COLLECTIONS')}</span>
            <h2 id="collections-guide-title">
              {text('Lưu giữ cảm hứng ', 'Organize places ')}
              <em>{text('theo chủ đề riêng.', 'your own way.')}</em>
            </h2>
            <p className="ev-guide-lead">
              {text(
                'Gom các địa điểm yêu thích thành từng danh sách theo tỉnh thành hoặc mục đích chuyến đi để mở lại bất cứ lúc nào.',
                'Group favorite spots into lists by province or trip theme so you can revisit them anytime.',
              )}
            </p>

            <ol className="ev-steps-list">
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '40ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="layers" size={16} />
                </span>
                <div>
                  <strong>{text('Phân nhóm theo tỉnh và chủ đề', 'Group by province and theme')}</strong>
                  <p>
                    {text(
                      'Tạo nhiều bộ sưu tập riêng theo tỉnh thành, mùa du lịch hoặc phong cách bạn yêu thích.',
                      'Create tailored lists by province, travel season, or the atmosphere you enjoy.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '110ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="pin" size={16} />
                </span>
                <div>
                  <strong>{text('Lưu ghi chú và sắp xếp ưu tiên', 'Save notes and reorder stops')}</strong>
                  <p>
                    {text(
                      'Thêm địa điểm thực tế từ danh mục, ghi chú điểm cần nhớ và sắp lại thứ tự dễ dàng.',
                      'Add real catalog places, keep personal notes, and adjust their priority order.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '180ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="share" size={16} />
                </span>
                <div>
                  <strong>{text('Riêng tư hoặc chia sẻ công khai', 'Keep private or share publicly')}</strong>
                  <p>
                    {text(
                      'Chủ động đặt chế độ riêng tư cá nhân hoặc công khai để chia sẻ cùng bạn đồng hành.',
                      'Choose private lists for personal planning or public collections for travel companions.',
                    )}
                  </p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="ev-underline-cta"
              onClick={() => onNavigate?.('Bộ sưu tập')}
            >
              <span>{text('Khám phá Bộ sưu tập', 'Explore collections')}</span>
              <Icon name="arrow" size={16} />
            </button>
          </div>

          <div className="ev-guide-visual" data-ev-reveal="float">
            <img
              src="/images/editorial/da-nang.webp"
              alt={text('Bãi biển Mỹ Khê với làn nước xanh và bãi cát mịn tại Đà Nẵng', 'My Khe Beach coastline in Da Nang')}
              width="960"
              height="680"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* 3C. RECOMMENDATIONS FEATURE SHOWCASE — ZIG-ZAG (COPY LEFT, IMAGE RIGHT) */}
      <section
        className="ev-section ev-section-white ev-guide-section ev-guide-recommendations"
        aria-labelledby="recommendations-guide-title"
      >
        <div className="ev-wrap ev-guide-grid">
          <div className="ev-guide-copy" data-ev-reveal="float">
            <span className="ev-eyebrow">{text('GỢI Ý THÔNG MINH', 'SMART RECOMMENDATIONS')}</span>
            <h2 id="recommendations-guide-title">
              {text('Gợi ý điểm đến ', 'Recommendations ')}
              <em>{text('đúng nhịp hành trình.', 'tuned to your trip.')}</em>
            </h2>
            <p className="ev-guide-lead">
              {text(
                'Xếp hạng điểm đến phù hợp theo sở thích, thời tiết thực tế và ngân sách, rồi đưa thẳng vào lịch trình của bạn.',
                'Rank destinations by preferences, real weather, and budget, then add them straight to your itinerary.',
              )}
            </p>

            <ol className="ev-steps-list">
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '40ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="filter" size={16} />
                </span>
                <div>
                  <strong>{text('Lọc theo sở thích và ngân sách', 'Filter by taste and budget')}</strong>
                  <p>
                    {text(
                      'Chọn trải nghiệm mong muốn như biển, núi, di sản, ẩm thực cùng khung giờ và mức chi tiêu phù hợp.',
                      'Pick desired experiences like sea, mountain, heritage, or street food with your time slot and budget.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '110ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="sparkle" size={16} />
                </span>
                <div>
                  <strong>{text('Xếp hạng kèm ngữ cảnh thời tiết', 'Weather-aware ranking')}</strong>
                  <p>
                    {text(
                      'Kết hợp đặc điểm địa điểm, đánh giá thực tế và điều kiện thời tiết hiện hành tại khu vực.',
                      'Combine place attributes, verified traveler reviews, and current local weather conditions.',
                    )}
                  </p>
                </div>
              </li>
              <li data-ev-reveal="float-stagger" style={{ '--ev-delay': '180ms' } as CSSProperties}>
                <span className="ev-step-badge" aria-hidden="true">
                  <Icon name="route" size={16} />
                </span>
                <div>
                  <strong>{text('Đưa thẳng vào chuyến đi', 'Add straight to your trip')}</strong>
                  <p>
                    {text(
                      'Thêm địa điểm gợi ý trực tiếp vào ngày tham quan trong lịch trình cá nhân chỉ với một thao tác.',
                      'Send recommended spots directly into a trip day in one click without re-searching.',
                    )}
                  </p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="ev-underline-cta"
              onClick={() => onNavigate?.('Gợi ý')}
            >
              <span>{text('Mở trang Gợi ý', 'Open Recommendations')}</span>
              <Icon name="arrow" size={16} />
            </button>
          </div>

          <div className="ev-guide-visual" data-ev-reveal="float">
            <img
              src="/images/editorial/da-lat.webp"
              alt={text('Hồ Xuân Hương và rừng thông trong sương sớm tại Đà Lạt', 'Xuan Huong Lake and pine hills in Da Lat')}
              width="960"
              height="680"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* 4. COMPACT COMMUNITY & CATALOG OVERVIEW BAND */}
      <section className="ev-navy-band ev-navy-compact" aria-labelledby="confidence-title">
        <div className="ev-wrap">
          <div className="ev-navy-header" data-ev-reveal="float">
            <div>
              <span className="ev-eyebrow ev-eyebrow-coral">
                {text('CỘNG ĐỒNG DU KHÁCH', 'TRAVELER COMMUNITY')}
              </span>
              <h2 id="confidence-title">
                {text('Dữ liệu minh bạch từ ', 'Grounded in ')}
                <em>{text('trải nghiệm thực.', 'real journeys.')}</em>
              </h2>
            </div>
            <div className="ev-compact-stats">
              <div className="ev-stat-item">
                <strong>{destinations.length > 0 ? `${destinations.length}+` : '—'}</strong>
                <span>{text('Điểm đến khả dụng', 'Catalog places')}</span>
              </div>
              <div className="ev-stat-item">
                <strong>{provinceCount > 0 ? provinceCount : '—'}</strong>
                <span>{text('Tỉnh thành có dữ liệu', 'Covered provinces')}</span>
              </div>
              <div className="ev-stat-item">
                <strong>{cleanCategories.length > 0 ? cleanCategories.length : '—'}</strong>
                <span>{text('Danh mục trải nghiệm', 'Categories')}</span>
              </div>
            </div>
          </div>

          <CommunityStories travel={travel} places={destinations} />
        </div>
      </section>
    </div>
  );
}
