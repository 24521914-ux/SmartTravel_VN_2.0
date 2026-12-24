import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Resource } from '../../shared/api';
import { FilterSheet } from '../../shared/patterns/FilterSheet';
import { Badge, Button, FormField, Icon, Input, Label } from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import { RadioGroup, RadioGroupItem } from '../../shared/ui/RadioGroup';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { Slider } from '../../shared/ui/Slider';
import { searchAddress, type GeocodedPlace } from '../places/geocoding';
import {
  BUDGET_TIER_OPTIONS,
  COMPANION_OPTIONS,
  EXPERIENCE_OPTIONS,
  MIN_RATING_OPTIONS,
  RADIUS_OPTIONS_KM,
  VISIT_TIME_SLOTS,
  localizedName,
  normalizeText,
  type BudgetTier,
  type CompanionType,
  type ExperienceKey,
  type LocationOption,
  type MinRatingOption,
  type RecommendationFilterState,
  type SpaceReliability,
  type SpaceType,
  type VisitTimeSlot,
} from './recommendation-engine';

const SLIDER_MAX_VND = 2_000_000;
const SLIDER_STEP_VND = 50_000;
const ANY_SENTINEL = '__ANY__';

interface RecommendationFiltersProps {
  filters: RecommendationFilterState;
  budgetBasis?: 'PER_PERSON' | 'PER_VISIT' | 'OFFERING';
  onBudgetBasisChange?: (basis: 'PER_PERSON' | 'PER_VISIT' | 'OFFERING') => void;
  categories: Resource[];
  locationOptions: LocationOption[];
  spaceReliability: SpaceReliability;
  showMap: boolean;
  totalCount: number;
  catalogLoading?: boolean;
  catalogError?: string;
  onToggleMap: () => void;
  onChange: (next: RecommendationFilterState) => void;
  onReset: () => void;
  onSearchSubmit?: () => void;
  externalModalOpen?: boolean;
  onExternalModalOpenChange?: (open: boolean) => void;
}

const DISTINCT_EXPERIENCE_LABELS: Record<ExperienceKey, { vi: string; en: string }> = {
  sea_view: { vi: 'Ngắm biển & đảo', en: 'Coastal & sea view' },
  mountain: { vi: 'Núi rừng & cao nguyên', en: 'Highlands & mountains' },
  quiet: { vi: 'Không gian yên tĩnh', en: 'Quiet atmosphere' },
  sunset: { vi: 'Điểm ngắm hoàng hôn', en: 'Sunset viewpoints' },
  street_food: { vi: 'Ẩm thực đường phố', en: 'Street food culture' },
  heritage: { vi: 'Kiến trúc cổ & di tích', en: 'Historic architecture' },
};

