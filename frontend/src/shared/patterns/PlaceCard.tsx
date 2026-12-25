import { useEffect, useState, type ReactNode } from 'react';
import type { Resource } from '../api';
import { placeImageCandidates } from '../../features/places/media';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Button, Icon } from '../ui';

export interface PlaceCardProps {
  place: Resource;
  isFavorite?: boolean;
  onToggleFavorite?: (place: Resource, nextState: boolean) => Promise<void>;
  onSelect?: (place: Resource) => void;
  busy?: boolean;
  favoriteDisabled?: boolean;
  variant?: 'default' | 'compact' | 'voyage';
  selected?: boolean;
  footerSlot?: ReactNode;
  imagePriority?: 'high' | 'auto';
  tabIndex?: number;
  className?: string;
}

function categoryFallbackIcon(place: Resource): string {
  const raw = String(
    place.category_name_vi ?? place.category_name ?? place.category_name_en ?? place.category ?? place.category_id ?? '',
  ).toLowerCase();
  if (/ăn|ẩm thực|nhà hàng|food|restaurant|cuisine|dining/.test(raw)) return 'food';
  if (/cà phê|coffee|café|cafe|drink|tea/.test(raw)) return 'coffee';
  if (/di sản|lịch sử|bảo tàng|chùa|đền|nhà thờ|kiến trúc|museum|heritage|history|temple|building|hotel|stay|lưu trú/.test(raw))
    return 'building';
  if (/núi|đèo|hang|động|mountain|hill|cave|peak/.test(raw)) return 'mountains';
  if (/công viên|rừng|vườn|sinh thái|nature|thiên nhiên|park|garden|eco|beach|biển|đảo|leaf/.test(raw))
    return 'leaf';
  if (/bộ sưu tập|khu vực|phố|chợ|market|street|district|layers/.test(raw)) return 'layers';
  return 'compass';
}

