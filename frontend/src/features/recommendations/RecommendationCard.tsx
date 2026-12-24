import { useEffect, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Resource } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { Button, Icon } from '../../shared/ui';
import { placeImageCandidates } from '../places/media';
import type { RankedRecommendation } from './recommendation-engine';

export type RecommendationCardVariant = 'catalog' | 'lead' | 'featured' | 'dispatch' | 'compact';

interface RecommendationCardProps {
  item: RankedRecommendation;
  variant?: RecommendationCardVariant;
  isFavorite: boolean;
  isHighlighted: boolean;
  feedbackState?: 'ACCEPT' | 'SKIP';
  busy: boolean;
  onSelect: (place: Resource) => void;
  onToggleFavorite: (placeId: string) => void;
  onAddToTrip: (place: Resource) => void;
  onFeedback?: (placeId: string, action: 'ACCEPT' | 'SKIP') => void;
  onHover?: (placeId: string | null) => void;
}

function categoryFallbackIcon(label: string): string {
  const raw = label.toLowerCase();
  if (/ăn|ẩm thực|nhà hàng|food|restaurant|cuisine/.test(raw)) return 'food';
  if (/cà phê|coffee|cafe|tea/.test(raw)) return 'coffee';
  if (/di sản|lịch sử|bảo tàng|chùa|đền|museum|heritage|temple|building|hotel/.test(raw)) return 'building';
  if (/núi|đèo|hang|mountain|hill|peak/.test(raw)) return 'mountains';
  if (/công viên|rừng|biển|đảo|thiên nhiên|nature|park|beach|eco/.test(raw)) return 'leaf';
  return 'compass';
}