export function RecommendationFilters({
  filters,
  budgetBasis = 'PER_PERSON',
  onBudgetBasisChange,
  categories,
  locationOptions,
  spaceReliability,
  showMap,
  totalCount,
  catalogLoading = false,
  catalogError = '',
  onToggleMap,
  onChange,
  onReset,
  onSearchSubmit,
  externalModalOpen,
  onExternalModalOpenChange,
}: RecommendationFiltersProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const modalOpen = externalModalOpen ?? internalModalOpen;
  const setModalOpen = (next: boolean) => {
    setInternalModalOpen(next);
    onExternalModalOpenChange?.(next);
  };

  const [locationDropdownOpen, setLocationDropdownOpen] = useState(false);
  const locationBoxRef = useRef<HTMLDivElement>(null);

  // Origin search state inside FilterSheet
  const [originQuery, setOriginQuery] = useState('');
  const [originSuggestions, setOriginSuggestions] = useState<GeocodedPlace[]>([]);
  const [originLoading, setOriginLoading] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState('');

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (locationBoxRef.current && !locationBoxRef.current.contains(event.target as Node)) {
        setLocationDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const trimmed = originQuery.trim();
    if (trimmed.length < 3) {
      setOriginSuggestions([]);
      setOriginLoading(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setOriginLoading(true);
      try {
        const results = await searchAddress(trimmed);
        if (!cancelled) setOriginSuggestions(results);
      } catch {
        if (!cancelled) setOriginSuggestions([]);
      } finally {
        if (!cancelled) setOriginLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [originQuery, modalOpen]);

  const filteredLocations = useMemo(() => {
    const q = normalizeText(filters.locationQuery);
    if (!q) return locationOptions.slice(0, 10);
    return locationOptions.filter(opt => opt.searchText.includes(q)).slice(0, 10);
  }, [filters.locationQuery, locationOptions]);

  const selectedLocationOption = useMemo(
    () =>
      locationOptions.find(
        opt =>
          (opt.kind === 'geo' && opt.id === filters.geographicUnitId) ||
          (opt.kind === 'destination' && opt.id === filters.destinationId),
      ) ?? null,
    [locationOptions, filters.geographicUnitId, filters.destinationId],
  );

  // Deduplicate categories by normalized label so no duplicates appear
  const dedupedCategories = useMemo(() => {
    const seen = new Set<string>();
    const out: Resource[] = [];
    for (const cat of categories) {
      const id = String(cat.category_id ?? cat.id ?? '');
      const label = localizedName(cat, locale);
      if (!id || !label) continue;
      const key = normalizeText(label);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cat);
    }
    return out;
  }, [categories, locale]);

  const experienceItems = useMemo(
    () =>
      EXPERIENCE_OPTIONS.map(exp => {
        const distinct = DISTINCT_EXPERIENCE_LABELS[exp.key];
        return { key: exp.key, label: locale === 'en' ? distinct.en : distinct.vi };
      }),
    [locale],
  );

  // Secondary filters inside FilterSheet
  const sheetFilterCount = useMemo(() => {
    let count = 0;
    if (filters.categoryId) count += 1;
    count += filters.experiences.length;
    if (filters.minPrice || filters.maxPrice) count += 1;
    if (filters.spaceType && spaceReliability.trusted) count += 1;
    if (filters.minRating) count += 1;
    if (filters.origin) count += 1;
    return count;
  }, [filters, spaceReliability.trusted]);

  const toggleCategory = (id: string) => {
    onChange({
      ...filters,
      categoryId: filters.categoryId === id ? '' : id,
    });
  };

  const toggleExperience = (key: ExperienceKey) => {
    const exists = filters.experiences.includes(key);
    onChange({
      ...filters,
      experiences: exists
        ? filters.experiences.filter(item => item !== key)
        : [...filters.experiences, key],
    });
  };

  const selectLocation = (opt: LocationOption) => {
    onChange({
      ...filters,
      locationQuery: opt.label,
      geographicUnitId: opt.kind === 'geo' ? opt.id : '',
      destinationId: opt.kind === 'destination' ? opt.id : '',
    });
    setLocationDropdownOpen(false);
  };

  const clearLocation = () => {
    onChange({
      ...filters,
      locationQuery: '',
      geographicUnitId: '',
      destinationId: '',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocationDropdownOpen(false);
    if (filters.locationQuery.trim() && !filters.destinationId && !filters.geographicUnitId) {
      const q = normalizeText(filters.locationQuery);
      const exact = locationOptions.find(opt => opt.searchText.includes(q));
      if (exact) {
        onChange({
          ...filters,
          locationQuery: exact.label,
          geographicUnitId: exact.kind === 'geo' ? exact.id : '',
          destinationId: exact.kind === 'destination' ? exact.id : '',
        });
      }
    }
    onSearchSubmit?.();
  };

  const handleUseMyLocation = () => {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError(text('Trình duyệt không hỗ trợ định vị GPS.', 'Browser does not support geolocation.'));
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setGeoBusy(false);
        onChange({
          ...filters,
          origin: {
            label: text('Vị trí hiện tại của bạn', 'Your current location'),
            // UC09-1: round GPS to 3 decimals for privacy
            latitude: Math.round(pos.coords.latitude * 1000) / 1000,
            longitude: Math.round(pos.coords.longitude * 1000) / 1000,
            source: 'geolocation',
          },
          radiusKm: filters.radiusKm || '5',
        });
      },
      () => {
        setGeoBusy(false);
        setGeoError(
          text(
            'Không thể lấy vị trí hiện tại. Hãy chọn địa chỉ hoặc tâm thành phố bên dưới.',
            'Unable to access current location. Choose an address or city center below.',
          ),
        );
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  };

  const handleUseCityCenter = () => {
    setGeoError('');
    const loc = selectedLocationOption;
    if (loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
      onChange({
        ...filters,
        origin: {
          label: `${text('Tâm', 'Center of')} ${loc.label}`,
          latitude: loc.latitude,
          longitude: loc.longitude,
          source: 'city',
        },
        radiusKm: filters.radiusKm || '5',
      });
      return;
    }
    const fallback = locationOptions.find(opt => typeof opt.latitude === 'number' && typeof opt.longitude === 'number');
    if (fallback && typeof fallback.latitude === 'number' && typeof fallback.longitude === 'number') {
      onChange({
        ...filters,
        origin: {
          label: `${text('Tâm', 'Center of')} ${fallback.label}`,
          latitude: fallback.latitude,
          longitude: fallback.longitude,
          source: 'city',
        },
        radiusKm: filters.radiusKm || '5',
      });
    } else {
      setGeoError(text('Hãy chọn thành phố trước để lấy tâm thành phố.', 'Select a city first to use its center.'));
    }
  };

  const parsedMin = filters.minPrice.trim() ? Number(filters.minPrice) : 0;
  const parsedMax = filters.maxPrice.trim() ? Number(filters.maxPrice) : SLIDER_MAX_VND;
  const sliderMin = Number.isFinite(parsedMin) ? Math.max(0, Math.min(SLIDER_MAX_VND, parsedMin)) : 0;
  const sliderMax = Number.isFinite(parsedMax) ? Math.max(sliderMin, Math.min(SLIDER_MAX_VND, parsedMax)) : SLIDER_MAX_VND;

  const minBudgetNum = filters.minPrice.trim() ? Number(filters.minPrice) : null;
  const maxBudgetNum = filters.maxPrice.trim() ? Number(filters.maxPrice) : null;
  const budgetRangeInvalid =
    minBudgetNum !== null &&
    maxBudgetNum !== null &&
    Number.isFinite(minBudgetNum) &&
    Number.isFinite(maxBudgetNum) &&
    minBudgetNum > maxBudgetNum;

  const minSliderDisplay = sliderMin === 0 ? text('0 ₫', '0 VND') : formatCurrency(sliderMin, 'VND');
  const maxSliderDisplay =
    filters.maxPrice.trim() === '' || sliderMax >= SLIDER_MAX_VND
      ? `${formatCurrency(SLIDER_MAX_VND, 'VND')}+`
      : formatCurrency(sliderMax, 'VND');

  const handleResetAll = () => {
    onReset();
    setOriginQuery('');
    setOriginSuggestions([]);
    setGeoError('');
  };

  return (
    <section
      id="rec-discovery-bar"
      aria-label={text('Ba câu hỏi gợi ý địa điểm', 'Recommendation criteria')}
      className="rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_auto] lg:items-end">
        {/* Q1: Đi đâu */}
        <div className="rec-hero-input-wrap relative flex min-w-0 flex-col gap-1.5" ref={locationBoxRef}>
          <Label htmlFor="rec-where-input" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="pin" size={14} className="text-[var(--color-link)]" />
            <span>{text('1. Đi đâu?', '1. Where to?')}</span>
          </Label>
          <div className="relative flex items-center">
            <Input
              id="rec-where-input"
              type="text"
              className="rec-hero-input h-11 pr-10"
              value={filters.locationQuery}
              onFocus={() => setLocationDropdownOpen(true)}
              onKeyDown={e => {
                if (e.key === 'Escape') setLocationDropdownOpen(false);
              }}
              onChange={e => {
                onChange({
                  ...filters,
                  locationQuery: e.target.value,
                  geographicUnitId: '',
                  destinationId: '',
                });
                setLocationDropdownOpen(true);
              }}
              placeholder={text('Tỉnh/thành hoặc khu vực...', 'City or area...')}
              aria-label={text('Nhập thành phố hoặc điểm đến', 'Search destinations')}
              autoComplete="off"
            />
            {filters.locationQuery && (
              <Button
                type="button"
                variant="subtle"
                size="icon"
                icon="x"
                aria-label={text('Xóa điểm đến', 'Clear location')}
                onClick={clearLocation}
                className="absolute right-1 h-9 w-9 min-h-9 min-w-9"
              />
            )}
          </div>

          {locationDropdownOpen && (
            <div
              role="listbox"
              aria-label={text('Điểm đến gợi ý', 'Suggested destinations')}
              className="absolute left-0 right-0 top-full z-[var(--z-popover)] mt-1.5 flex max-h-[260px] flex-col gap-1 overflow-y-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 shadow-[var(--shadow-dropdown)]"
            >
              {catalogLoading ? (
                <div className="px-3 py-2 text-[14px] text-[var(--color-text-secondary)]">
                  {text('Đang tải danh sách điểm đến…', 'Loading destinations…')}
                </div>
              ) : catalogError ? (
                <div className="px-3 py-2 text-[14px] text-[var(--status-error-fg)]">{catalogError}</div>
              ) : filteredLocations.length === 0 ? (
                <div className="px-3 py-2 text-[14px] text-[var(--color-text-secondary)]">
                  {text('Không tìm thấy địa bàn phù hợp.', 'No matching destination found.')}
                </div>
              ) : (
                filteredLocations.map(opt => {
                  const isSel =
                    (opt.kind === 'geo' && opt.id === filters.geographicUnitId) ||
                    (opt.kind === 'destination' && opt.id === filters.destinationId);
                  return (
                    <Button
                      key={`${opt.kind}-${opt.id}`}
                      type="button"
                      variant={isSel ? 'secondary' : 'subtle'}
                      size="sm"
                      role="option"
                      aria-selected={isSel}
                      onClick={() => selectLocation(opt)}
                      className="rec-loc-option h-auto justify-start py-2 text-left"
                    >
                      <Icon name="pin" size={14} className="shrink-0" />
                      <span className="flex min-w-0 flex-col items-start">
                        <strong className="truncate text-[14px] font-semibold text-[var(--color-heading)]">{opt.label}</strong>
                        {opt.countryLabel && (
                          <small className="text-[12px] font-normal text-[var(--color-text-secondary)]">{opt.countryLabel}</small>
                        )}
                      </span>
                    </Button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Q2: Khi nào / đi cùng ai */}
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="clock" size={14} className="text-[var(--color-link)]" />
            <span>{text('2. Khi nào / đi cùng ai?', '2. When / with whom?')}</span>
          </Label>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={filters.visitTime || ANY_SENTINEL}
              onValueChange={raw => onChange({ ...filters, visitTime: (raw === ANY_SENTINEL ? '' : raw) as VisitTimeSlot })}
            >
              <SelectTrigger aria-label={text('Thời điểm ghé thăm', 'Visit time')} className="h-11 w-full">
                <SelectValue placeholder={text('Khung giờ', 'Time')} />
              </SelectTrigger>
              <SelectContent>
                {VISIT_TIME_SLOTS.map(slot => (
                  <SelectItem key={slot.value || 'any'} value={slot.value || ANY_SENTINEL}>
                    {slot.value === ''
                      ? text('Mọi khung giờ', 'Any time')
                      : locale === 'en' ? slot.en : slot.vi}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={filters.companion || ANY_SENTINEL}
              onValueChange={raw => onChange({ ...filters, companion: (raw === ANY_SENTINEL ? '' : raw) as CompanionType })}
            >
              <SelectTrigger aria-label={text('Đi cùng ai', 'Companion')} className="h-11 w-full">
                <SelectValue placeholder={text('Đi cùng', 'With')} />
              </SelectTrigger>
              <SelectContent>
                {COMPANION_OPTIONS.map(comp => (
                  <SelectItem key={comp.value || 'any'} value={comp.value || ANY_SENTINEL}>
                    {locale === 'en' ? comp.en : comp.vi}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Q3: Ngân sách */}
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="rec-budget-select" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="price" size={14} className="text-[var(--color-link)]" />
            <span>{text('3. Ngân sách?', '3. Budget?')}</span>
          </Label>
          <Select
            value={filters.budgetTier || ANY_SENTINEL}
            onValueChange={raw =>
              onChange({
                ...filters,
                budgetTier: (raw === ANY_SENTINEL ? '' : raw) as BudgetTier,
              })
            }
          >
            <SelectTrigger id="rec-budget-select" aria-label={text('Ngân sách', 'Budget')} className="h-11 w-full">
              <SelectValue placeholder={text('Tất cả mức giá', 'Any budget')} />
            </SelectTrigger>
            <SelectContent>
              {BUDGET_TIER_OPTIONS.map(tier => (
                <SelectItem key={tier.value || 'any'} value={tier.value || ANY_SENTINEL}>
                  {locale === 'en' ? tier.en : tier.vi}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Primary search + FilterSheet trigger + Map view toggle */}
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
          <Button type="submit" variant="primary" size="md" icon="search" className="h-11 flex-1 whitespace-nowrap lg:flex-none">
            {text('Tìm gợi ý', 'Search')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            icon="filter"
            aria-expanded={modalOpen}
            onClick={() => setModalOpen(true)}
            className="h-11 whitespace-nowrap"
          >
            <span>{text('Bộ lọc', 'Filters')}</span>
            {sheetFilterCount > 0 && (
              <Badge variant="primary" className="tabular-nums">
                {sheetFilterCount}
              </Badge>
            )}
          </Button>
          <Button
            type="button"
            variant={showMap ? 'secondary' : 'outline'}
            size="md"
            icon="map"
            aria-pressed={showMap}
            onClick={onToggleMap}
            className="h-11 whitespace-nowrap"
          >
            {showMap ? text('Ẩn bản đồ', 'Hide map') : text('Bản đồ', 'Map')}
          </Button>
        </div>
      </form>

      {/* Secondary Filters inside FilterSheet */}
      <FilterSheet
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={text('Bộ lọc chi tiết', 'Detailed filters')}
        description={text(
          'Tinh chỉnh loại hình, trải nghiệm, ngân sách và bán kính tìm kiếm.',
          'Refine place types, experiences, budget range, and search radius.',
        )}
        appliedCount={sheetFilterCount}
        resultCount={totalCount}
        onReset={handleResetAll}
        applyDisabled={budgetRangeInvalid}
      >
        <div className="flex flex-col gap-6">
          {/* Categories */}
          {dedupedCategories.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                {text('Loại hình địa điểm', 'Place types')}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={text('Loại hình địa điểm', 'Place types')}>
                {dedupedCategories.map(cat => {
                  const id = String(cat.category_id ?? cat.id ?? '');
                  const label = localizedName(cat, locale);
                  const checked = filters.categoryId === id;
                  return (
                    <label
                      key={id}
                      className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]"
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggleCategory(id)} />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Experiences (deduplicated distinct wording) */}
          <section className="flex flex-col gap-2.5 border-t border-[var(--color-border)] pt-5">
            <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
              {text('Bầu không khí & trải nghiệm', 'Experiences & vibe')}
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={text('Trải nghiệm ưu tiên', 'Preferred experiences')}>
              {experienceItems.map(exp => {
                const checked = filters.experiences.includes(exp.key);
                return (
                  <label
                    key={exp.key}
                    className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]"
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggleExperience(exp.key)} />
                    <span>{exp.label}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Budget range + basis */}
          <section className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5">
            <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
              {text('Ngân sách chi tiết', 'Detailed budget')}
            </h3>
            {onBudgetBasisChange && (
              <RadioGroup
                value={budgetBasis}
                onValueChange={v => onBudgetBasisChange(v as 'PER_PERSON' | 'PER_VISIT' | 'OFFERING')}
                className="flex flex-wrap gap-3"
                aria-label={text('Đơn vị tính giá', 'Price basis')}
              >
                {([
                  ['PER_PERSON', 'VND / người', 'VND / person'],
                  ['PER_VISIT', 'VND / lượt', 'VND / visit'],
                  ['OFFERING', 'Theo dịch vụ', 'Per offering'],
                ] as const).map(([val, vi, en]) => (
                  <label key={val} className="flex cursor-pointer items-center gap-2 text-[14px]">
                    <RadioGroupItem value={val} />
                    <span>{text(vi, en)}</span>
                  </label>
                ))}
              </RadioGroup>
            )}
            <div className="flex items-center justify-between text-[13px] font-semibold tabular-nums text-[var(--color-heading)]">
              <span>{minSliderDisplay}</span>
              <span>{maxSliderDisplay}</span>
            </div>
            <Slider
              min={0}
              max={SLIDER_MAX_VND}
              step={SLIDER_STEP_VND}
              value={[sliderMin, sliderMax]}
              thumbLabels={[text('Ngân sách tối thiểu', 'Minimum budget'), text('Ngân sách tối đa', 'Maximum budget')]}
              onValueChange={([nextMin, nextMax]) => {
                onChange({
                  ...filters,
                  budgetTier: '',
                  minPrice: nextMin <= 0 ? '' : String(nextMin),
                  maxPrice: nextMax >= SLIDER_MAX_VND ? '' : String(nextMax),
                });
              }}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField id="sheet-min-price" label={text('Tối thiểu (VND)', 'Min (VND)')}>
                <Input
                  id="sheet-min-price"
                  type="number"
                  min={0}
                  step={10000}
                  placeholder="0"
                  value={filters.minPrice}
                  onChange={e => onChange({ ...filters, minPrice: e.target.value })}
                />
              </FormField>
              <FormField id="sheet-max-price" label={text('Tối đa (VND)', 'Max (VND)')}>
                <Input
                  id="sheet-max-price"
                  type="number"
                  min={0}
                  step={10000}
                  placeholder="500000"
                  value={filters.maxPrice}
                  onChange={e => onChange({ ...filters, maxPrice: e.target.value })}
                />
              </FormField>
            </div>
            {budgetRangeInvalid && (
              <p className="m-0 text-[13px] font-medium text-[var(--status-error-fg)]">
                {text('Mức tối thiểu đang lớn hơn mức tối đa.', 'Minimum budget cannot exceed maximum budget.')}
              </p>
            )}
            <p className="m-0 text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
              {text(
                'Khi đặt giới hạn ngân sách, địa điểm chưa có thông tin giá sẽ bị loại (không coi là miễn phí).',
                'When a budget limit is set, places with unknown prices are excluded rather than treated as free.',
              )}
            </p>
          </section>

          {/* Indoor / Outdoor (only when reliable) */}
          {spaceReliability.trusted && (
            <section className="flex flex-col gap-2.5 border-t border-[var(--color-border)] pt-5">
              <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                {text('Không gian', 'Space')}
              </h3>
              <RadioGroup
                value={filters.spaceType || ANY_SENTINEL}
                onValueChange={raw => onChange({ ...filters, spaceType: (raw === ANY_SENTINEL ? '' : raw) as SpaceType })}
                className="flex flex-wrap gap-4"
              >
                <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                  <RadioGroupItem value={ANY_SENTINEL} />
                  <span>{text('Tất cả', 'Any')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                  <RadioGroupItem value="INDOOR" />
                  <span>{text('Trong nhà', 'Indoor')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                  <RadioGroupItem value="OUTDOOR" />
                  <span>{text('Ngoài trời', 'Outdoor')}</span>
                </label>
              </RadioGroup>
            </section>
          )}

          {/* Minimum rating */}
          <section className="flex flex-col gap-2.5 border-t border-[var(--color-border)] pt-5">
            <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
              {text('Đánh giá tối thiểu', 'Minimum rating')}
            </h3>
            <RadioGroup
              value={filters.minRating || ANY_SENTINEL}
              onValueChange={raw => onChange({ ...filters, minRating: (raw === ANY_SENTINEL ? '' : raw) as MinRatingOption })}
              className="grid grid-cols-2 gap-2"
            >
              {MIN_RATING_OPTIONS.map(opt => (
                <label
                  key={opt.value || 'any'}
                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--color-border)] px-3 py-2 text-[14px]"
                >
                  <RadioGroupItem value={opt.value || ANY_SENTINEL} />
                  <span>{locale === 'en' ? opt.en : opt.vi}</span>
                </label>
              ))}
            </RadioGroup>
          </section>

          {/* Distance from origin */}
          <section className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5">
            <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
              {text('Khoảng cách từ điểm xuất phát', 'Distance from origin')}
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" icon="crosshair" disabled={geoBusy} onClick={handleUseMyLocation}>
                {geoBusy ? text('Đang định vị...', 'Locating...') : text('Vị trí của tôi', 'My location')}
              </Button>
              <Button type="button" variant="outline" size="sm" icon="compass" onClick={handleUseCityCenter}>
                {text('Tâm thành phố', 'City center')}
              </Button>
            </div>
            <div className="flex flex-col gap-1.5">
              <Input
                type="text"
                placeholder={text('Nhập địa chỉ xuất phát (vd: Bến Thành, Hồ Hoàn Kiếm...)', 'Enter starting address...')}
                value={originQuery}
                onChange={e => setOriginQuery(e.target.value)}
                aria-label={text('Địa chỉ xuất phát', 'Origin address')}
              />
              {originLoading && (
                <span className="text-[12px] text-[var(--color-text-secondary)]">{text('Đang tìm...', 'Searching...')}</span>
              )}
            </div>
            {originSuggestions.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {originSuggestions.map(item => (
                  <Button
                    key={item.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    icon="pin"
                    className="h-auto justify-start py-2 text-left"
                    onClick={() => {
                      onChange({
                        ...filters,
                        origin: {
                          label: item.address || item.name,
                          latitude: item.latitude,
                          longitude: item.longitude,
                          source: 'geocoder',
                        },
                        radiusKm: filters.radiusKm || '5',
                      });
                      setOriginQuery(item.address || item.name);
                      setOriginSuggestions([]);
                    }}
                  >
                    <span className="truncate">{item.address || item.name}</span>
                  </Button>
                ))}
              </div>
            )}
            {geoError && <p className="m-0 text-[13px] text-[var(--status-error-fg)]">{geoError}</p>}
            {filters.origin && (
              <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--color-heading)]">
                    <Icon name="pin" size={14} className="shrink-0" />
                    <span className="truncate">{filters.origin.label}</span>
                  </span>
                  <Button
                    type="button"
                    variant="subtle"
                    size="sm"
                    onClick={() => onChange({ ...filters, origin: null, radiusKm: '' })}
                  >
                    {text('Bỏ mốc', 'Clear')}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={text('Bán kính tìm kiếm', 'Search radius')}>
                  {RADIUS_OPTIONS_KM.map(km => {
                    const active = (filters.radiusKm || '5') === km;
                    return (
                      <Button
                        key={km}
                        type="button"
                        variant={active ? 'secondary' : 'outline'}
                        size="sm"
                        aria-pressed={active}
                        onClick={() => onChange({ ...filters, radiusKm: km })}
                      >
                        {km} km
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      </FilterSheet>
    </section>
  );
}
