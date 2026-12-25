import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  Input,
  Label,
  RatingStars,
  Skeleton,
  Textarea,
} from '../../shared/ui';
import { Avatar, AvatarFallback } from '../../shared/ui/Avatar';
import type { TravelClient, Resource } from '../../shared/api';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { mediaUrl, placeImageCandidates } from './media';
import { hydratePlaceWithOpenData, loadOpenDataPlaces } from './osmCatalog';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { normalizeImageForUpload } from '../../shared/media/normalizeImageForUpload';

export interface PlaceDetailPageProps {
  place: Resource;
  travel: TravelClient;
  onBack: () => void;
  onAddToTrip?: (place: Resource) => void;
  busy?: boolean;
}

type SectionStatus = 'loading' | 'error' | 'empty' | 'ready';

interface SectionState {
  status: SectionStatus;
  items: Resource[];
  error: string;
}

interface ReviewAttachment {
  localId: string;
  file: File;
  previewUrl: string;
  status: 'pending' | 'uploading' | 'failed';
  error?: string;
}

const EMPTY_STATE: SectionState = { status: 'empty', items: [], error: '' };
const LOADING_STATE: SectionState = { status: 'loading', items: [], error: '' };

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

function extractReviewImageUrls(rev: Resource): Array<{ key: string; url: string }> {
  if (Array.isArray(rev.media) && rev.media.length > 0) {
    return rev.media
      .filter((entry): entry is Resource => Boolean(entry) && typeof entry === 'object')
      .map((entry, idx) => ({
        key: String(entry.media_id ?? entry.url ?? idx),
        url: typeof entry.url === 'string' ? entry.url : '',
      }))
      .filter(entry => entry.url.startsWith('/api/community/api/v1/review-media/') || /^https?:\/\//i.test(entry.url));
  }
  if (Array.isArray(rev.media_keys)) {
    return rev.media_keys
      .filter((key): key is string => typeof key === 'string' && key.trim() !== '')
      .map(key => {
        const trimmed = key.trim();
        // Never misroute Community review quarantine keys to Catalog /api/v1/media/.
        if (trimmed.startsWith('/api/community/api/v1/review-media/') || /^https?:\/\//i.test(trimmed)) {
          return { key: trimmed, url: trimmed };
        }
        const resolved = mediaUrl(trimmed);
        return resolved && !resolved.startsWith('/api/catalog/api/v1/media/')
          ? { key: trimmed, url: resolved }
          : { key: trimmed, url: '' };
      })
      .filter(entry => entry.url !== '');
  }
  return [];
}

export function PlaceDetailPage({ place, travel, onBack, onAddToTrip, busy = false }: PlaceDetailPageProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const { showToast } = useToast();
  const { isAuthenticated, user, apiClient } = useAuth();
  const [reviewsState, setReviewsState] = useState<SectionState>(EMPTY_STATE);
  const [offeringsState, setOfferingsState] = useState<SectionState>(EMPTY_STATE);
  const [isSaved, setIsSaved] = useState<boolean | null>(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewContent, setReviewContent] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [ownReview, setOwnReview] = useState<Resource | null>(null);
  const [pendingReviewId, setPendingReviewId] = useState<string | null>(null);
  const [reviewAttachments, setReviewAttachments] = useState<ReviewAttachment[]>([]);
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [imageIndex, setImageIndex] = useState(0);
  const [showPriceContribute, setShowPriceContribute] = useState(false);
  const [suggestedPrice, setSuggestedPrice] = useState('');
  const [submittingPrice, setSubmittingPrice] = useState(false);
  const [contributingPhoto, setContributingPhoto] = useState(false);
  const [photoContributed, setPhotoContributed] = useState(false);
  const [hydratedPlace, setHydratedPlace] = useState<Resource>(place);
  const attachmentsRef = useRef<ReviewAttachment[]>([]);
  const reviewsRequestRef = useRef(0);
  const offeringsRequestRef = useRef(0);

  attachmentsRef.current = reviewAttachments;

  useEffect(() => () => {
    for (const att of attachmentsRef.current) {
      URL.revokeObjectURL(att.previewUrl);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setHydratedPlace(place);
    if (placeImageCandidates(place, { allowEditorialLandmark: false }).length === 0) {
      void loadOpenDataPlaces().then(openData => {
        if (active && openData.length) {
          setHydratedPlace(hydratePlaceWithOpenData(place, openData));
        }
      });
    }
    return () => { active = false; };
  }, [place]);

  const placeId = String(hydratedPlace.id ?? hydratedPlace.place_id ?? '');
  const imageCandidates = placeImageCandidates(hydratedPlace);
  const imageCandidateKey = imageCandidates.join('|');
  const imageUrl = imageCandidates[imageIndex] ?? '';
  const name = String(
    locale === 'en'
      ? hydratedPlace.name_en ?? hydratedPlace.name ?? hydratedPlace.title ?? 'Destination details'
      : hydratedPlace.name_vi ?? hydratedPlace.name ?? hydratedPlace.title ?? 'Chi tiết địa điểm',
  );
  const address = String(hydratedPlace.address ?? text('Chưa có địa chỉ', 'Address unavailable'));
  const openingHours =
    typeof hydratedPlace.opening_hours === 'string' && hydratedPlace.opening_hours.trim()
      ? hydratedPlace.opening_hours.trim()
      : '';
  const rawRating = hydratedPlace.rating_avg ?? hydratedPlace.rating;
  const rating = rawRating == null || !Number.isFinite(Number(rawRating)) ? null : Number(rawRating);
  const reviewCount = Number(hydratedPlace.review_count ?? 0);
  const rawPrice = hydratedPlace.price_min ?? hydratedPlace.price;
  const minPrice = rawPrice == null || rawPrice === '' || !Number.isFinite(Number(rawPrice)) ? null : Number(rawPrice);
  const maxPrice = hydratedPlace.price_max == null || hydratedPlace.price_max === '' || !Number.isFinite(Number(hydratedPlace.price_max)) ? null : Number(hydratedPlace.price_max);
  const currency = String(hydratedPlace.currency ?? 'VND');
  const placePrice =
    minPrice === null
      ? text('Chưa cập nhật', 'Not updated')
      : minPrice === 0 && (maxPrice === null || maxPrice === 0)
        ? text('Miễn phí', 'Free')
        : maxPrice !== null && maxPrice > minPrice
          ? `${formatCurrency(minPrice, currency)} – ${formatCurrency(maxPrice, currency)}`
          : `${text('Từ', 'From')} ${formatCurrency(minPrice, currency)}`;
  const lat = Number(hydratedPlace.latitude);
  const lon = Number(hydratedPlace.longitude);
  const hasCoordinates =
    hydratedPlace.latitude != null &&
    hydratedPlace.longitude != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lon);

  useEffect(() => { setImageIndex(0); }, [placeId, imageCandidateKey]);

  const loadReviews = useCallback(async () => {
    const reqId = ++reviewsRequestRef.current;
    setReviewsState(LOADING_STATE);
    try {
      const reviewData = await travel.readAll('community', `/places/${encodeURIComponent(placeId)}/reviews`);
      if (reqId !== reviewsRequestRef.current) return;
      const items = reviewData.items ?? [];
      setReviewsState({ status: items.length > 0 ? 'ready' : 'empty', items, error: '' });
    } catch (error) {
      if (reqId !== reviewsRequestRef.current) return;
      setReviewsState({
        status: 'error',
        items: [],
        error: (error as Error).message || text('Không thể tải đánh giá.', 'Unable to load reviews.'),
      });
    }
  }, [placeId, travel, text]);

  const loadOfferings = useCallback(async () => {
    const reqId = ++offeringsRequestRef.current;
    setOfferingsState(LOADING_STATE);
    try {
      const offeringData = await travel.readAll('catalog', `/places/${encodeURIComponent(placeId)}/offerings`);
      if (reqId !== offeringsRequestRef.current) return;
      const items = offeringData.items ?? [];
      setOfferingsState({ status: items.length > 0 ? 'ready' : 'empty', items, error: '' });
    } catch (error) {
      if (reqId !== offeringsRequestRef.current) return;
      setOfferingsState({
        status: 'error',
        items: [],
        error: (error as Error).message || text('Không thể tải dịch vụ.', 'Unable to load offerings.'),
      });
    }
  }, [placeId, travel, text]);

  useEffect(() => {
    if (place.source === 'geofabrik-osm') {
      reviewsRequestRef.current += 1;
      offeringsRequestRef.current += 1;
      setReviewsState(EMPTY_STATE);
      setOfferingsState(EMPTY_STATE);
      return;
    }
    void loadReviews();
    void loadOfferings();
    return () => {
      reviewsRequestRef.current += 1;
      offeringsRequestRef.current += 1;
    };
  }, [placeId, place.source, loadReviews, loadOfferings]);

  useEffect(() => {
    let active = true;
    if (place.source === 'geofabrik-osm') {
      setIsSaved(false);
      return () => { active = false; };
    }
    setIsSaved(isAuthenticated ? null : false);
    if (isAuthenticated) {
      void travel.readAll('community', '/me/favorites').then(data => {
        if (active) setIsSaved(data.items.some(row => String(row.place_id ?? row.id) === placeId));
      }).catch(error => {
        if (active) showToast((error as Error).message || text('Không thể tải trạng thái yêu thích.', 'Could not load favorite status.'), 'error');
      });
    }
    return () => { active = false; };
  }, [travel, placeId, isAuthenticated, place.source, showToast, text]);

  async function handleToggleFavorite() {
    if (favoriteBusy || isSaved === null) return;
    if (place.source === 'geofabrik-osm') {
      showToast(
        text(
          'Điểm dữ liệu mở OSM chưa được đồng bộ vào Catalog nên chưa thể lưu yêu thích.',
          'This open-data OSM place is not yet synced to Catalog and cannot be saved to favorites.',
        ),
        'info',
      );
      return;
    }
    setFavoriteBusy(true);
    try {
      if (isSaved) {
        await travel.mutate('community', `/me/favorites/${encodeURIComponent(placeId)}`, {}, 'DELETE');
        setIsSaved(false);
        showToast(text(`Đã bỏ lưu ${name}`, `Removed ${name} from favorites`), 'info');
      } else {
        await travel.mutate('community', `/me/favorites/${encodeURIComponent(placeId)}`, {}, 'PUT');
        setIsSaved(true);
        showToast(text(`Đã lưu ${name} vào danh sách yêu thích`, `Saved ${name} to favorites`), 'success');
      }
    } catch (error) {
      showToast((error as Error).message || text('Không thể lưu thay đổi yêu thích.', 'Could not save favorite change.'), 'error');
    } finally { setFavoriteBusy(false); }
  }

  async function uploadSingleReviewAttachment(reviewId: string, attachment: ReviewAttachment): Promise<boolean> {
    setReviewAttachments(prev =>
      prev.map(item => item.localId === attachment.localId ? { ...item, status: 'uploading', error: undefined } : item),
    );
    try {
      const form = new FormData();
      form.set('file', attachment.file);
      await apiClient.request<Resource>(
        'community',
        `/api/v1/reviews/${encodeURIComponent(reviewId)}/media`,
        { method: 'POST', multipart: form },
      );
      setReviewAttachments(prev => {
        const target = prev.find(item => item.localId === attachment.localId);
        if (target) URL.revokeObjectURL(target.previewUrl);
        return prev.filter(item => item.localId !== attachment.localId);
      });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : text('Không tải được ảnh.', 'Failed to upload photo.');
      setReviewAttachments(prev =>
        prev.map(item => item.localId === attachment.localId ? { ...item, status: 'failed', error: message } : item),
      );
      return false;
    }
  }

  async function handleSubmitReview(e: FormEvent) {
    e.preventDefault();
    if (!reviewContent.trim()) return;
    setSubmittingReview(true);
    try {
      let createdId = pendingReviewId;
      let createdStatus = '';
      if (!createdId) {
        const created = await travel.review(placeId, reviewRating, reviewContent.trim(), []);
        createdId = String(created.review_id ?? created.id ?? '');
        createdStatus = String(created.status ?? '').toUpperCase();
        setOwnReview(createdStatus === 'APPROVED' ? null : created);
        setPendingReviewId(createdId || null);
      }

      const pendingFiles = [...reviewAttachments];
      let failedCount = 0;
      if (createdId && pendingFiles.length > 0) {
        for (const item of pendingFiles) {
          const ok = await uploadSingleReviewAttachment(createdId, item);
          if (!ok) failedCount += 1;
        }
      }

      if (createdStatus === 'APPROVED') {
        await loadReviews();
      }

      if (failedCount > 0) {
        showToast(
          text(
            `Đánh giá đã được đăng công khai, còn ${failedCount} ảnh chưa tải được. Bạn có thể bấm thử tải lại từng ảnh.`,
            `Review published, ${failedCount} photo(s) failed to upload. You can retry each failed photo.`,
          ),
          'info',
        );
      } else {
        showToast(
          text(
            'Đánh giá đã được đăng công khai. Ảnh đính kèm sẽ hiển thị sau khi được duyệt riêng.',
            'Review published. Attached photos will appear after separate moderation.',
          ),
          'success',
        );
        setReviewContent('');
        setPendingReviewId(null);
        setShowReviewForm(false);
      }
    } catch {
      showToast(text('Không thể gửi đánh giá. Vui lòng thử lại.', 'Could not submit review. Please try again.'), 'error');
    } finally {
      setSubmittingReview(false);
    }
  }

  async function retryReviewAttachment(localId: string) {
    if (!pendingReviewId) return;
    const target = reviewAttachments.find(item => item.localId === localId);
    if (!target) return;
    const ok = await uploadSingleReviewAttachment(pendingReviewId, target);
    if (ok) {
      const remaining = attachmentsRef.current.filter(item => item.localId !== localId);
      if (remaining.length === 0) {
        showToast(text('Đã tải đủ ảnh cho đánh giá!', 'All review photos uploaded!'), 'success');
        setReviewContent('');
        setPendingReviewId(null);
        setShowReviewForm(false);
      }
    }
  }

  function removeReviewAttachment(localId: string) {
    setReviewAttachments(previous => {
      const target = previous.find(item => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return previous.filter(item => item.localId !== localId);
    });
  }

  async function addReviewImage(file: File) {
    setPreparingMedia(true);
    try {
      const normalized = await normalizeImageForUpload(file);
      const previewUrl = URL.createObjectURL(normalized);
      setReviewAttachments(previous => [
        ...previous,
        { localId: crypto.randomUUID(), file: normalized, previewUrl, status: 'pending' },
      ]);
      showToast(
        text('Đã thêm ảnh xem trước. Ảnh sẽ được tải lên khi bạn gửi đánh giá.', 'Photo added. It will be uploaded when you submit the review.'),
        'info',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : text('Không xử lý được ảnh.', 'Could not process image.'), 'error');
    } finally {
      setPreparingMedia(false);
    }
  }

  async function contributePlacePhoto(file: File) {
    setContributingPhoto(true);
    try {
      const normalized = await normalizeImageForUpload(file);
      const form = new FormData();
      form.set('file', normalized);
      form.set('place_id', String(placeId));
      await apiClient.request<Resource>('catalog', '/api/v1/media', {
        method: 'POST',
        multipart: form,
        idempotencyKey: crypto.randomUUID(),
      });
      setPhotoContributed(true);
      showToast(
        text('Ảnh đã được tải lên hàng chờ quét và kiểm duyệt cho địa điểm này.', 'Photo uploaded to moderation queue for this place.'),
        'success',
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : text('Không tải được ảnh đóng góp.', 'Could not upload contributed photo.'),
        'error',
      );
    } finally {
      setContributingPhoto(false);
    }
  }

  async function submitPriceContribution(event: FormEvent) {
    event.preventDefault();
    const numeric = Number(suggestedPrice);
    if (!suggestedPrice.trim() || !Number.isFinite(numeric) || numeric < 0) return;
    setSubmittingPrice(true);
    try {
      await travel.mutate('community', '/contributions', {
        type: 'EDIT',
        target_id: placeId,
        expected_version: Number(place.version ?? 1),
        fields: { price: numeric, currency: 'VND' },
      });
      setShowPriceContribute(false);
      setSuggestedPrice('');
      showToast(text('Đã gửi đề xuất giá tham khảo, đang chờ kiểm duyệt.', 'Price suggestion submitted for moderation.'), 'success');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : text('Không gửi được đề xuất giá.', 'Could not submit price suggestion.'),
        'error',
      );
    } finally {
      setSubmittingPrice(false);
    }
  }

  async function editReview(event: FormEvent<HTMLFormElement>, review: Resource) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmittingReview(true);
    try {
      const updated = await travel.mutate<Resource>('community', `/reviews/${String(review.review_id ?? review.id)}`, {
        rating: Number(form.get('rating')),
        content: form.get('content'),
        media_keys: review.media_keys ?? [],
      }, 'PATCH', Number(review.version));
      setOwnReview(updated);
      await loadReviews();
      showToast(text('Đã sửa đánh giá, đang chờ kiểm duyệt.', 'Review updated and pending moderation.'), 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setSubmittingReview(false);
    }
  }

  async function deleteReview(review: Resource) {
    setSubmittingReview(true);
    try {
      await travel.mutate('community', `/reviews/${String(review.review_id ?? review.id)}`, undefined, 'DELETE', Number(review.version));
      if (ownReview && String(ownReview.review_id ?? ownReview.id) === String(review.review_id ?? review.id)) setOwnReview(null);
      await loadReviews();
      showToast(text('Đã xóa đánh giá.', 'Review deleted.'), 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setSubmittingReview(false);
    }
  }

  async function reportReview(event: FormEvent<HTMLFormElement>, review: Resource) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmittingReview(true);
    try {
      await travel.mutate('community', `/reviews/${String(review.review_id ?? review.id)}/reports`, { reason: form.get('reason') });
      showToast(text('Đã gửi báo cáo cho quản trị viên.', 'Report submitted to moderators.'), 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setSubmittingReview(false);
    }
  }

  function reviewEditor(review: Resource) {
    const rid = String(review.review_id ?? review.id);
    return (
      <form
        key={`${rid}-${String(review.version)}`}
        onSubmit={event => void editReview(event, review)}
        className="mt-3 flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
          <FormField id={`edit-rating-${rid}`} label={text('Số sao mới', 'New rating')}>
            <Input id={`edit-rating-${rid}`} name="rating" type="number" min="1" max="5" defaultValue={Number(review.rating)} required />
          </FormField>
          <FormField id={`edit-content-${rid}`} label={text('Nội dung đánh giá mới', 'Updated content')}>
            <Textarea id={`edit-content-${rid}`} name="content" defaultValue={String(review.content)} required maxLength={1024} rows={2} />
          </FormField>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={submittingReview}>
            {text('Lưu đánh giá', 'Save review')}
          </Button>
          <Button type="button" variant="danger" size="sm" disabled={submittingReview} onClick={() => void deleteReview(review)}>
            {text('Xóa đánh giá', 'Delete review')}
          </Button>
        </div>
      </form>
    );
  }

  const failedAttachmentsCount = reviewAttachments.filter(item => item.status === 'failed').length;

  return (
    <div data-ui-v2 className="place-detail-container st-container flex flex-col gap-6 pb-24 pt-6">
      {/* Top back button */}
      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" size="sm" icon="arrowLeft" onClick={onBack}>
          {text('Quay lại danh sách', 'Back to list')}
        </Button>
      </div>

      {/* 1. Hero Photo (stable aspect ratio, category-icon fallback) */}
      {imageUrl ? (
        <figure className="m-0 flex flex-col gap-2">
          <div className="aspect-[16/9] max-h-[440px] w-full overflow-hidden rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
            <img
              src={imageUrl}
              alt={name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={() => setImageIndex(index => index + 1)}
            />
          </div>
          {((typeof hydratedPlace.image_author === 'string' && hydratedPlace.image_author) ||
            (typeof hydratedPlace.image_license === 'string' && hydratedPlace.image_license)) && (
            <figcaption className="text-[12px] text-[var(--color-text-secondary)]">
              {text('Nguồn ảnh:', 'Photo:')} Wikimedia Commons
              {typeof hydratedPlace.image_author === 'string' && hydratedPlace.image_author ? ` · ${hydratedPlace.image_author}` : ''}
              {typeof hydratedPlace.image_license === 'string' && hydratedPlace.image_license ? ` (${hydratedPlace.image_license})` : ''}
            </figcaption>
          )}
        </figure>
      ) : (
        <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-6 text-center text-[var(--color-text-secondary)]">
          <Icon name={categoryFallbackIcon(hydratedPlace)} size={48} weight="light" />
          {isAuthenticated ? (
            <label
              htmlFor="place-photo-contribute"
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-[14px] font-semibold text-[var(--color-heading)] transition-colors hover:bg-[var(--selection-bg)]"
            >
              <Icon name="plus" size={15} />
              <span>
                {contributingPhoto
                  ? text('Đang tải ảnh…', 'Uploading…')
                  : photoContributed
                    ? text('Đã gửi ảnh chờ duyệt · Gửi thêm', 'Photo submitted · Upload another')
                    : text('Đóng góp ảnh địa điểm', 'Contribute photo')}
              </span>
              <input
                id="place-photo-contribute"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={contributingPhoto}
                className="sr-only"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) void contributePlacePhoto(file);
                  e.target.value = '';
                }}
              />
            </label>
          ) : (
            <span className="text-[13px]">
              {text('Đăng nhập để đóng góp ảnh thực tế cho địa điểm này.', 'Sign in to contribute a photo for this place.')}
            </span>
          )}
        </div>
      )}

      {/* 2. Title, address & practical information */}
      <Card kind="panel">
        <CardContent className="flex flex-col gap-5 p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Badge variant="info" className="w-fit">
                {String(place.category_name ?? place.category ?? text('Điểm đến', 'Destination'))}
              </Badge>
              <h1 className="m-0 text-[28px] leading-[36px] font-bold tracking-[-0.02em] text-[var(--color-heading)] sm:text-[36px] sm:leading-[46px]">
                {name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[var(--color-text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="pin" size={16} />
                  <span>{address}</span>
                </span>
                {hasCoordinates && (
                  <span className="tabular-nums">
                    · {text('Vĩ độ', 'Lat')} {lat.toFixed(4)}, {text('Kinh độ', 'Lon')} {lon.toFixed(4)}
                  </span>
                )}
                {openingHours && (
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name="clock" size={15} />
                    <span>{openingHours}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-stretch gap-3">
              {rating !== null && (
                <div className="flex items-center gap-2.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-3">
                  <RatingStars rating={rating} size={18} />
                  <span className="text-[18px] font-bold tabular-nums text-[var(--color-heading)]">
                    {rating.toFixed(1)}{' '}
                    <small className="text-[12px] font-normal text-[var(--color-text-secondary)]">
                      ({reviewCount} {text('đánh giá', 'reviews')})
                    </small>
                  </span>
                </div>
              )}

              <div className="flex flex-col justify-center rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-3">
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {text('Giá tham khảo', 'Reference price')}
                </span>
                <strong className="text-[16px] font-bold tabular-nums text-[var(--color-heading)]">
                  {placePrice}
                </strong>
                {minPrice === null && isAuthenticated && (
                  <Button
                    variant="link"
                    size="sm"
                    icon="edit"
                    className="mt-0.5 h-auto min-h-0 justify-start px-0 text-[13px]"
                    onClick={() => setShowPriceContribute(prev => !prev)}
                  >
                    {text('Bổ sung giá', 'Suggest price')}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {minPrice === null && showPriceContribute && isAuthenticated && (
            <form
              onSubmit={e => void submitPriceContribution(e)}
              className="flex flex-wrap items-end gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
            >
              <div className="min-w-[220px] flex-1">
                <FormField id="suggested-price" label={text('Đề xuất giá tham khảo (VND)', 'Suggested price (VND)')}>
                  <Input
                    id="suggested-price"
                    type="number"
                    min={0}
                    step={1000}
                    required
                    placeholder="50000"
                    value={suggestedPrice}
                    onChange={e => setSuggestedPrice(e.target.value)}
                  />
                </FormField>
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={submittingPrice}>
                {submittingPrice ? text('Đang gửi…', 'Submitting…') : text('Gửi đóng góp giá', 'Submit price')}
              </Button>
              <Button type="button" variant="subtle" size="sm" onClick={() => setShowPriceContribute(false)}>
                {text('Hủy', 'Cancel')}
              </Button>
            </form>
          )}

          {/* Description */}
          <div className="flex flex-col gap-2 border-t border-[var(--color-border)] pt-5">
            <h2 className="m-0 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
              {text('Giới thiệu', 'Overview')}
            </h2>
            <p className="m-0 max-w-[75ch] text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
              {String(
                place.description ??
                  text('Thông tin giới thiệu địa điểm đang được cập nhật.', 'Place description is being updated.'),
              )}
            </p>
          </div>

          {/* Offerings — independent state */}
          {offeringsState.status === 'loading' && (
            <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5">
              <Skeleton className="h-5 w-48" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Skeleton className="h-24 w-full rounded-[14px]" />
                <Skeleton className="h-24 w-full rounded-[14px]" />
              </div>
            </div>
          )}
          {offeringsState.status === 'error' && (
            <div className="border-t border-[var(--color-border)] pt-5">
              <ErrorState message={offeringsState.error} onRetry={() => void loadOfferings()} />
            </div>
          )}
          {offeringsState.status === 'ready' && (
            <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5">
              <h2 className="m-0 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
                {text('Dịch vụ & Trải nghiệm tại điểm đến', 'Services & Experiences')}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {offeringsState.items.map(off => (
                  <div
                    key={String(off.id ?? off.offering_id)}
                    className="flex flex-col gap-1.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
                  >
                    <h3 className="m-0 text-[15px] font-semibold text-[var(--color-heading)]">
                      {String(off.name ?? off.title ?? text('Dịch vụ trải nghiệm', 'Experience'))}
                    </h3>
                    {off.description ? (
                      <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">{String(off.description)}</p>
                    ) : null}
                    <strong className="mt-auto text-[14px] font-bold tabular-nums text-[var(--color-link)]">
                      {off.price == null
                        ? text('Chưa cập nhật', 'Not updated')
                        : `${Number(off.price).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')} VND`}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Sticky Action Bar (1 Primary Orange + 1 Secondary) */}
      <div
        role="region"
        aria-label={text('Hành động nhanh', 'Quick actions')}
        className="sticky bottom-3 z-[var(--z-sticky)] flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3 shadow-[var(--shadow-dropdown)]"
      >
        <div className="hidden min-w-0 flex-1 flex-col sm:flex">
          <span className="truncate text-[14px] font-semibold text-[var(--color-heading)]">{name}</span>
          <span className="text-[13px] tabular-nums text-[var(--color-text-secondary)]">{placePrice}</span>
        </div>
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <Button
            variant="secondary"
            size="md"
            icon="heart"
            onClick={() => void handleToggleFavorite()}
            disabled={busy || favoriteBusy || isSaved === null}
            aria-pressed={Boolean(isSaved)}
            className="flex-1 sm:flex-none"
          >
            {isSaved ? text('Đã lưu yêu thích', 'Saved') : text('Lưu yêu thích', 'Save favorite')}
          </Button>
          {onAddToTrip && (
            <Button
              variant="primary"
              size="md"
              icon="plus"
              onClick={() => onAddToTrip(place)}
              className="flex-1 sm:flex-none"
            >
              {text('Thêm vào chuyến', 'Add to trip')}
            </Button>
          )}
        </div>
      </div>

      {/* 4. Reviews Section — heading 'Đánh giá' / 'Reviews' */}
      <Card kind="panel" aria-label={text('Đánh giá từ du khách', 'Traveler reviews')}>
        <CardContent className="flex flex-col gap-5 p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 text-[22px] leading-[30px] font-bold text-[var(--color-heading)]">
                {text('Đánh giá', 'Reviews')}
              </h2>
              <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">
                {text(
                  'Cảm nhận và chia sẻ chân thực từ những người đã ghé thăm',
                  'Honest notes shared by travelers who visited',
                )}
              </p>
            </div>
            {!showReviewForm && (
              <Button variant="outline" size="sm" icon="edit" onClick={() => setShowReviewForm(true)}>
                {text('Viết đánh giá', 'Write review')}
              </Button>
            )}
          </div>

          {showReviewForm && (
            <form
              onSubmit={e => void handleSubmitReview(e)}
              className="flex flex-col gap-4 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
            >
              <h3 className="m-0 text-[16px] font-bold text-[var(--color-heading)]">
                {text('Đánh giá của bạn', 'Your review')}
              </h3>

              <div className="flex flex-col gap-1.5">
                <Label>{text('Số sao hài lòng', 'Rating')}</Label>
                <RatingStars rating={reviewRating} interactive size={22} onChange={setReviewRating} />
              </div>

              <FormField id="review-content-input" label={text('Nội dung chia sẻ', 'Review content')}>
                <Textarea
                  id="review-content-input"
                  rows={4}
                  required
                  disabled={Boolean(pendingReviewId)}
                  value={reviewContent}
                  onChange={e => setReviewContent(e.target.value)}
                  placeholder={text(
                    'Chia sẻ cảm nhận về chuyến đi, thời điểm thích hợp ghé thăm và các mẹo hữu ích...',
                    'Share your experience, best time to visit, and helpful tips...',
                  )}
                />
              </FormField>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="review-image">
                  {text('Ảnh chia sẻ (PNG/JPEG, tối đa 10 MB, tự đổi WEBP → JPG)', 'Photos (PNG/JPEG, max 10 MB, auto WEBP → JPG)')}
                </Label>
                <input
                  id="review-image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={preparingMedia || submittingReview}
                  className="text-[14px] text-[var(--color-text-secondary)]"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void addReviewImage(file);
                    e.target.value = '';
                  }}
                />
              </div>

              {pendingReviewId && failedAttachmentsCount > 0 && (
                <p role="alert" className="m-0 text-[14px] font-medium text-[var(--status-error-fg)]">
                  {text(
                    `Đánh giá đã gửi, còn ${failedAttachmentsCount} ảnh chưa tải được.`,
                    `Review submitted, ${failedAttachmentsCount} photo(s) failed to upload.`,
                  )}
                </p>
              )}

              {reviewAttachments.map(att => (
                <div
                  key={att.localId}
                  className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2"
                >
                  <img
                    src={att.previewUrl}
                    alt={att.file.name}
                    className="h-14 w-14 rounded-[8px] object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--color-text-primary)]">
                    {att.file.name} ·{' '}
                    {att.status === 'uploading'
                      ? text('Đang tải lên…', 'Uploading…')
                      : att.status === 'failed'
                        ? text('Tải lỗi', 'Upload failed')
                        : text('Sẵn sàng gửi', 'Ready')}
                  </span>
                  {att.status === 'failed' && pendingReviewId && (
                    <Button variant="secondary" size="sm" onClick={() => void retryReviewAttachment(att.localId)}>
                      {text('Thử tải lại', 'Retry upload')}
                    </Button>
                  )}
                  <Button variant="subtle" size="sm" onClick={() => removeReviewAttachment(att.localId)}>
                    {text('Bỏ ảnh khỏi đánh giá', 'Remove photo')}
                  </Button>
                </div>
              ))}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" size="md" loading={submittingReview} disabled={preparingMedia}>
                  {pendingReviewId ? text('Tải lại ảnh lỗi', 'Retry failed photos') : text('Gửi đánh giá', 'Submit review')}
                </Button>
                <Button type="button" variant="subtle" size="md" onClick={() => setShowReviewForm(false)}>
                  {text('Hủy', 'Cancel')}
                </Button>
              </div>
            </form>
          )}

          {ownReview && (
            <section
              aria-label={text('Đánh giá đang chờ kiểm duyệt', 'Review pending moderation')}
              className="rounded-[14px] border border-[var(--color-border)] bg-[var(--status-info-bg)]/40 p-4"
            >
              <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                {text('Đánh giá của bạn', 'Your review')} · {String(ownReview.status)}
              </h3>
              {reviewEditor(ownReview)}
            </section>
          )}

          <div className="flex flex-col gap-4">
            {reviewsState.status === 'loading' && (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-24 w-full rounded-[14px]" />
                <Skeleton className="h-24 w-full rounded-[14px]" />
              </div>
            )}
            {reviewsState.status === 'error' && (
              <ErrorState message={reviewsState.error} onRetry={() => void loadReviews()} />
            )}
            {reviewsState.status === 'ready' &&
              reviewsState.items.map((rev, idx) => {
                const reviewImgs = extractReviewImageUrls(rev);
                const author = String(rev.author_name ?? rev.display_name ?? text('Du khách', 'Traveler'));
                return (
                  <article
                    key={String(rev.id ?? rev.review_id ?? idx)}
                    className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback>{author[0]?.toUpperCase() || 'D'}</AvatarFallback>
                        </Avatar>
                        <strong className="text-[14px] font-semibold text-[var(--color-heading)]">{author}</strong>
                      </div>
                      <RatingStars rating={Number(rev.rating ?? 5)} size={14} />
                    </div>
                    <p className="m-0 text-[15px] leading-[22px] text-[var(--color-text-primary)]">
                      {String(rev.content ?? rev.body ?? rev.title ?? '')}
                    </p>
                    {reviewImgs.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {reviewImgs.map(img => (
                          <img
                            key={img.key}
                            src={img.url}
                            alt={text('Ảnh chia sẻ từ đánh giá', 'Review photo')}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="max-h-[240px] max-w-full rounded-[10px] border border-[var(--color-border)] object-cover"
                            onError={e => { e.currentTarget.hidden = true; }}
                          />
                        ))}
                      </div>
                    )}
                    <span className="text-[12px] text-[var(--color-text-secondary)]">
                      {rev.created_at ? new Date(String(rev.created_at)).toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US') : ''}
                    </span>
                    {isAuthenticated && String(rev.user_id) === String(user?.user_id ?? user?.id) ? (
                      reviewEditor(rev)
                    ) : isAuthenticated ? (
                      <form
                        onSubmit={event => void reportReview(event, rev)}
                        className="mt-1 flex flex-wrap items-end gap-2"
                      >
                        <div className="min-w-[200px] flex-1">
                          <FormField id={`report-${String(rev.review_id ?? rev.id ?? idx)}`} label={text('Lý do báo cáo', 'Report reason')}>
                            <Input id={`report-${String(rev.review_id ?? rev.id ?? idx)}`} name="reason" required maxLength={1024} />
                          </FormField>
                        </div>
                        <Button type="submit" variant="outline" size="sm" disabled={submittingReview}>
                          {text('Báo cáo đánh giá', 'Report review')}
                        </Button>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            {reviewsState.status === 'empty' && (
              <EmptyState
                variant="compact"
                icon="star"
                title={text('Chưa có đánh giá nào', 'No reviews yet')}
                description={text(
                  'Hãy là người đầu tiên chia sẻ cảm nhận về địa điểm này.',
                  'Be the first traveler to share notes about this place.',
                )}
              />
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
