import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useAuth } from '../../app/providers/AuthProvider';
import { ApiError, type Resource, type TravelClient } from '../../shared/api';
import { Badge, Button, Card, EmptyState, ErrorState, Icon, Skeleton } from '../../shared/ui';
import { Pagination } from '../../shared/ui/Pagination';
import { aiEnabled } from '../../shared/config/features';
import { InteractiveMap, validCoordinates, type MapPoint } from '../places/InteractiveMap';
import { PlaceDetailPage } from '../places/PlaceDetailPage';
import { hydratePlaceWithOpenData, hydratePlacesWithOpenData, loadOpenDataPlaces } from '../places/osmCatalog';
import { cachedFirstPlacesPage, cachedTaxonomy, dedupePlacesById, fetchAllRemainingPlaces, getCachedMergedCatalog, setCachedMergedCatalog } from '../places/catalogCache';
import { AddToTripModal } from './AddToTripModal';
import { RecommendationCard } from './RecommendationCard';
import { RecommendationFilters } from './RecommendationFilters';
import {
  fetchRanking,
  fetchRankingStats,
  sendImpressions,
  sendRankingFeedback,
  type RankingRequestPayload,
  type RankingResponse,
  type RankingStats,
} from './ranking-api';
import {
  BUDGET_TIER_OPTIONS,
  COMPANION_OPTIONS,
  EXPERIENCE_OPTIONS,
  INITIAL_FILTERS,
  VISIT_TIME_SLOTS,
  assessSpaceReliability,
  buildLocationOptions,
  isTestFixture,
  localizedName,
  type ExperienceKey,
  type RankedRecommendation,
  type RecommendationFilterState,
} from './recommendation-engine';

