import { useEffect, useState } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { cachedFirstPlacesPage } from '../places/catalogCache';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Icon, Input } from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { EmptyState } from '../../shared/patterns/EmptyState';
import { placeImageCandidates } from '../places/media';
import type { ActivityType } from './tripDateUtils';

export interface TripAddPlaceSheetProps {
  travel: TravelClient;
  categories: Resource[];
  suggestedPlace?: Resource | null;
  hasActiveDay: boolean;
  disabled: boolean;
  onAddPlace: (place: Resource, suggestedActivityType?: ActivityType) => Promise<void>;
}

export function suggestActivityTypeForPlace(
  place: Resource,
  categories: Resource[],
): ActivityType {
  const catIds = new Set<string>();
  if (typeof place.category_id === 'string') catIds.add(place.category_id);
  if (Array.isArray(place.category_ids)) {
    for (const cid of place.category_ids) {
      if (typeof cid === 'string') catIds.add(cid);
    }
  }
  const catText = categories
    .filter(c => catIds.has(String(c.category_id ?? c.id ?? '')))
    .map(c => `${String(c.name ?? '')} ${String(c.name_vi ?? '')} ${String(c.name_en ?? '')}`)
    .join(' ');
  const combined = `${String(place.name ?? '')} ${String(place.name_vi ?? '')} ${String(place.name_en ?? '')} ${catText}`.toLowerCase();
  if (/cafe|cà phê|coffee|bakery|trà sữa|tiệm bánh/.test(combined)) return 'CAFE';
  if (/khách sạn|hotel|resort|homestay|lưu trú|hostel/.test(combined)) return 'STAY';
  if (/ăn sáng|bữa sáng|breakfast|phở sáng/.test(combined)) return 'BREAKFAST';
  if (/bữa tối|ăn tối|dinner/.test(combined)) return 'DINNER';
  if (/nhà hàng|quán ăn|ẩm thực|ăn uống|restaurant|dining|food/.test(combined)) return 'LUNCH';
  return 'VISIT';
}

const ALL_CAT = '__all__';

export function TripAddPlaceSheet({
  travel,
  categories,
  suggestedPlace,
  hasActiveDay,
  disabled,
  onAddPlace,
}: TripAddPlaceSheetProps) {
  const { locale, text } = useAppPreferences();
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState(ALL_CAT);
  const [places, setPlaces] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState('');

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const page =
          !query.trim() && categoryId === ALL_CAT
            ? await cachedFirstPlacesPage(travel, 24)
            : await travel.places(query, {
                categoryId: categoryId === ALL_CAT ? undefined : categoryId,
                limit: 24,
              });
        if (!active) return;
        const list = [...page.items];
        if (suggestedPlace) {
          const sid = String(suggestedPlace.place_id ?? suggestedPlace.id ?? '');
          if (sid && !list.some(p => String(p.place_id ?? p.id ?? '') === sid)) {
            list.unshift(suggestedPlace);
          }
        }
        setPlaces(list);
      } catch (err) {
        if (active) setError((err as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    }, query.trim() ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [travel, query, categoryId, suggestedPlace]);

  async function handleAdd(place: Resource) {
    const pid = String(place.place_id ?? place.id ?? '');
    if (!pid || disabled) return;
    setAddingId(pid);
    try {
      await onAddPlace(place, suggestActivityTypeForPlace(place, categories));
    } finally {
      setAddingId('');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {!hasActiveDay && (
        <div className="flex flex-col gap-2 rounded-[14px] bg-[var(--status-warning-bg)] p-3.5 text-[13px] text-[var(--status-warning-fg)]">
          <span>
            {text(
              'Chuyến đi chưa có ngày đang mở để thêm địa điểm.',
              'No active day is available for adding stops.',
            )}
          </span>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <div className="relative">
          <Input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={text('Tìm địa điểm trong Catalog…', 'Search Catalog places…')}
            aria-label={text('Tìm địa điểm', 'Search places')}
          />
        </div>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger aria-label={text('Lọc theo danh mục', 'Filter by category')}>
            <SelectValue placeholder={text('Tất cả danh mục', 'All categories')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_CAT}>{text('Tất cả danh mục', 'All categories')}</SelectItem>
            {categories.map(cat => {
              const id = String(cat.category_id ?? cat.id ?? '');
              if (!id) return null;
              return (
                <SelectItem key={id} value={id}>
                  {String(locale === 'en' ? cat.name_en ?? cat.name : cat.name_vi ?? cat.name)}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      {error && (
        <p role="alert" className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] text-[var(--status-error-fg)]">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="m-0 py-6 text-center text-[13px] text-[var(--color-text-secondary)]">
          {text('Đang tìm địa điểm…', 'Searching places…')}
        </p>
      ) : places.length === 0 ? (
        <EmptyState
          title={text('Không tìm thấy địa điểm', 'No places found')}
          description={text('Thử từ khóa khác hoặc bỏ lọc danh mục.', 'Try another keyword or clear category filter.')}
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {places.map(place => {
            const pid = String(place.place_id ?? place.id ?? '');
            const name = String(locale === 'en' ? place.name_en ?? place.name : place.name_vi ?? place.name);
            const img = placeImageCandidates(place)[0] ?? '';
            return (
              <li
                key={pid}
                className="flex items-center gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5"
              >
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[10px] bg-[var(--color-surface-subtle)] flex items-center justify-center">
                  {img ? (
                    <img src={img} alt={name} className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <Icon name="compass" size={22} className="text-[var(--color-text-secondary)]" />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <strong className="truncate text-[14px] font-semibold text-[var(--color-heading)]">
                    {name}
                  </strong>
                  {typeof place.address === 'string' && place.address && (
                    <span className="truncate text-[12px] text-[var(--color-text-secondary)]">
                      {place.address}
                    </span>
                  )}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  disabled={!hasActiveDay || disabled || addingId === pid}
                  loading={addingId === pid}
                  onClick={() => void handleAdd(place)}
                >
                  <Icon name="plus" size={14} />
                  <span>{text('Thêm', 'Add')}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