export function RecommendationCard({
  item,
  variant = 'catalog',
  isFavorite,
  isHighlighted,
  feedbackState,
  busy,
  onSelect,
  onToggleFavorite,
  onAddToTrip,
  onFeedback,
  onHover,
}: RecommendationCardProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const candidates = placeImageCandidates(item.place);
  const candidateKey = candidates.join('|');
  const [imageIndex, setImageIndex] = useState(0);

  useEffect(() => {
    setImageIndex(0);
  }, [candidateKey]);

  const imageUrl = candidates[imageIndex] ?? '';
  const hasPhoto = Boolean(imageUrl);
  const provinceText = typeof item.place.province === 'string' && item.place.province.trim()
    ? item.place.province.trim()
    : '';
  const conciseLocation = provinceText || item.address || text('Việt Nam', 'Vietnam');
  const distanceOrCategory =
    item.distanceKm !== null
      ? item.distanceKm < 1
        ? `${Math.round(item.distanceKm * 1000)} m`
        : `${item.distanceKm.toFixed(1)} km`
      : item.categoryLabel;

  const priceLabel = (() => {
    const min = item.minPrice;
    const max = item.maxPrice;
    if (min === null && max === null) return text('Chưa cập nhật', 'Not updated');
    if ((min ?? 0) === 0 && (max ?? 0) === 0) return text('Miễn phí', 'Free');
    const base = min ?? max ?? 0;
    if (base === 0) return text('Miễn phí', 'Free');
    return `${text('Từ', 'From')} ${formatCurrency(base, item.currency)}`;
  })();

  const handleImageError = () => {
    setImageIndex(current => (current + 1 < candidates.length ? current + 1 : candidates.length));
  };

  const renderFavoriteButton = (className?: string) => (
    <Button
      variant="subtle"
      size="icon"
      disabled={busy}
      aria-pressed={isFavorite}
      aria-label={
        isFavorite
          ? text(`Bỏ yêu thích ${item.name}`, `Remove ${item.name} from favorites`)
          : text(`Lưu yêu thích ${item.name}`, `Save ${item.name} to favorites`)
      }
      onClick={event => {
        event.stopPropagation();
        onToggleFavorite(item.placeId);
      }}
      className={cn(
        'min-h-11 min-w-11 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/95 text-[var(--color-heading)] shadow-[var(--shadow-card)] hover:bg-[var(--color-surface)]',
        isFavorite && 'text-[var(--action-danger-bg)]',
        className,
      )}
    >
      <Icon name="heart" size={18} weight={isFavorite ? 'fill' : 'regular'} />
    </Button>
  );

  // Compact variant for Map split view
  if (variant === 'compact') {
    return (
      <article
        onMouseEnter={() => onHover?.(item.placeId)}
        onMouseLeave={() => onHover?.(null)}
        onClick={event => {
          if ((event.target as HTMLElement).closest('button, a')) return;
          onSelect(item.place);
        }}
        className={cn(
          'st-place-card flex cursor-pointer items-stretch gap-3 overflow-hidden rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
          isHighlighted && 'border-[var(--color-link)] bg-[var(--selection-bg)]/40 ring-2 ring-[var(--color-link)]',
        )}
      >
        <div className="aspect-square w-24 shrink-0 overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
          {hasPhoto ? (
            <img
              src={imageUrl}
              alt={item.name}
              width={160}
              height={160}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="st-place-card-img h-full w-full object-cover"
              onError={handleImageError}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[var(--color-text-secondary)]" aria-hidden="true">
              <Icon name={categoryFallbackIcon(item.categoryLabel)} size={24} weight="light" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-1 py-0.5 pr-1">
          <div className="flex flex-col gap-0.5">
            <span className="truncate text-[12px] font-semibold text-[var(--color-link)]">
              #{item.rank} · {distanceOrCategory}
            </span>
            <h3 className="m-0 line-clamp-2 text-[15px] leading-[21px] font-bold text-[var(--color-heading)]">
              {item.name}
            </h3>
            <span className="flex items-center gap-1 truncate text-[12px] text-[var(--color-text-secondary)]">
              <Icon name="pin" size={12} className="shrink-0" />
              <span className="truncate">{conciseLocation}</span>
            </span>
          </div>
          {item.reasons.length > 0 && (
            <p className="m-0 flex items-center gap-1 truncate text-[12px] text-[var(--selection-fg)]">
              <Icon name="sparkle" size={12} className="shrink-0" />
              <span className="truncate">{item.reasons[0]}</span>
            </p>
          )}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[13px] font-semibold tabular-nums text-[var(--color-text-primary)]">{priceLabel}</span>
            <div className="flex items-center gap-1">
              {renderFavoriteButton('h-9 w-9 min-h-9 min-w-9')}
              <Button variant="secondary" size="sm" icon="plus" disabled={busy} onClick={() => onAddToTrip(item.place)}>
                {text('Chuyến đi', 'Trip')}
              </Button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Catalog Grid Card — unified with PlaceCard (4:3 photo, no scrim, visible reasons, no % score)
  return (
    <article
      onMouseEnter={() => onHover?.(item.placeId)}
      onMouseLeave={() => onHover?.(null)}
      onClick={event => {
        if ((event.target as HTMLElement).closest('button, a')) return;
        onSelect(item.place);
      }}
      className={cn(
        'st-place-card flex h-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
        isHighlighted && 'border-[var(--color-link)] ring-2 ring-[var(--color-link)]',
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
        {hasPhoto ? (
          <img
            src={imageUrl}
            alt={item.name}
            width={480}
            height={360}
            loading={item.rank <= 6 ? 'eager' : 'lazy'}
            fetchPriority={item.rank <= 3 ? 'high' : 'auto'}
            decoding="async"
            referrerPolicy="no-referrer"
            className="st-place-card-img h-full w-full object-cover"
            onError={handleImageError}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--color-text-secondary)]" aria-hidden="true">
            <Icon name={categoryFallbackIcon(item.categoryLabel)} size={38} weight="light" />
          </div>
        )}
        {renderFavoriteButton('absolute right-2 top-2')}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2 text-[12px] leading-[18px]">
          <span className="truncate font-semibold text-[var(--color-link)]">{distanceOrCategory}</span>
          <span className="shrink-0 font-semibold tabular-nums text-[var(--color-text-secondary)]">#{item.rank}</span>
        </div>

        <h3 className="m-0 line-clamp-2 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
          {item.name}
        </h3>

        <p className="m-0 flex items-center gap-1.5 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
          <Icon name="pin" size={14} className="shrink-0" />
          <span className="truncate">{conciseLocation}</span>
        </p>

        {/* Visible recommendation reasons */}
        {item.reasons.length > 0 && (
          <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0" aria-label={text('Lý do gợi ý', 'Recommendation reasons')}>
            {item.reasons.slice(0, 2).map((reason, idx) => (
              <li
                key={idx}
                className="flex items-start gap-1.5 rounded-[8px] bg-[var(--selection-bg)] px-2.5 py-1 text-[12px] leading-[18px] text-[var(--selection-fg)]"
              >
                <Icon name="sparkle" size={13} className="mt-0.5 shrink-0" />
                <span className="line-clamp-2">{reason}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-[13px]">
          {item.rating !== null && item.rating > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--color-heading)]">
              <Icon name="star" size={14} weight="fill" className="text-[var(--action-primary-bg)]" />
              {item.rating.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')}
              {item.reviewCount > 0 && (
                <span className="font-normal text-[var(--color-text-secondary)]">({item.reviewCount})</span>
              )}
            </span>
          ) : (
            <span className="text-[var(--color-text-secondary)]">{text('Chưa có đánh giá', 'No ratings yet')}</span>
          )}
          <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{priceLabel}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5">
          {onFeedback && (
            <div className="flex items-center gap-1" role="group" aria-label={text('Phản hồi gợi ý', 'Recommendation feedback')}>
              <Button
                variant={feedbackState === 'ACCEPT' ? 'secondary' : 'subtle'}
                size="sm"
                aria-pressed={feedbackState === 'ACCEPT'}
                onClick={() => onFeedback(item.placeId, 'ACCEPT')}
                className="rec-feedback-btn min-h-9 px-2.5 text-[12px]"
              >
                {text('Phù hợp', 'Relevant')}
              </Button>
              <Button
                variant={feedbackState === 'SKIP' ? 'secondary' : 'subtle'}
                size="sm"
                aria-pressed={feedbackState === 'SKIP'}
                onClick={() => onFeedback(item.placeId, 'SKIP')}
                className="rec-feedback-btn min-h-9 px-2.5 text-[12px]"
              >
                {text('Bỏ qua', 'Skip')}
              </Button>
            </div>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon="plus"
            disabled={busy}
            onClick={() => onAddToTrip(item.place)}
            className="ml-auto min-h-9 px-3 text-[12px]"
          >
            {text('Thêm vào chuyến', 'Add to trip')}
          </Button>
        </div>
      </div>
    </article>
  );
}
