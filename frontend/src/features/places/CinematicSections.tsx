import { useEffect, useRef, useState } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { Button, Card, CardContent, Icon } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';

export function CommunityStories({ travel, places }: { travel: TravelClient; places: Resource[] }) {
  const { locale, text } = useAppPreferences();
  const [reviews, setReviews] = useState<Resource[]>([]);
  const [state, setState] = useState<'empty' | 'loading' | 'ready' | 'error'>('empty');
  const [activeIndex, setActiveIndex] = useState(0);
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const containerRef = useRef<HTMLDivElement>(null);

  const ids = places
    .filter(p => p.source !== 'geofabrik-osm')
    .slice(0, 4)
    .map(p => String(p.place_id ?? p.id))
    .join(',');

  useEffect(() => {
    if (nearViewport || typeof IntersectionObserver === 'undefined') return;
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    let cancelled = false;
    setReviews([]);
    setActiveIndex(0);
    if (!ids) {
      setState('empty');
      return;
    }
    if (!nearViewport) {
      setState('loading');
      return;
    }
    setState('loading');
    void Promise.allSettled(ids.split(',').map(id => travel.reviews(id))).then(results => {
      if (cancelled) return;
      const loaded = results
        .flatMap(r => (r.status === 'fulfilled' ? r.value.items ?? [] : []))
        .filter(r => typeof r.content === 'string' && r.content.trim() !== '')
        .slice(0, 6);
      setReviews(loaded);
      setState(results.every(r => r.status === 'rejected') ? 'error' : 'ready');
    });
    return () => {
      cancelled = true;
    };
  }, [travel, ids, nearViewport]);

  const current = reviews.length ? reviews[activeIndex % reviews.length] : null;
  const authorName = String(current?.author_name ?? text('Du khách SmartTravel', 'SmartTravel Traveler'));
  const authorInitial = authorName.trim().charAt(0).toUpperCase() || 'S';
  const rawRating = current ? Number(current.rating ?? 5) : 5;
  const ratingValue = Number.isFinite(rawRating) ? Math.max(0, Math.min(5, rawRating)) : 5;
  const filledStars = Math.round(ratingValue);

  return (
    <div ref={containerRef} className="ev-testimonial community-stories" aria-labelledby="community-title">
      <h3 id="community-title" className="sr-only">
        {text('Chia sẻ từ cộng đồng du khách', 'Traveler community stories')}
      </h3>
      {current ? (
        <Card kind="panel" className="border-[var(--color-border)] bg-[var(--color-surface)]">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex items-center gap-1" aria-label={`${ratingValue} / 5`}>
                {[0, 1, 2, 3, 4].map(index => (
                  <span
                    key={index}
                    aria-hidden="true"
                    className={index < filledStars ? 'text-[var(--action-primary-bg)]' : 'text-[var(--color-border-control)]'}
                  >
                    <Icon name="star" size={16} weight={index < filledStars ? 'fill' : 'regular'} />
                  </span>
                ))}
              </div>
              <blockquote className="ev-testimonial-quote m-0 flex flex-col gap-3">
                <p className="m-0 text-[16px] leading-[24px] text-[var(--color-text-primary)]">
                  “{String(current.content)}”
                </p>
                <footer className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--selection-bg)] text-[14px] font-bold text-[var(--selection-fg)]"
                  >
                    {authorInitial}
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <strong className="truncate text-[14px] font-semibold text-[var(--color-heading)]">
                      {authorName}
                    </strong>
                    <span className="text-[12px] text-[var(--color-text-secondary)]">
                      {ratingValue.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')} / 5 ·{' '}
                      {text('Đánh giá thực từ cộng đồng', 'Verified traveler note')}
                    </span>
                  </div>
                </footer>
              </blockquote>
            </div>

            {reviews.length > 1 && (
              <div className="ev-testimonial-nav flex shrink-0 items-center gap-2" aria-label={text('Chuyển đánh giá', 'Switch review')}>
                <Button
                  variant="outline"
                  size="icon"
                  icon="arrowLeft"
                  aria-label={text('Đánh giá trước', 'Previous review')}
                  onClick={() => setActiveIndex(prev => (prev - 1 + reviews.length) % reviews.length)}
                />
                <Button
                  variant="outline"
                  size="icon"
                  icon="arrow"
                  aria-label={text('Đánh giá tiếp theo', 'Next review')}
                  onClick={() => setActiveIndex(prev => (prev + 1) % reviews.length)}
                />
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <p className="m-0 text-[14px] text-[var(--color-text-secondary)]" role="status">
          {state === 'loading'
            ? text('Đang tải những câu chuyện…', 'Loading traveler notes…')
            : state === 'error'
              ? text(
                  'Chưa tải được chia sẻ cộng đồng. Bạn có thể đọc đánh giá trong từng điểm đến.',
                  'Community stories could not be loaded. You can read reviews inside each destination.',
                )
              : text(
                  'Chưa có chia sẻ để hiển thị. Mở một điểm đến để đọc hoặc gửi đánh giá của bạn.',
                  'No stories to show yet. Open a destination to read or leave a review.',
                )}
        </p>
      )}
    </div>
  );
}
