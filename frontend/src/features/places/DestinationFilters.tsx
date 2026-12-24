import { useEffect, type FormEvent } from 'react';
import type { Resource } from '../../shared/api';
import { Badge, Button, Icon, Input, Label } from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { useAppPreferences } from '../../app/providers/AppPreferences';

const ALL_SENTINEL = '__ALL__';

interface Props {
  query: string;
  onQueryChange: (value: string) => void;
  filters: Record<string, string>;
  onFiltersChange: (filters: Record<string, string>) => void;
  destinations: Resource[];
  geographicUnits: Resource[];
  appliedCount: number;
  onSubmit: (event: FormEvent) => void;
  onReset: () => void;
  busy: boolean;
}

export function DestinationFilters({
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  destinations,
  geographicUnits,
  appliedCount,
  onSubmit,
  onReset,
  busy,
}: Props) {
  const { locale, text } = useAppPreferences();
  const update = (key: string, value: string) => onFiltersChange({ ...filters, [key]: value });
  const unitsById = new Map(geographicUnits.map(unit => [String(unit.geographic_unit_id ?? unit.id), unit]));
  const displayName = (row: Resource) => String(locale === 'en' ? row.name_en ?? row.name : row.name_vi ?? row.name);
  const byName = (a: Resource, b: Resource) => displayName(a).localeCompare(displayName(b), locale);
  const provinces = geographicUnits.filter(unit => unit.level === 'PROVINCE').sort(byName);
  const provinceId = filters.geographicUnitId ?? '';

  const belongsToProvince = (id: string) => {
    if (id === provinceId) return false;
    const seen = new Set<string>();
    let unit = unitsById.get(id);
    while (unit?.parent_id && !seen.has(id)) {
      seen.add(id);
      id = String(unit.parent_id);
      if (id === provinceId) return true;
      unit = unitsById.get(id);
    }
    return false;
  };

  const areas = provinceId
    ? destinations
        .filter(destination => {
          const scopes = destination.geographic_unit_ids;
          return (
            !['INACTIVE', 'ARCHIVED'].includes(String(destination.status)) &&
            Array.isArray(scopes) &&
            scopes.length > 0 &&
            scopes.every(id => belongsToProvince(String(id)))
          );
        })
        .sort(byName)
    : [];

  const validProvince = provinces.some(unit => String(unit.geographic_unit_id ?? unit.id) === provinceId);
  const validArea = areas.some(area => String(area.destination_id ?? area.id) === filters.destinationId);

  useEffect(() => {
    if (provinceId && !validProvince) onFiltersChange({ ...filters, geographicUnitId: '', destinationId: '' });
    else if (filters.destinationId && !validArea) onFiltersChange({ ...filters, destinationId: '' });
  }, [filters, onFiltersChange, provinceId, validProvince, validArea]);

  const chooseProvince = (rawValue: string) => {
    const value = rawValue === ALL_SENTINEL ? '' : rawValue;
    if (value !== provinceId) onFiltersChange({ ...filters, geographicUnitId: value, destinationId: '' });
  };

  const advancedCount = ['minPrice', 'maxPrice', 'minRating', 'lat', 'lon', 'radiusM'].filter(key => filters[key]).length;
  const canReset = Boolean(query || Object.values(filters).some(Boolean) || appliedCount);

  return (
    <form
      className="destination-finder flex flex-col gap-3"
      role="search"
      aria-label={text('Tìm điểm đến', 'Find destinations')}
      onSubmit={onSubmit}
      onInvalidCapture={event => {
        const details = (event.target as HTMLElement).closest('details');
        if (details) details.open = true;
      }}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)_auto] lg:items-end">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="finder-province" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="pin" size={14} className="text-[var(--color-link)]" />
            <span>{text('Tỉnh/thành', 'Province')}</span>
          </Label>
          <Select value={provinceId || ALL_SENTINEL} onValueChange={chooseProvince}>
            <SelectTrigger id="finder-province" aria-label={text('Tỉnh thành', 'Province')} className="h-11 w-full">
              <SelectValue placeholder={text('Tất cả tỉnh thành', 'All provinces')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SENTINEL}>{text('Tất cả tỉnh thành', 'All provinces')}</SelectItem>
              {provinces.map(row => {
                const id = String(row.geographic_unit_id ?? row.id);
                return (
                  <SelectItem key={id} value={id}>
                    {String(locale === 'en' ? row.name_en ?? row.name : row.name_vi ?? row.name)}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="finder-area" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="map" size={14} className="text-[var(--color-link)]" />
            <span>{text('Khu vực du lịch', 'Travel area')}</span>
          </Label>
          <Select
            value={filters.destinationId || ALL_SENTINEL}
            onValueChange={raw => update('destinationId', raw === ALL_SENTINEL ? '' : raw)}
            disabled={!provinceId || !areas.length}
          >
            <SelectTrigger id="finder-area" aria-label={text('Khu vực du lịch', 'Travel area')} className="h-11 w-full">
              <SelectValue
                placeholder={
                  !provinceId
                    ? text('Chọn tỉnh thành trước', 'Choose a province first')
                    : !areas.length
                      ? text('Chưa có khu vực', 'No areas available')
                      : text('Tất cả khu vực', 'All travel areas')
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SENTINEL}>
                {!provinceId
                  ? text('Chọn tỉnh thành trước', 'Choose a province first')
                  : !areas.length
                    ? text('Chưa có khu vực', 'No areas available')
                    : text('Tất cả khu vực', 'All travel areas')}
              </SelectItem>
              {areas.map(row => {
                const id = String(row.destination_id ?? row.id);
                return (
                  <SelectItem key={id} value={id}>
                    {String(locale === 'en' ? row.name_en ?? row.name : row.name_vi ?? row.name)}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="destination-search" className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-heading)]">
            <Icon name="search" size={14} className="text-[var(--color-link)]" />
            <span>{text('Tên địa điểm', 'Place name')}</span>
          </Label>
          <Input
            id="destination-search"
            type="search"
            placeholder={text('Thử tìm Hội An, Ninh Bình...', 'Try Hoi An, Ninh Binh...')}
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            className="h-11 w-full"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          icon="search"
          disabled={busy}
          className="h-11 w-full whitespace-nowrap lg:w-auto"
        >
          {text('Tìm điểm đến', 'Search places')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <details className="finder-advanced group w-full sm:w-auto">
          <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-[10px] px-2 py-1 text-[14px] font-semibold text-[var(--color-link)] transition-colors hover:bg-[var(--selection-bg)] [&::-webkit-details-marker]:hidden">
            <Icon name="filter" size={16} />
            <span>{text('Bộ lọc nâng cao', 'More filters')}</span>
            {advancedCount > 0 && (
              <Badge variant="primary" className="tabular-nums">
                {advancedCount}
              </Badge>
            )}
            <Icon name="chevronDown" size={14} className="transition-transform duration-150 group-open:rotate-180" />
          </summary>

          <div className="mt-3 flex flex-col gap-4 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-min-price">{text('Giá tối thiểu (₫)', 'Minimum price (₫)')}</Label>
                <Input
                  id="finder-min-price"
                  type="number"
                  min="0"
                  placeholder={text('Không giới hạn', 'No minimum')}
                  value={filters.minPrice ?? ''}
                  onChange={event => update('minPrice', event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-max-price">{text('Giá tối đa (₫)', 'Maximum price (₫)')}</Label>
                <Input
                  id="finder-max-price"
                  type="number"
                  min={filters.minPrice || '0'}
                  placeholder={text('Không giới hạn', 'No maximum')}
                  value={filters.maxPrice ?? ''}
                  onChange={event => update('maxPrice', event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-min-rating">{text('Đánh giá tối thiểu', 'Minimum rating')}</Label>
                <Select
                  value={filters.minRating || ALL_SENTINEL}
                  onValueChange={raw => update('minRating', raw === ALL_SENTINEL ? '' : raw)}
                >
                  <SelectTrigger id="finder-min-rating" aria-label={text('Đánh giá tối thiểu', 'Minimum rating')} className="h-11 w-full">
                    <SelectValue placeholder={text('Tất cả đánh giá', 'Any rating')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_SENTINEL}>{text('Tất cả đánh giá', 'Any rating')}</SelectItem>
                    {[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map(rating => (
                      <SelectItem key={rating} value={String(rating)}>
                        {rating.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')} {text('sao trở lên', 'stars and up')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-[var(--color-border)] pt-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-lat">{text('Vĩ độ', 'Latitude')}</Label>
                <Input
                  id="finder-lat"
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  placeholder="10.7769"
                  value={filters.lat ?? ''}
                  required={Boolean(filters.lon || filters.radiusM)}
                  onChange={event => update('lat', event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-lon">{text('Kinh độ', 'Longitude')}</Label>
                <Input
                  id="finder-lon"
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  placeholder="106.7009"
                  value={filters.lon ?? ''}
                  required={Boolean(filters.lat || filters.radiusM)}
                  onChange={event => update('lon', event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="finder-radius">{text('Bán kính (m)', 'Radius (m)')}</Label>
                <Input
                  id="finder-radius"
                  type="number"
                  min="1"
                  placeholder="5000"
                  value={filters.radiusM ?? ''}
                  required={Boolean(filters.lat || filters.lon)}
                  onChange={event => update('radiusM', event.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[13px] text-[var(--color-text-secondary)]">
                {text('Các lựa chọn được áp dụng khi bạn tìm kiếm.', 'Filters are applied when you search.')}
              </span>
              <Button type="submit" variant="secondary" size="sm" icon="arrow" disabled={busy}>
                {text('Áp dụng bộ lọc', 'Apply filters')}
              </Button>
            </div>
          </div>
        </details>

        <div className="ml-auto flex items-center gap-3 text-[13px] text-[var(--color-text-secondary)]" aria-live="polite">
          <span>
            {appliedCount
              ? text(`${appliedCount} điều kiện đang áp dụng`, `${appliedCount} filters active`)
              : text('Khám phá theo cách của bạn', 'Explore your way')}
          </span>
          <Button
            type="button"
            variant="subtle"
            size="sm"
            icon="refresh"
            onClick={onReset}
            disabled={busy || !canReset}
          >
            {text('Đặt lại', 'Reset')}
          </Button>
        </div>
      </div>
    </form>
  );
}