export function PlaceCard({
  place,
  isFavorite = false,
  onToggleFavorite,
  onSelect,
  busy = false,
  favoriteDisabled = false,
  variant = 'default',
  selected = false,
  footerSlot,
  imagePriority = 'auto',
  tabIndex,
  className,
}: PlaceCardProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const [favorite, setFavorite] = useState(isFavorite);
  useEffect(() => {
    setFavorite(isFavorite);
  }, [isFavorite]);

  const [toggling, setToggling] = useState(false);
  const [imageIndex, setImageIndex] = useState(0);

  const placeId = String(place.id ?? place.place_id ?? '');
  const imageCandidates = placeImageCandidates(place);
  const candidateKey = imageCandidates.join('|');
  useEffect(() => {
    setImageIndex(0);
  }, [placeId, candidateKey]);

  const name = String(
    locale === 'en'
      ? place.name_en ?? place.name ?? place.title ?? text('Điểm đến chưa có tên', 'Unnamed destination')
      : place.name_vi ?? place.name ?? place.title ?? 'Điểm đến chưa có tên',
  );
  const address = typeof place.address === 'string' ? place.address : '';
  const categoryLabel =
    typeof place.category_name === 'string'
      ? String(locale === 'en' ? place.category_name_en ?? place.category_name : place.category_name)
      : '';

  const rawRating = place.rating ?? place.average_rating ?? place.rating_avg;
  const ratingValue = rawRating === null || rawRating === undefined || rawRating === '' ? null : Number(rawRating);
  const rating =
    ratingValue !== null && Number.isFinite(ratingValue) && ratingValue >= 0 && ratingValue <= 5 ? ratingValue : null;
  const rawReviewCount = Number(place.review_count ?? place.rating_count ?? 0);
  const reviewCount = Number.isFinite(rawReviewCount) && rawReviewCount > 0 ? rawReviewCount : 0;

  const rawMinPrice = place.price_min ?? place.price;
  const minPrice =
    rawMinPrice === null || rawMinPrice === undefined || rawMinPrice === '' ? null : Number(rawMinPrice);
  const rawMaxPrice = place.price_max;
  const maxPrice =
    rawMaxPrice === null || rawMaxPrice === undefined || rawMaxPrice === '' ? null : Number(rawMaxPrice);
  const currency = typeof place.currency === 'string' ? place.currency : 'VND';

  const priceLabel =
    minPrice === null || !Number.isFinite(minPrice)
      ? text('Chưa cập nhật', 'Not updated')
      : minPrice === 0 && (maxPrice === null || maxPrice === 0)
        ? text('Miễn phí', 'Free')
        : maxPrice !== null && Number.isFinite(maxPrice) && maxPrice > minPrice
          ? `${formatCurrency(minPrice, currency)} – ${formatCurrency(maxPrice, currency)}`
          : `${text('Từ', 'From')} ${formatCurrency(minPrice, currency)}`;

  const imageUrl = imageCandidates[imageIndex] ?? '';
  const isCompact = variant === 'compact';

  async function handleFavoriteClick() {
    if (toggling || busy || favoriteDisabled || !onToggleFavorite) return;
    setToggling(true);
    try {
      await onToggleFavorite(place, !favorite);
      setFavorite(!favorite);
    } catch {
      // Caller reports failure; retain last server-confirmed state.
    } finally {
      setToggling(false);
    }
  }

  function handleCardClick(target: HTMLElement) {
    if (busy || !onSelect) return;
    if (target.closest('button, a')) return;
    onSelect(place);
  }

  const fallbackBox = (
    <div
      className="flex h-full w-full items-center justify-center bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]"
      aria-hidden="true"
    >
      <Icon name={categoryFallbackIcon(place)} size={isCompact ? 28 : 38} weight="light" />
    </div>
  );

  const favoriteButton = onToggleFavorite ? (
    <Button
      variant="subtle"
      size="icon"
      aria-label={text(`${favorite ? 'Bỏ lưu' : 'Lưu'} ${name}`, `${favorite ? 'Remove' : 'Save'} ${name}`)}
      aria-pressed={favorite}
      disabled={busy || toggling || favoriteDisabled}
      className={cn(
        'absolute right-2 top-2 min-h-11 min-w-11 rounded-full border border-[var(--color-border)]',
        'bg-[var(--color-surface)]/95 text-[var(--color-heading)] shadow-[var(--shadow-card)]',
        'hover:bg-[var(--color-surface)]',
        favorite && 'text-[var(--action-danger-bg)]',
      )}
      onClick={event => {
        event.stopPropagation();
        void handleFavoriteClick();
      }}
    >
      <Icon name="heart" size={18} weight={favorite ? 'fill' : 'regular'} />
    </Button>
  ) : null;

  if (isCompact) {
    return (
      <article
        data-place-id={placeId}
        tabIndex={tabIndex}
        onClick={event => handleCardClick(event.target as HTMLElement)}
        className={cn(
          'place-card st-place-card group flex cursor-pointer items-stretch gap-3 overflow-hidden',
          'rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
          'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[3px]',
          selected && 'border-[var(--color-link)] bg-[var(--selection-bg)]/40 ring-2 ring-[var(--color-link)]',
          className,
        )}
      >
        <div className="relative aspect-square w-24 shrink-0 overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={name}
              width="240"
              height="240"
              loading={imagePriority === 'high' ? 'eager' : 'lazy'}
              fetchPriority={imagePriority}
              referrerPolicy="no-referrer"
              className="st-place-card-img h-full w-full object-cover"
              onError={() => setImageIndex(i => i + 1)}
            />
          ) : (
            fallbackBox
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-1 py-0.5 pr-1">
          <div className="flex flex-col gap-0.5">
            {categoryLabel && (
              <span className="truncate text-[12px] font-semibold text-[var(--color-link)]">
                {categoryLabel}
              </span>
            )}
            <h3 className="m-0 line-clamp-2 text-[15px] leading-[21px] font-bold text-[var(--color-heading)]">
              {name}
            </h3>
            {address && (
              <p className="m-0 flex items-center gap-1 truncate text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                <Icon name="pin" size={13} className="shrink-0" />
                <span className="truncate">{address}</span>
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="font-semibold text-[var(--color-text-primary)]">{priceLabel}</span>
            {rating !== null ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums text-[var(--color-heading)]">
                <Icon name="star" size={13} weight="fill" className="text-[var(--action-primary-bg)]" />
                {rating.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')}
              </span>
            ) : null}
          </div>
          {footerSlot && <div className="mt-1 flex items-center justify-between gap-2">{footerSlot}</div>}
        </div>
      </article>
    );
  }

  return (
    <article
      data-place-id={placeId}
      tabIndex={tabIndex}
      onClick={event => handleCardClick(event.target as HTMLElement)}
      className={cn(
        'place-card st-place-card group flex min-w-0 flex-col overflow-hidden',
        'rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[3px]',
        onSelect && !busy && 'cursor-pointer',
        selected && 'border-[var(--color-link)] bg-[var(--selection-bg)]/40 ring-2 ring-[var(--color-link)]',
        className,
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            width="640"
            height="480"
            loading={imagePriority === 'high' ? 'eager' : 'lazy'}
            fetchPriority={imagePriority}
            referrerPolicy="no-referrer"
            className="st-place-card-img h-full w-full object-cover"
            onError={() => setImageIndex(i => i + 1)}
          />
        ) : (
          fallbackBox
        )}
        {favoriteButton}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2 pt-3">
        {categoryLabel && (
          <span className="text-[12px] leading-[18px] font-semibold text-[var(--color-link)]">
            {categoryLabel}
          </span>
        )}
        <h3 className="m-0 line-clamp-2 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
          {name}
        </h3>
        {address && (
          <p className="m-0 flex items-center gap-1.5 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
            <Icon name="pin" size={14} className="shrink-0" />
            <span className="truncate">{address}</span>
          </p>
        )}

        <div className="mt-1 flex items-center gap-2 text-[13px] leading-[18px]">
          {rating !== null ? (
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--color-heading)]">
              <Icon name="star" size={14} weight="fill" className="text-[var(--action-primary-bg)]" />
              {rating.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')}
              {reviewCount > 0 && (
                <span className="font-normal text-[var(--color-text-secondary)]">
                  ({reviewCount.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')})
                </span>
              )}
            </span>
          ) : (
            <span className="text-[var(--color-text-secondary)]">
              {text('Chưa có đánh giá', 'Not rated')}
            </span>
          )}
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5">
          <span className="text-[14px] leading-[20px] font-semibold tabular-nums text-[var(--color-text-primary)]">
            {priceLabel}
          </span>
          <Button
            variant="link"
            size="sm"
            disabled={busy}
            className="min-h-9 px-0 text-[14px]"
            onClick={event => {
              event.stopPropagation();
              onSelect?.(place);
            }}
          >
            {text('Xem chi tiết', 'Details')}
            <Icon name="arrow" size={15} />
          </Button>
        </div>
        {footerSlot && <div className="pt-1">{footerSlot}</div>}
      </div>
    </article>
  );
}