export interface RecommendationSectionProps {
  travel: TravelClient;
  onNavigate: (section: string) => void;
  busy?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_EXPERIENCES = new Set<string>(['sea_view', 'mountain', 'quiet', 'sunset', 'street_food', 'heritage']);
const VALID_BUDGET_TIERS = new Set<string>(['FREE', 'BUDGET', 'MID', 'HIGH']);
const VALID_VISIT_TIMES = new Set<string>(['MORNING', 'NOON', 'AFTERNOON', 'EVENING']);
const VALID_COMPANIONS = new Set<string>(['SOLO', 'COUPLE', 'FAMILY', 'FRIENDS']);
const VALID_RATINGS = new Set<string>(['3', '3.5', '4', '4.5']);
const TOP_N_DEFAULT = 48;
const PAGE_SIZE = 12;

function readInitialFiltersFromUrl(): RecommendationFilterState {
  try {
    const params = new URLSearchParams(window.location.search);
    const dest = params.get('destination_id') ?? '';
    const geo = params.get('geographic_unit_id') ?? '';
    const cat = params.get('category_id') ?? '';
    const exps = (params.get('pref') ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(s => VALID_EXPERIENCES.has(s)) as ExperienceKey[];
    const tier = params.get('budget_tier') ?? '';
    const minP = params.get('min_budget') ?? '';
    const maxP = params.get('max_budget') ?? '';
    const vTime = params.get('visit_time') ?? '';
    const comp = params.get('companion') ?? '';
    const minR = params.get('min_rating') ?? '';
    return {
      ...INITIAL_FILTERS,
      destinationId: UUID_RE.test(dest) ? dest : '',
      geographicUnitId: UUID_RE.test(geo) ? geo : '',
      categoryId: UUID_RE.test(cat) ? cat : '',
      experiences: exps,
      budgetTier: VALID_BUDGET_TIERS.has(tier) ? (tier as RecommendationFilterState['budgetTier']) : '',
      minPrice: /^\d+$/.test(minP) ? minP : '',
      maxPrice: /^\d+$/.test(maxP) ? maxP : '',
      visitTime: VALID_VISIT_TIMES.has(vTime) ? (vTime as RecommendationFilterState['visitTime']) : '',
      companion: VALID_COMPANIONS.has(comp) ? (comp as RecommendationFilterState['companion']) : '',
      minRating: VALID_RATINGS.has(minR) ? (minR as RecommendationFilterState['minRating']) : '',
    };
  } catch {
    return INITIAL_FILTERS;
  }
}

function syncNonSensitiveFiltersToUrl(filters: RecommendationFilterState) {
  try {
    const url = new URL(window.location.href);
    if (url.pathname !== '/goi-y') return;
    const params = new URLSearchParams();
    if (filters.destinationId && UUID_RE.test(filters.destinationId)) params.set('destination_id', filters.destinationId);
    if (filters.geographicUnitId && UUID_RE.test(filters.geographicUnitId)) params.set('geographic_unit_id', filters.geographicUnitId);
    if (filters.categoryId && UUID_RE.test(filters.categoryId)) params.set('category_id', filters.categoryId);
    if (filters.experiences.length > 0) params.set('pref', filters.experiences.join(','));
    if (filters.budgetTier) params.set('budget_tier', filters.budgetTier);
    if (filters.minPrice && /^\d+$/.test(filters.minPrice)) params.set('min_budget', filters.minPrice);
    if (filters.maxPrice && /^\d+$/.test(filters.maxPrice)) params.set('max_budget', filters.maxPrice);
    if (filters.visitTime) params.set('visit_time', filters.visitTime);
    if (filters.companion) params.set('companion', filters.companion);
    if (filters.minRating) params.set('min_rating', filters.minRating);
    const nextSearch = params.toString();
    const nextUrl = nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // Ignore history API restrictions
  }
}

export function RecommendationSection({ travel, onNavigate, busy: externalBusy = false }: RecommendationSectionProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const { isAuthenticated } = useAuth();

  const [catalogPlaces, setCatalogPlaces] = useState<Resource[]>([]);
  const [categories, setCategories] = useState<Resource[]>([]);
  const [tags, setTags] = useState<Resource[]>([]);
  const [geographicUnits, setGeographicUnits] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  const [rankingResponse, setRankingResponse] = useState<RankingResponse | null>(null);
  const [rankingStats, setRankingStats] = useState<RankingStats | null>(null);
  const [rankingLoading, setRankingLoading] = useState(aiEnabled);
  const [rankingError, setRankingError] = useState('');
  const [serviceDeferred, setServiceDeferred] = useState(!aiEnabled);

  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [feedbackSent, setFeedbackSent] = useState<Record<string, 'ACCEPT' | 'SKIP'>>({});

  const [filters, setFilters] = useState<RecommendationFilterState>(() => readInitialFiltersFromUrl());
  const [budgetBasis, setBudgetBasis] = useState<'PER_PERSON' | 'PER_VISIT' | 'OFFERING'>('PER_PERSON');
  const [topN, setTopN] = useState(TOP_N_DEFAULT);
  const [currentPage, setCurrentPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [highlightedPlaceId, setHighlightedPlaceId] = useState<string>('');
  const [selectedPlace, setSelectedPlace] = useState<Resource | null>(null);
  const [tripTargetPlace, setTripTargetPlace] = useState<Resource | null>(null);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const requestSeqRef = useRef(0);
  const metadataSeqRef = useRef(0);
  const isFirstRankingRef = useRef(true);
  const executeRankingRef = useRef<(targetFilters: RecommendationFilterState) => Promise<void>>(async () => {});
  const openDataRef = useRef<Resource[]>([]);
  const [openDataVersion, setOpenDataVersion] = useState(0);
  const sessionIdRef = useRef<string>(crypto.randomUUID());
  const sentImpressionsRef = useRef<Set<string>>(new Set());
  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const dwellTimersRef = useRef<Map<string, number>>(new Map());
  const savedScrollYRef = useRef(0);

  const isBusy = busy || externalBusy;

  useEffect(() => {
    setCurrentPage(1);
  }, [filters, budgetBasis]);

  const loadMetadata = useCallback(async () => {
    const seq = ++metadataSeqRef.current;
    setCatalogError('');
    const cachedMerged = getCachedMergedCatalog(travel);
    if (cachedMerged) {
      setCatalogPlaces(cachedMerged.places.filter(p => !isTestFixture(p)));
      setCategories(cachedMerged.categories.filter(c => !isTestFixture(c)));
      setGeographicUnits(cachedMerged.geographicUnits.filter(g => !isTestFixture(g)));
      setDestinations(cachedMerged.destinations.filter(d => !isTestFixture(d)));
      setCatalogLoading(false);
    } else {
      setCatalogLoading(true);
    }

    try {
      const openDataPromise = loadOpenDataPlaces()
        .then(openData => {
          if (seq !== metadataSeqRef.current) return openData;
          if (openData.length) {
            openDataRef.current = openData;
            setOpenDataVersion(v => v + 1);
          }
          return openData;
        })
        .catch(() => [] as Resource[]);

      const tagsPromise = cachedTaxonomy(travel, 'tags').catch(() => [] as Resource[]);
      const statsPromise = aiEnabled ? fetchRankingStats(travel).catch(() => null) : Promise.resolve(null);

      if (cachedMerged) {
        const [, tagsRows, statsRes] = await Promise.all([openDataPromise, tagsPromise, statsPromise]);
        if (seq !== metadataSeqRef.current) return;
        setTags(tagsRows.filter(t => !isTestFixture(t)));
        if (statsRes) setRankingStats(statsRes);
        return;
      }

      const [openData, catsRows, tagsRows, geoRows, destRows, statsRes, firstPage] = await Promise.all([
        openDataPromise,
        cachedTaxonomy(travel, 'categories').catch(() => [] as Resource[]),
        tagsPromise,
        cachedTaxonomy(travel, 'geographic-units').catch(() => [] as Resource[]),
        cachedTaxonomy(travel, 'destinations').catch(() => [] as Resource[]),
        statsPromise,
        cachedFirstPlacesPage(travel, 12).catch(() => ({ items: [] as Resource[], next_cursor: null })),
      ]);
      if (seq !== metadataSeqRef.current) return;

      const firstItems = (firstPage.items ?? []).filter(p => !isTestFixture(p));
      setCategories(catsRows.filter(c => !isTestFixture(c)));
      setTags(tagsRows.filter(t => !isTestFixture(t)));
      setGeographicUnits(geoRows.filter(g => !isTestFixture(g)));
      setDestinations(destRows.filter(d => !isTestFixture(d)));
      if (statsRes) setRankingStats(statsRes);
      setCatalogPlaces(hydratePlacesWithOpenData(firstItems, openData));
      setCatalogLoading(false);

      if (firstPage.next_cursor) {
        const allDb = await fetchAllRemainingPlaces(travel, firstPage);
        if (seq !== metadataSeqRef.current) return;
        const cleanPlaces = dedupePlacesById(allDb).filter(p => !isTestFixture(p));
        const hydratedAll = hydratePlacesWithOpenData(cleanPlaces, openData);
        setCatalogPlaces(hydratedAll);
        if (!cleanPlaces.some(p => String(p.place_id ?? p.id ?? '').startsWith('fixture-'))) {
          setCachedMergedCatalog(travel, {
            places: hydratedAll,
            categories: catsRows,
            geographicUnits: geoRows,
            destinations: destRows,
          });
        }
      }
    } catch (err) {
      if (seq === metadataSeqRef.current) {
        setCatalogError(err instanceof Error ? err.message : text('Không thể tải danh mục địa bàn.', 'Failed to load catalog metadata.'));
        setCatalogLoading(false);
      }
    }
  }, [travel, text]);

  const loadFavorites = useCallback(async () => {
    if (!isAuthenticated) {
      setFavoriteIds(new Set());
      return;
    }
    try {
      const data = await travel.readAll('community', '/me/favorites');
      setFavoriteIds(new Set((data.items ?? []).map(item => String(item.place_id ?? item.id ?? ''))));
    } catch {
      // Keep favorites empty if community service unavailable
    }
  }, [travel, isAuthenticated]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);

  const expandGeoUnitIds = useCallback((selectedGeoId: string): string[] => {
    if (!selectedGeoId) return [];
    const result = new Set<string>([selectedGeoId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const u of geographicUnits) {
        const id = String(u.geographic_unit_id ?? u.id ?? '');
        const parentId = u.parent_id ? String(u.parent_id) : '';
        if (id && parentId && result.has(parentId) && !result.has(id)) {
          result.add(id);
          changed = true;
        }
      }
    }
    return [...result];
  }, [geographicUnits]);

  const locationOptions = useMemo(
    () => buildLocationOptions(geographicUnits, destinations, catalogPlaces, locale),
    [geographicUnits, destinations, catalogPlaces, locale],
  );

  useEffect(() => {
    if (filters.locationQuery || (!filters.destinationId && !filters.geographicUnitId) || locationOptions.length === 0) {
      return;
    }
    const found = locationOptions.find(
      opt =>
        (opt.kind === 'destination' && opt.id === filters.destinationId) ||
        (opt.kind === 'geo' && opt.id === filters.geographicUnitId),
    );
    if (found) {
      setFilters(prev => (prev.locationQuery ? prev : { ...prev, locationQuery: found.label }));
    }
  }, [filters.destinationId, filters.geographicUnitId, filters.locationQuery, locationOptions]);

  const selectedLocationLabel = useMemo(() => {
    const match = locationOptions.find(
      opt =>
        (opt.kind === 'geo' && opt.id === filters.geographicUnitId) ||
        (opt.kind === 'destination' && opt.id === filters.destinationId),
    );
    return match?.label || filters.locationQuery.trim();
  }, [locationOptions, filters.geographicUnitId, filters.destinationId, filters.locationQuery]);

  const spaceReliability = useMemo(
    () => assessSpaceReliability(catalogPlaces, tags),
    [catalogPlaces, tags],
  );

  const buildRankingPayload = useCallback(
    (activeFilters: RecommendationFilterState): RankingRequestPayload => {
      const payload: RankingRequestPayload = {
        topN: Math.min(50, Math.max(1, topN)),
        currency: 'VND',
        budget_basis: budgetBasis,
        timezone: 'Asia/Ho_Chi_Minh',
        session_id: sessionIdRef.current,
      };
      if (activeFilters.destinationId && UUID_RE.test(activeFilters.destinationId)) {
        payload.destination_id = activeFilters.destinationId;
      } else if (activeFilters.geographicUnitId && UUID_RE.test(activeFilters.geographicUnitId)) {
        payload.geographic_unit_id = activeFilters.geographicUnitId;
        payload.expanded_geo_unit_ids = expandGeoUnitIds(activeFilters.geographicUnitId);
      }
      if (activeFilters.categoryId && UUID_RE.test(activeFilters.categoryId)) {
        payload.category_ids = [activeFilters.categoryId];
      }
      const soft: Record<string, number> = {};
      for (const exp of activeFilters.experiences) {
        soft[exp] = 1.0;
      }
      if (activeFilters.companion) {
        soft[`companion:${activeFilters.companion.toLowerCase()}`] = 1.0;
      }
      if (Object.keys(soft).length > 0) {
        payload.soft_preferences = soft;
      }
      const tierSpec = BUDGET_TIER_OPTIONS.find(t => t.value === activeFilters.budgetTier);
      const parsedMin = activeFilters.minPrice.trim() !== '' ? Number(activeFilters.minPrice) : tierSpec?.min;
      const parsedMax = activeFilters.maxPrice.trim() !== '' ? Number(activeFilters.maxPrice) : tierSpec?.max;
      if (parsedMin !== undefined && Number.isFinite(parsedMin) && parsedMin >= 0) payload.min_budget = parsedMin;
      if (parsedMax !== undefined && Number.isFinite(parsedMax) && parsedMax >= 0) payload.max_budget = parsedMax;
      if (activeFilters.minRating) {
        const mr = Number(activeFilters.minRating);
        if (Number.isFinite(mr) && mr >= 1 && mr <= 5) payload.min_rating = mr;
      }
      if (spaceReliability.trusted && (activeFilters.spaceType === 'INDOOR' || activeFilters.spaceType === 'OUTDOOR')) {
        payload.space_type = activeFilters.spaceType;
      }
      if (activeFilters.origin && Number.isFinite(activeFilters.origin.latitude) && Number.isFinite(activeFilters.origin.longitude)) {
        payload.origin = { latitude: activeFilters.origin.latitude, longitude: activeFilters.origin.longitude };
        if (activeFilters.radiusKm) {
          const km = Number(activeFilters.radiusKm);
          if (Number.isFinite(km) && km > 0) payload.max_distance_km = km;
        }
      }
      if (activeFilters.visitTime) {
        payload.visit_time = activeFilters.visitTime;
        payload.exclude_closed = true;
      }
      return payload;
    },
    [topN, budgetBasis, expandGeoUnitIds, spaceReliability.trusted],
  );

  const executeRanking = useCallback(async (targetFilters: RecommendationFilterState) => {
    if (!aiEnabled) {
      setServiceDeferred(true);
      setRankingResponse(null);
      setRankingLoading(false);
      return;
    }
    const seq = ++requestSeqRef.current;
    setRankingLoading(true);
    setRankingError('');
    setServiceDeferred(false);
    try {
      const payload = buildRankingPayload(targetFilters);
      const res = await fetchRanking(travel, payload);
      if (seq !== requestSeqRef.current) return;
      setRankingResponse(res);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      if (err instanceof ApiError && err.status === 503 && err.body.code === 'FEATURE_DEFERRED') {
        setServiceDeferred(true);
        setRankingResponse(null);
      } else {
        setRankingError(
          err instanceof Error
            ? err.message
            : text('Không thể tải bảng xếp hạng từ máy chủ gợi ý.', 'Unable to reach the ranking service.'),
        );
      }
    } finally {
      if (seq === requestSeqRef.current) setRankingLoading(false);
    }
  }, [buildRankingPayload, travel, text]);

  executeRankingRef.current = executeRanking;

  useEffect(() => {
    syncNonSensitiveFiltersToUrl(filters);
    if (!aiEnabled) {
      setServiceDeferred(true);
      setRankingLoading(false);
      return;
    }
    const minB = filters.minPrice.trim() ? Number(filters.minPrice) : null;
    const maxB = filters.maxPrice.trim() ? Number(filters.maxPrice) : null;
    if (minB !== null && maxB !== null && Number.isFinite(minB) && Number.isFinite(maxB) && minB > maxB) {
      return;
    }
    if (isFirstRankingRef.current) {
      isFirstRankingRef.current = false;
      void executeRankingRef.current(filters);
      return;
    }
    const timer = window.setTimeout(() => {
      void executeRankingRef.current(filters);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filters, topN, budgetBasis]);

  const catalogById = useMemo(() => {
    const map = new Map<string, Resource>();
    for (const p of catalogPlaces) {
      const id = String(p.place_id ?? p.id ?? '');
      if (id) map.set(id, p);
    }
    return map;
  }, [catalogPlaces]);

  const categoryById = useMemo(() => {
    const map = new Map<string, Resource>();
    for (const c of categories) {
      const id = String(c.category_id ?? c.id ?? '');
      if (id) map.set(id, c);
    }
    return map;
  }, [categories]);

  const rankedPlaces = useMemo<RankedRecommendation[]>(() => {
    if (!rankingResponse?.results) return [];
    return rankingResponse.results.map(item => {
      const catPlace = catalogById.get(item.place_id);
      const fallbackPlace: Resource = {
        place_id: item.place_id,
        name: item.facts.name,
        name_en: item.facts.name_en,
        address: item.facts.address,
        category_ids: item.facts.category_ids,
        geographic_unit_id: item.facts.geographic_unit_id,
        destination_ids: item.facts.destination_ids,
        price_min: item.facts.price_min,
        price_max: item.facts.price_max,
        currency: item.facts.currency,
        rating_avg: item.facts.rating_avg,
        review_count: item.facts.rating_count,
      };
      const mergedPlace: Resource = catPlace
        ? { ...catPlace, place_id: item.place_id }
        : hydratePlaceWithOpenData(fallbackPlace, openDataRef.current);

      const primaryCatId = item.facts.category_ids?.[0] ?? '';
      const catObj = primaryCatId ? categoryById.get(primaryCatId) : undefined;
      const categoryLabel = catObj ? localizedName(catObj, locale) : text('Điểm đến', 'Destination');

      const name = locale === 'en'
        ? (item.facts.name_en || item.facts.name || text('Điểm đến', 'Destination'))
        : (item.facts.name || item.facts.name_en || text('Điểm đến', 'Destination'));

      const reasons = locale === 'en'
        ? (item.explanation?.reasons_en ?? [])
        : (item.explanation?.reasons_vi ?? []);

      return {
        place: mergedPlace,
        placeId: item.place_id,
        rank: item.rank,
        score: 0,
        name,
        address: String(mergedPlace.address ?? item.facts.address ?? ''),
        summary: typeof mergedPlace.description === 'string' ? mergedPlace.description.trim() : '',
        categoryLabel,
        rating: item.facts.rating_avg ?? null,
        reviewCount: item.facts.rating_count ?? 0,
        minPrice: item.facts.price_min ?? null,
        maxPrice: item.facts.price_max ?? null,
        currency: item.facts.currency || 'VND',
        distanceKm: item.facts.distance_km ?? null,
        spaceLabel: item.facts.space_type === 'UNKNOWN' ? '' : item.facts.space_type,
        reasons: reasons.slice(0, 2),
      };
    });
  }, [rankingResponse, catalogById, categoryById, locale, text, openDataVersion]);

  const totalPages = Math.max(1, Math.ceil(rankedPlaces.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedPlaces = useMemo(
    () => rankedPlaces.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [rankedPlaces, safePage],
  );

  const registerCardRef = useCallback((placeId: string, node: HTMLElement | null) => {
    if (node) cardNodesRef.current.set(placeId, node);
    else cardNodesRef.current.delete(placeId);
  }, []);

  useEffect(() => {
    const reqId = rankingResponse?.recommendation_request_id;
    const activeSlice = showMap ? rankedPlaces : pagedPlaces;
    if (!reqId || activeSlice.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          const placeId = (entry.target as HTMLElement).dataset.placeId;
          if (!placeId) continue;
          const dedupKey = `${reqId}:${placeId}`;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (sentImpressionsRef.current.has(dedupKey) || dwellTimersRef.current.has(dedupKey)) continue;
            const timer = window.setTimeout(() => {
              dwellTimersRef.current.delete(dedupKey);
              if (sentImpressionsRef.current.has(dedupKey)) return;
              sentImpressionsRef.current.add(dedupKey);
              void sendImpressions(travel, sessionIdRef.current, [{
                idempotency_key: `imp:${reqId}:${placeId}`,
                recommendation_request_id: reqId,
                place_id: placeId,
                viewed_at: new Date().toISOString(),
              }]).catch(() => {});
            }, 400);
            dwellTimersRef.current.set(dedupKey, timer);
          } else {
            const pending = dwellTimersRef.current.get(dedupKey);
            if (pending !== undefined) {
              window.clearTimeout(pending);
              dwellTimersRef.current.delete(dedupKey);
            }
          }
        }
      },
      { threshold: 0.5 },
    );

    for (const item of activeSlice) {
      const node = cardNodesRef.current.get(item.placeId);
      if (node) observer.observe(node);
    }

    return () => {
      observer.disconnect();
      for (const t of dwellTimersRef.current.values()) window.clearTimeout(t);
      dwellTimersRef.current.clear();
    };
  }, [rankingResponse?.recommendation_request_id, rankedPlaces, pagedPlaces, showMap, travel]);

  const emitFeedback = useCallback(
    (placeId: string, actionType: 'CLICK' | 'ACCEPT' | 'SKIP' | 'ADD_TO_TRIP_CLICK' | 'FAVORITE_CLICK') => {
      const reqId = rankingResponse?.recommendation_request_id;
      if (!reqId) return;
      void sendRankingFeedback(travel, {
        idempotency_key: `fb:${reqId}:${placeId}:${actionType}:${Date.now()}`,
        recommendation_request_id: reqId,
        place_id: placeId,
        action_type: actionType,
        occurred_at: new Date().toISOString(),
        session_id: sessionIdRef.current,
      }).catch(() => {});
    },
    [rankingResponse?.recommendation_request_id, travel],
  );

  const mapPoints = useMemo<MapPoint[]>(
    () =>
      rankedPlaces
        .filter(item => validCoordinates(item.place.latitude, item.place.longitude))
        .map(item => ({
          id: item.placeId,
          name: `${item.rank}. ${item.name}`,
          address: item.address,
          latitude: Number(item.place.latitude),
          longitude: Number(item.place.longitude),
        })),
    [rankedPlaces],
  );

  const scrollToResults = () => {
    document.getElementById('rec-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePageChange = (page: number) => {
    const next = Math.max(1, Math.min(totalPages, page));
    if (next === safePage) return;
    setCurrentPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleFavorite = async (placeId: string) => {
    if (!isAuthenticated) {
      onNavigate('Tài khoản');
      return;
    }
    const next = !favoriteIds.has(placeId);
    setBusy(true);
    try {
      await travel.mutate('community', `/me/favorites/${placeId}`, {}, next ? 'PUT' : 'DELETE');
      setFavoriteIds(prev => {
        const updated = new Set(prev);
        if (next) updated.add(placeId);
        else updated.delete(placeId);
        return updated;
      });
      if (next) emitFeedback(placeId, 'FAVORITE_CLICK');
    } catch {
      // Failed mutation must not flip favorite state
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPlace = async (place: Resource) => {
    const id = String(place.place_id ?? place.id ?? '');
    if (!id) return;
    savedScrollYRef.current = window.scrollY;
    emitFeedback(id, 'CLICK');
    setBusy(true);
    try {
      const full = await travel.place(id);
      const detailImg = typeof full.image_url === 'string' && full.image_url.trim() ? full.image_url : place.image_url;
      setSelectedPlace(
        hydratePlaceWithOpenData(
          {
            ...full,
            image_url: detailImg,
            image_author: full.image_author ?? place.image_author,
            image_license: full.image_license ?? place.image_license,
            commons_url: full.commons_url ?? place.commons_url,
          },
          openDataRef.current,
        ),
      );
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch {
      setSelectedPlace(hydratePlaceWithOpenData(place, openDataRef.current));
      window.scrollTo({ top: 0, behavior: 'instant' });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAddToTrip = (place: Resource) => {
    const id = String(place.place_id ?? place.id ?? '');
    if (id) emitFeedback(id, 'ADD_TO_TRIP_CLICK');
    setTripTargetPlace(place);
  };

  const handleCardFeedback = (placeId: string, action: 'ACCEPT' | 'SKIP') => {
    setFeedbackSent(prev => ({ ...prev, [placeId]: action }));
    emitFeedback(placeId, action);
  };

  const activeChips: Array<{ id: string; label: string; onRemove: () => void }> = [];
  if (selectedLocationLabel) {
    activeChips.push({
      id: 'location',
      label: selectedLocationLabel,
      onRemove: () => setFilters(prev => ({ ...prev, locationQuery: '', geographicUnitId: '', destinationId: '' })),
    });
  }
  if (filters.categoryId) {
    const cat = categoryById.get(filters.categoryId);
    activeChips.push({
      id: `cat-${filters.categoryId}`,
      label: cat ? localizedName(cat, locale) : filters.categoryId,
      onRemove: () => setFilters(prev => ({ ...prev, categoryId: '' })),
    });
  }
  for (const expKey of filters.experiences) {
    const exp = EXPERIENCE_OPTIONS.find(e => e.key === expKey);
    activeChips.push({
      id: `exp-${expKey}`,
      label: exp ? (locale === 'en' ? exp.en : exp.vi) : expKey,
      onRemove: () => setFilters(prev => ({ ...prev, experiences: prev.experiences.filter(k => k !== expKey) })),
    });
  }
  if (filters.budgetTier) {
    const tier = BUDGET_TIER_OPTIONS.find(b => b.value === filters.budgetTier);
    activeChips.push({
      id: 'budget-tier',
      label: tier ? (locale === 'en' ? tier.en : tier.vi) : filters.budgetTier,
      onRemove: () => setFilters(prev => ({ ...prev, budgetTier: '' })),
    });
  }
  if (filters.minPrice || filters.maxPrice) {
    const lo = filters.minPrice ? formatCurrency(Number(filters.minPrice), 'VND') : '0 ₫';
    const hi = filters.maxPrice ? formatCurrency(Number(filters.maxPrice), 'VND') : '∞';
    activeChips.push({
      id: 'budget-range',
      label: `${lo} – ${hi}`,
      onRemove: () => setFilters(prev => ({ ...prev, minPrice: '', maxPrice: '' })),
    });
  }
  if (filters.visitTime) {
    const slot = VISIT_TIME_SLOTS.find(v => v.value === filters.visitTime);
    activeChips.push({
      id: 'visit-time',
      label: slot ? (locale === 'en' ? slot.en : slot.vi) : filters.visitTime,
      onRemove: () => setFilters(prev => ({ ...prev, visitTime: '' })),
    });
  }
  if (filters.companion) {
    const comp = COMPANION_OPTIONS.find(c => c.value === filters.companion);
    activeChips.push({
      id: 'companion',
      label: comp ? (locale === 'en' ? comp.en : comp.vi) : filters.companion,
      onRemove: () => setFilters(prev => ({ ...prev, companion: '' })),
    });
  }
  if (filters.spaceType && spaceReliability.trusted) {
    activeChips.push({
      id: 'space',
      label: filters.spaceType === 'INDOOR' ? text('Trong nhà', 'Indoor') : text('Ngoài trời', 'Outdoor'),
      onRemove: () => setFilters(prev => ({ ...prev, spaceType: '' })),
    });
  }
  if (filters.minRating) {
    activeChips.push({
      id: 'rating',
      label: `${text('Từ', 'Min')} ${filters.minRating}★`,
      onRemove: () => setFilters(prev => ({ ...prev, minRating: '' })),
    });
  }
  if (filters.origin) {
    activeChips.push({
      id: 'origin',
      label: `${text('Trong', 'Within')} ${filters.radiusKm || '5'} km · ${filters.origin.label}`,
      onRemove: () => setFilters(prev => ({ ...prev, origin: null, radiusKm: '' })),
    });
  }

  const placeCountSummary = rankingStats
    ? rankingStats.published_places_count
    : (!catalogLoading ? catalogPlaces.length : null);

  if (selectedPlace) {
    return (
      <>
        <PlaceDetailPage
          place={selectedPlace}
          travel={travel}
          onBack={() => {
            const y = savedScrollYRef.current;
            setSelectedPlace(null);
            requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
          }}
          onAddToTrip={place => handleOpenAddToTrip(place)}
          busy={isBusy || rankingLoading}
        />
        <AddToTripModal
          place={tripTargetPlace}
          travel={travel}
          recommendationRequestId={rankingResponse?.recommendation_request_id ?? null}
          onClose={() => setTripTargetPlace(null)}
          onNavigateToAccount={() => onNavigate('Tài khoản')}
          onOpenTrip={() => onNavigate('Chuyến đi')}
        />
      </>
    );
  }

  return (
    <div data-ui-v2 className="mx-auto flex max-w-[1240px] flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <header className="flex flex-col gap-1.5">
        <h1
          id="rec-hero-heading"
          aria-label={text('Gợi ý', 'Recommendations')}
          className="m-0 text-[28px] leading-[36px] font-bold tracking-[-0.02em] text-[var(--color-heading)] sm:text-[36px] sm:leading-[46px]"
        >
          {selectedLocationLabel
            ? text(`Gợi ý địa điểm tại ${selectedLocationLabel}`, `Recommendations in ${selectedLocationLabel}`)
            : text('Gợi ý địa điểm Việt Nam', 'Vietnam Recommendations')}
        </h1>
        <p className="m-0 text-[15px] leading-[22px] text-[var(--color-text-secondary)]">
          {placeCountSummary !== null
            ? text(
                `Khám phá ${placeCountSummary} địa điểm được xếp hạng kèm lý do phù hợp cho hành trình của bạn.`,
                `Explore ${placeCountSummary} places ranked with clear reasons tailored to your trip.`,
              )
            : text(
                'Trả lời 3 câu hỏi ngắn bên dưới để tìm điểm đến phù hợp nhất.',
                'Answer 3 quick questions below to find the best matching places.',
              )}
        </p>
      </header>

      {/* Top 3-question filter bar + FilterSheet */}
      <RecommendationFilters
        filters={filters}
        budgetBasis={budgetBasis}
        onBudgetBasisChange={setBudgetBasis}
        categories={categories}
        locationOptions={locationOptions}
        spaceReliability={spaceReliability}
        showMap={showMap}
        totalCount={rankedPlaces.length}
        catalogLoading={catalogLoading}
        catalogError={catalogError}
        onToggleMap={() => setShowMap(prev => !prev)}
        onChange={setFilters}
        onReset={() => {
          setFilters(INITIAL_FILTERS);
          setTopN(TOP_N_DEFAULT);
        }}
        onSearchSubmit={scrollToResults}
        externalModalOpen={filterDrawerOpen}
        onExternalModalOpenChange={setFilterDrawerOpen}
      />

      {/* Main Results */}
      <section id="rec-results" aria-label={text('Danh sách gợi ý địa điểm', 'Recommended places')} className="flex flex-col gap-4">
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeChips.map(chip => (
              <Badge key={chip.id} variant="info" className="gap-1.5 py-1 pl-2.5 pr-1">
                <span>{chip.label}</span>
                <Button
                  type="button"
                  variant="subtle"
                  size="icon"
                  icon="x"
                  aria-label={`${text('Bỏ', 'Remove')} ${chip.label}`}
                  onClick={chip.onRemove}
                  className="h-6 w-6 min-h-6 min-w-6 rounded-full"
                />
              </Badge>
            ))}
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => {
                setFilters(INITIAL_FILTERS);
                setTopN(TOP_N_DEFAULT);
              }}
            >
              {text('Xóa tất cả', 'Clear all')}
            </Button>
          </div>
        )}

        {rankingResponse && (rankingResponse.fallback || rankingResponse.degraded || rankingResponse.partial) && !rankingLoading && !rankingError && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-info-bg)] px-4 py-3 text-[14px] text-[var(--status-info-fg)]"
          >
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>
              {rankingResponse.fallback
                ? text(
                    'Đang hiển thị chế độ khám phá công khai ổn định do chưa đủ tín hiệu xếp hạng chi tiết cho truy vấn này.',
                    'Showing stable public discovery order because detailed ranking signals are currently unavailable for this query.',
                  )
                : rankingResponse.partial
                  ? text(
                      `Chỉ hiển thị ${rankingResponse.total_returned} địa điểm đã qua xác minh công khai ở thời điểm hiện tại.`,
                      `Showing ${rankingResponse.total_returned} verified public places currently available.`,
                    )
                  : text(
                      'Một số tín hiệu xếp hạng tạm thời không khả dụng; hệ thống đã tự động cân bằng trên các thành phần còn lại.',
                      'Some ranking signals are temporarily unavailable; scores were rebalanced across available components.',
                    )}
            </span>
          </div>
        )}

        {serviceDeferred ? (
          <EmptyState
            title={text('Dịch vụ gợi ý đang tạm tắt', 'Recommendations are currently paused')}
            description={text(
              'Tính năng xếp hạng gợi ý đang tạm tắt (VITE_AI_ENABLED=false trên frontend hoặc AI_ENABLED=false trên Gateway). Hãy bật AI_ENABLED=true trên Gateway và bỏ VITE_AI_ENABLED=false để sử dụng.',
              'Recommendation ranking is currently paused (VITE_AI_ENABLED=false on frontend or AI_ENABLED=false on Gateway).',
            )}
            action={
              <Button variant="primary" onClick={() => onNavigate('Khám phá')}>
                {text('Khám phá danh mục điểm đến', 'Browse destinations')}
              </Button>
            }
          />
        ) : rankingError ? (
          <ErrorState message={rankingError} onRetry={() => void executeRanking(filters)} />
        ) : rankingLoading ? (
          <div
            aria-busy="true"
            aria-label={text('Đang tải danh sách gợi ý', 'Loading recommendations')}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
          >
            {Array.from({ length: 6 }, (_, idx) => (
              <Skeleton key={idx} className="h-[380px] w-full rounded-[20px]" />
            ))}
          </div>
        ) : rankedPlaces.length === 0 ? (
          <EmptyState
            title={text('Không có địa điểm phù hợp bộ lọc bắt buộc hiện tại', 'No destinations match the current hard filters')}
            description={text(
              'Hệ thống không tự động nới lỏng điều kiện bắt buộc. Hãy thử mở rộng phạm vi địa bàn, bán kính khoảng cách hoặc ngân sách tối đa.',
              'Hard constraints are never silently relaxed. Try broadening the destination scope, distance radius, or maximum budget.',
            )}
            action={
              <Button variant="primary" onClick={() => setFilters(INITIAL_FILTERS)}>
                {text('Xóa bộ lọc để xem lại', 'Reset filters')}
              </Button>
            }
          />
        ) : showMap ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start">
            <div className="flex flex-col gap-3">
              {rankedPlaces.map(item => (
                <div
                  key={item.placeId}
                  data-place-id={item.placeId}
                  ref={node => registerCardRef(item.placeId, node)}
                >
                  <RecommendationCard
                    item={item}
                    variant="compact"
                    isFavorite={favoriteIds.has(item.placeId)}
                    isHighlighted={highlightedPlaceId === item.placeId}
                    feedbackState={feedbackSent[item.placeId]}
                    busy={isBusy}
                    onSelect={place => void handleSelectPlace(place)}
                    onToggleFavorite={id => void handleToggleFavorite(id)}
                    onAddToTrip={place => handleOpenAddToTrip(place)}
                    onFeedback={handleCardFeedback}
                    onHover={id => setHighlightedPlaceId(id ?? '')}
                  />
                </div>
              ))}
            </div>

            <aside
              aria-label={text('Bản đồ địa điểm được xếp hạng', 'Map of ranked places')}
              className="flex flex-col gap-2 lg:sticky lg:top-[92px]"
            >
              <Card kind="panel" className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-heading)]">
                  <span className="flex items-center gap-1.5">
                    <Icon name="map" size={15} />
                    {text(`Bản đồ ${mapPoints.length} điểm có tọa độ`, `Map of ${mapPoints.length} geocoded places`)}
                  </span>
                  <Button variant="link" size="sm" onClick={() => setShowMap(false)}>
                    {text('Đóng bản đồ', 'Close map')}
                  </Button>
                </div>
                <div className="h-[520px]">
                  <InteractiveMap
                    points={mapPoints}
                    selectedId={highlightedPlaceId}
                    enableClustering={true}
                    className="h-full rounded-none border-0"
                    onSelect={id => {
                      setHighlightedPlaceId(id);
                      const found = rankedPlaces.find(r => r.placeId === id);
                      if (found) void handleSelectPlace(found.place);
                    }}
                  />
                </div>
              </Card>
            </aside>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {pagedPlaces.map(item => (
                <div
                  key={item.placeId}
                  data-place-id={item.placeId}
                  ref={node => registerCardRef(item.placeId, node)}
                >
                  <RecommendationCard
                    item={item}
                    variant="catalog"
                    isFavorite={favoriteIds.has(item.placeId)}
                    isHighlighted={highlightedPlaceId === item.placeId}
                    feedbackState={feedbackSent[item.placeId]}
                    busy={isBusy}
                    onSelect={place => void handleSelectPlace(place)}
                    onToggleFavorite={id => void handleToggleFavorite(id)}
                    onAddToTrip={place => handleOpenAddToTrip(place)}
                    onFeedback={handleCardFeedback}
                    onHover={id => setHighlightedPlaceId(id ?? '')}
                  />
                </div>
              ))}
            </div>

            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={handlePageChange}
              ariaLabel={text('Phân trang kết quả', 'Results pagination')}
              className="pt-2"
            />

            {rankingResponse && rankingResponse.candidate_count > rankedPlaces.length && topN < 50 && safePage === totalPages && (
              <div className="flex justify-center pt-1">
                <Button variant="outline" size="md" icon="chevronDown" onClick={() => setTopN(current => Math.min(50, current + 16))}>
                  {text('Tải thêm kết quả xếp hạng (tối đa 50)', 'Load more ranked results (up to 50)')}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <AddToTripModal
        place={tripTargetPlace}
        travel={travel}
        recommendationRequestId={rankingResponse?.recommendation_request_id ?? null}
        onClose={() => setTripTargetPlace(null)}
        onNavigateToAccount={() => onNavigate('Tài khoản')}
        onOpenTrip={() => onNavigate('Chuyến đi')}
      />
    </div>
  );
}
