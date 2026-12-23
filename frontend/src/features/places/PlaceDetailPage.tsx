import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon, RatingStars, Badge, Button } from '../../shared/ui';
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
  const name = String(locale === 'en' ? hydratedPlace.name_en ?? hydratedPlace.name ?? hydratedPlace.title ?? 'Destination details' : hydratedPlace.name_vi ?? hydratedPlace.name ?? hydratedPlace.title ?? 'Chi tiết địa điểm');
  const address = String(hydratedPlace.address ?? text('Chưa có địa chỉ', 'Address unavailable'));
  const rawRating = hydratedPlace.rating_avg ?? hydratedPlace.rating;
  const rating = rawRating == null || !Number.isFinite(Number(rawRating)) ? null : Number(rawRating);
  const reviewCount = Number(hydratedPlace.review_count ?? 0);
  const rawPrice = hydratedPlace.price_min ?? hydratedPlace.price;
  const minPrice = rawPrice == null || rawPrice === '' || !Number.isFinite(Number(rawPrice)) ? null : Number(rawPrice);
  const maxPrice = hydratedPlace.price_max == null || hydratedPlace.price_max === '' || !Number.isFinite(Number(hydratedPlace.price_max)) ? null : Number(hydratedPlace.price_max);
  const currency = String(hydratedPlace.currency ?? 'VND');
  const placePrice = minPrice === null ? text('Chưa cập nhật giá', 'Price unavailable') : minPrice === 0 && (maxPrice === null || maxPrice === 0) ? text('Miễn phí', 'Free') : maxPrice !== null && maxPrice > minPrice ? `${formatCurrency(minPrice, currency)} – ${formatCurrency(maxPrice, currency)}` : `${text('Từ', 'From')} ${formatCurrency(minPrice, currency)}`;
  const lat = Number(hydratedPlace.latitude);
  const lon = Number(hydratedPlace.longitude);
  const hasCoordinates = hydratedPlace.latitude != null && hydratedPlace.longitude != null && Number.isFinite(lat) && Number.isFinite(lon);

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
      }).catch(error => { if (active) showToast((error as Error).message || 'Không thể tải trạng thái yêu thích.', 'error'); });
    }
    return () => { active = false; };
  }, [travel, placeId, isAuthenticated, place.source, showToast]);

  async function handleToggleFavorite() {
    if (favoriteBusy || isSaved === null) return;
    setFavoriteBusy(true);
    try {
      if (isSaved) {
        await travel.mutate('community', `/me/favorites/${encodeURIComponent(placeId)}`, {}, 'DELETE');
        setIsSaved(false);
        showToast(`Đã bỏ lưu ${name}`, 'info');
      } else {
        await travel.mutate('community', `/me/favorites/${encodeURIComponent(placeId)}`, {}, 'PUT');
        setIsSaved(true);
        showToast(`Đã lưu ${name} vào danh sách yêu thích`, 'success');
      }
    } catch (error) {
      showToast((error as Error).message || 'Không thể lưu thay đổi yêu thích.', 'error');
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
      if (!createdId) {
        const created = await travel.review(placeId, reviewRating, reviewContent.trim(), []);
        createdId = String(created.review_id ?? created.id ?? '');
        setOwnReview(created);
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

      if (failedCount > 0) {
        showToast(
          text(
            `Đánh giá đã gửi, còn ${failedCount} ảnh chưa tải được. Bạn có thể bấm thử tải lại từng ảnh.`,
            `Review submitted, ${failedCount} photo(s) failed to upload. You can retry each failed photo.`,
          ),
          'info',
        );
      } else {
        showToast('Đã gửi đánh giá, đang chờ kiểm duyệt.', 'success');
        setReviewContent('');
        setPendingReviewId(null);
        setShowReviewForm(false);
      }
    } catch {
      showToast('Không thể gửi đánh giá. Vui lòng thử lại.', 'error');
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
      showToast(text('Đã thêm ảnh xem trước. Ảnh sẽ được tải lên khi bạn gửi đánh giá.', 'Photo added. It will be uploaded when you submit the review.'), 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không xử lý được ảnh.', 'error');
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
      showToast(text('Ảnh đã được tải lên hàng chờ quét và kiểm duyệt cho địa điểm này.', 'Photo uploaded to moderation queue for this place.'), 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : text('Không tải được ảnh đóng góp.', 'Could not upload contributed photo.'), 'error');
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
      showToast(error instanceof Error ? error.message : text('Không gửi được đề xuất giá.', 'Could not submit price suggestion.'), 'error');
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
        rating: Number(form.get('rating')), content: form.get('content'), media_keys: review.media_keys ?? []
      }, 'PATCH', Number(review.version));
      setOwnReview(updated);
      await loadReviews();
      showToast('Đã sửa đánh giá, đang chờ kiểm duyệt.', 'success');
    } catch (error) { showToast((error as Error).message, 'error'); }
    finally { setSubmittingReview(false); }
  }

  async function deleteReview(review: Resource) {
    setSubmittingReview(true);
    try {
      await travel.mutate('community', `/reviews/${String(review.review_id ?? review.id)}`, undefined, 'DELETE', Number(review.version));
      if (ownReview && String(ownReview.review_id ?? ownReview.id) === String(review.review_id ?? review.id)) setOwnReview(null);
      await loadReviews();
      showToast('Đã xóa đánh giá.', 'success');
    } catch (error) { showToast((error as Error).message, 'error'); }
    finally { setSubmittingReview(false); }
  }

  async function reportReview(event: FormEvent<HTMLFormElement>, review: Resource) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmittingReview(true);
    try {
      await travel.mutate('community', `/reviews/${String(review.review_id ?? review.id)}/reports`, { reason: form.get('reason') });
      showToast('Đã gửi báo cáo cho quản trị viên.', 'success');
    } catch (error) { showToast((error as Error).message, 'error'); }
    finally { setSubmittingReview(false); }
  }

  function reviewEditor(review: Resource) {
    return <form key={`${String(review.review_id ?? review.id)}-${String(review.version)}`} onSubmit={event => void editReview(event, review)}>
      <label>Số sao mới<input name="rating" type="number" min="1" max="5" defaultValue={Number(review.rating)} required /></label>
      <label>Nội dung đánh giá mới<textarea name="content" defaultValue={String(review.content)} required maxLength={1024} /></label>
      <Button type="submit" disabled={submittingReview}>Lưu đánh giá</Button>
      <button type="button" disabled={submittingReview} onClick={() => void deleteReview(review)}>Xóa đánh giá</button>
    </form>;
  }

  const failedAttachmentsCount = reviewAttachments.filter(item => item.status === 'failed').length;

  return (
    <div className="place-detail-container" style={{ animation: 'fadeIn 200ms ease' }}>
      {/* Top back & actions toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <button type="button" className="btn-secondary" onClick={onBack}>
          <Icon name="arrow" size={16} style={{ transform: 'rotate(180deg)' }} />
          <span>Quay lại danh sách</span>
        </button>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="btn-primary"
            onClick={handleToggleFavorite}
            disabled={busy || favoriteBusy || isSaved === null}
            aria-pressed={Boolean(isSaved)}
          >
            <Icon name="heart" size={16} />
            <span>{isSaved ? 'Đã lưu yêu thích' : 'Lưu yêu thích'}</span>
          </button>
          {onAddToTrip && (
            <button type="button" className="btn-secondary" onClick={() => onAddToTrip(place)}>
              <Icon name="plus" size={16} />
              <span>Thêm vào chuyến đi</span>
            </button>
          )}
        </div>
      </div>

      {imageUrl ? (
        <figure style={{ margin: '0 0 16px' }}>
          <img src={imageUrl} alt={name} referrerPolicy="no-referrer" style={{ width: '100%', maxHeight: 420, objectFit: 'cover', borderRadius: 'var(--radius-card)' }} onError={() => setImageIndex(index => index + 1)} />
          {(typeof hydratedPlace.image_author === 'string' && hydratedPlace.image_author || typeof hydratedPlace.image_license === 'string' && hydratedPlace.image_license) && (
            <figcaption style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 6 }}>
              {text('Nguồn ảnh:', 'Photo:')} Wikimedia Commons
              {typeof hydratedPlace.image_author === 'string' && hydratedPlace.image_author ? ` · ${hydratedPlace.image_author}` : ''}
              {typeof hydratedPlace.image_license === 'string' && hydratedPlace.image_license ? ` (${hydratedPlace.image_license})` : ''}
            </figcaption>
          )}
        </figure>
      ) : (
        <div className="place-photo-missing" style={{ minHeight: 220, borderRadius: 'var(--radius-card)', marginBottom: 16 }}>
          <Icon name="map" size={38} />
          <span>{text('Ảnh địa điểm đang được cập nhật', 'Destination photo coming soon')}</span>
          {isAuthenticated ? (
            <label htmlFor="place-photo-contribute" className="btn-secondary btn-size-sm" style={{ cursor: contributingPhoto ? 'not-allowed' : 'pointer', marginTop: 6 }}>
              <Icon name="plus" size={14} />
              <span>{contributingPhoto ? text('Đang tải ảnh…', 'Uploading…') : photoContributed ? text('Đã gửi ảnh chờ duyệt · Gửi thêm', 'Photo submitted · Upload another') : text('Đóng góp ảnh địa điểm', 'Contribute photo')}</span>
              <input
                id="place-photo-contribute"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={contributingPhoto}
                style={{ display: 'none' }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) void contributePlacePhoto(file);
                  e.target.value = '';
                }}
              />
            </label>
          ) : (
            <small>{text('Đăng nhập để đóng góp ảnh thực tế cho địa điểm này.', 'Sign in to contribute a photo for this place.')}</small>
          )}
        </div>
      )}
      {/* Main Place Header */}
      <div className="travel-panel" style={{ padding: 'var(--space-2xl) var(--space-xl)', marginBottom: 'var(--space-xl)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <Badge variant="primary">{String(place.category_name ?? place.category ?? 'Điểm đến')}</Badge>
            <h1 style={{ fontSize: '2.4rem', fontWeight: 800, marginTop: '8px', marginBottom: '8px' }}>
              {name}
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-secondary)', fontSize: '0.9375rem' }}>
              <Icon name="pin" size={18} />
              <span>{address}</span>
              {hasCoordinates && (
                <span style={{ color: 'var(--color-text-muted)' }}>
                  · Vĩ độ {lat.toFixed(2)}, Kinh độ {lon.toFixed(2)}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          {rating !== null && <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'var(--color-surface-subtle)', padding: '12px 18px', borderRadius: 'var(--radius-button)' }}>
            <RatingStars rating={rating} size={20} />
            <span style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              {rating.toFixed(1)} <small style={{ fontSize: '0.7rem', fontWeight: 500 }}>({reviewCount} {text('đánh giá', 'reviews')})</small>
            </span>
          </div>}
          <div className="place-price-summary">
            <span>{text('Giá tham khảo', 'Price')}</span>
            <strong>{placePrice}</strong>
            {minPrice === null && isAuthenticated && (
              <button
                type="button"
                className="btn-subtle btn-size-sm"
                style={{ marginTop: 4, alignSelf: 'flex-start' }}
                onClick={() => setShowPriceContribute(prev => !prev)}
              >
                <Icon name="edit" size={13} />
                <span>{text('Bổ sung giá', 'Suggest price')}</span>
              </button>
            )}
          </div>
          </div>
        </div>

        {minPrice === null && showPriceContribute && isAuthenticated && (
          <form onSubmit={e => void submitPriceContribution(e)} style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', padding: 14, borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface-subtle)' }}>
            <label style={{ flex: '1 1 220px' }}>
              {text('Đề xuất giá tham khảo (VND)', 'Suggested price (VND)')}
              <input type="number" min={0} step={1000} required placeholder="50000" value={suggestedPrice} onChange={e => setSuggestedPrice(e.target.value)} />
            </label>
            <button type="submit" className="btn-primary btn-size-sm" disabled={submittingPrice}>
              {submittingPrice ? text('Đang gửi…', 'Submitting…') : text('Gửi đóng góp giá', 'Submit price')}
            </button>
            <button type="button" className="btn-subtle btn-size-sm" onClick={() => setShowPriceContribute(false)}>
              {text('Hủy', 'Cancel')}
            </button>
          </form>
        )}

        {/* Description & Highlights */}
        <div style={{ marginTop: '24px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '20px' }}>
          <h3 style={{ fontSize: '1.2rem', marginBottom: '10px' }}>Giới thiệu</h3>
          <p style={{ fontSize: '1rem', lineHeight: 1.7, color: 'var(--color-text-secondary)', maxWidth: '80ch' }}>
            {String(place.description ?? 'Thông tin giới thiệu địa điểm đang được cập nhật.')}
          </p>
        </div>

        {/* Offerings and Services — independent state (UC04-2) */}
        {offeringsState.status === 'loading' && (
          <div style={{ marginTop: '28px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '20px' }}>
            <p style={{ color: 'var(--color-text-muted)' }}>{text('Đang tải dịch vụ...', 'Loading offerings...')}</p>
          </div>
        )}
        {offeringsState.status === 'error' && (
          <div style={{ marginTop: '28px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '20px' }} role="alert">
            <p style={{ marginBottom: 8 }}>{offeringsState.error}</p>
            <button type="button" className="btn-secondary btn-size-sm" onClick={() => void loadOfferings()}>
              {text('Thử lại', 'Retry')}
            </button>
          </div>
        )}
        {offeringsState.status === 'ready' && (
          <div style={{ marginTop: '28px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '20px' }}>
            <h3 style={{ fontSize: '1.2rem', marginBottom: '14px' }}>Dịch vụ & Trải nghiệm tại điểm đến</h3>
            <div className="travel-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
              {offeringsState.items.map(off => (
                <div key={String(off.id ?? off.offering_id)} style={{ padding: '16px', background: 'var(--color-surface-subtle)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                  <h4 style={{ fontSize: '1rem', marginBottom: '6px' }}>{String(off.name ?? off.title ?? 'Tour trải nghiệm')}</h4>
                  <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>{String(off.description ?? '')}</p>
                  <strong style={{ color: 'var(--color-primary)', fontSize: '0.9375rem' }}>{off.price == null ? 'Chưa có giá' : `${Number(off.price).toLocaleString('vi-VN')} VND`}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* REVIEWS SECTION — with exact heading 'Đánh giá' required by tests */}
      <section className="travel-panel" aria-label="Đánh giá từ du khách">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.6rem', fontWeight: 700 }}>Đánh giá</h2>
            <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
              Cảm nhận và chia sẻ chân thực từ những người đã ghé thăm
            </p>
          </div>

          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowReviewForm(!showReviewForm)}
          >
            <Icon name="edit" size={16} />
            <span>Viết đánh giá</span>
          </button>
        </div>

        {/* Write Review Form */}
        {showReviewForm && (
          <form
            onSubmit={handleSubmitReview}
            style={{
              background: 'var(--color-surface-subtle)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '20px',
              marginBottom: '24px'
            }}
          >
            <h4 style={{ marginBottom: '12px' }}>Đánh giá của bạn</h4>
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.875rem' }}>
                Số sao hài lòng:
              </label>
              <RatingStars
                rating={reviewRating}
                interactive
                size={22}
                onChange={setReviewRating}
              />
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label htmlFor="review-content-input" style={{ display: 'block', marginBottom: '6px', fontSize: '0.875rem' }}>
                Nội dung chia sẻ:
              </label>
              <textarea
                id="review-content-input"
                rows={4}
                required
                disabled={Boolean(pendingReviewId)}
                value={reviewContent}
                onChange={e => setReviewContent(e.target.value)}
                placeholder="Chia sẻ cảm nhận về chuyến đi, thời điểm thích hợp ghé thăm và các mẹo hữu ích..."
                style={{ width: '100%', padding: '10px 14px', borderRadius: 'var(--radius-button)', border: '1px solid var(--color-border)', fontSize: '0.9375rem' }}
              />
            </div>

            <label htmlFor="review-image">
              Ảnh chia sẻ (PNG/JPEG, tối đa 10 MB, tự đổi WEBP → JPG)
              <input
                id="review-image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={preparingMedia || submittingReview}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) void addReviewImage(file);
                  e.target.value = '';
                }}
              />
            </label>

            {pendingReviewId && failedAttachmentsCount > 0 && (
              <p role="alert" style={{ marginTop: 8, fontSize: '0.875rem', color: 'var(--color-danger, #b42318)' }}>
                {text(
                  `Đánh giá đã gửi, còn ${failedAttachmentsCount} ảnh chưa tải được.`,
                  `Review submitted, ${failedAttachmentsCount} photo(s) failed to upload.`,
                )}
              </p>
            )}

            {reviewAttachments.map(att => (
              <div key={att.localId} style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                <img src={att.previewUrl} alt={att.file.name} style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />
                <span style={{ fontSize: '0.85rem' }}>
                  {att.file.name} · {att.status === 'uploading' ? text('Đang tải lên…', 'Uploading…') : att.status === 'failed' ? text('Tải lỗi', 'Upload failed') : text('Sẵn sàng gửi', 'Ready')}
                </span>
                {att.status === 'failed' && pendingReviewId && (
                  <button type="button" className="btn-secondary btn-size-sm" onClick={() => void retryReviewAttachment(att.localId)}>
                    {text('Thử tải lại', 'Retry upload')}
                  </button>
                )}
                <button type="button" className="btn-subtle btn-size-sm" onClick={() => removeReviewAttachment(att.localId)}>
                  {text('Bỏ ảnh khỏi đánh giá', 'Remove photo')}
                </button>
              </div>
            ))}

            <div style={{ display: 'flex', gap: '10px', marginTop: 12 }}>
              <Button type="submit" loading={submittingReview} disabled={preparingMedia}>
                {pendingReviewId ? text('Tải lại ảnh lỗi', 'Retry failed photos') : text('Gửi đánh giá', 'Submit review')}
              </Button>
              <button
                type="button"
                className="btn-subtle"
                onClick={() => setShowReviewForm(false)}
              >
                Hủy
              </button>
            </div>
          </form>
        )}

        {/* Reviews List — independent state (UC04-2) */}
        {ownReview && <section aria-label="Đánh giá đang chờ kiểm duyệt"><h3>Đánh giá của bạn · {String(ownReview.status)}</h3>{reviewEditor(ownReview)}</section>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {reviewsState.status === 'loading' && (
            <p style={{ color: 'var(--color-text-muted)' }}>{text('Đang tải đánh giá...', 'Loading reviews...')}</p>
          )}
          {reviewsState.status === 'error' && (
            <div className="empty-subtle" role="alert">
              <p>{reviewsState.error}</p>
              <button type="button" className="btn-secondary btn-size-sm" onClick={() => void loadReviews()}>
                {text('Thử lại', 'Retry')}
              </button>
            </div>
          )}
          {reviewsState.status === 'ready' && reviewsState.items.map((rev, idx) => {
            const reviewImgs = extractReviewImageUrls(rev);
            return (
              <div
                key={String(rev.id ?? rev.review_id ?? idx)}
                style={{
                  padding: '16px',
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--color-primary-light)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8125rem' }}>
                      {(String(rev.author_name ?? rev.display_name ?? 'D'))[0].toUpperCase()}
                    </div>
                    <strong style={{ fontSize: '0.9375rem' }}>
                      {String(rev.author_name ?? rev.display_name ?? 'Du khách')}
                    </strong>
                  </div>
                  <RatingStars rating={Number(rev.rating ?? 5)} size={14} />
                </div>
                <p style={{ fontSize: '0.9375rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                  {String(rev.content ?? rev.body ?? rev.title ?? '')}
                </p>
                {reviewImgs.map(img => (
                  <img
                    key={img.key}
                    src={img.url}
                    alt="Ảnh chia sẻ từ đánh giá"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    style={{ maxWidth: '100%', maxHeight: 240 }}
                    onError={e => { e.currentTarget.hidden = true; }}
                  />
                ))}
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  {rev.created_at ? new Date(String(rev.created_at)).toLocaleDateString('vi-VN') : ''}
                </span>
                {isAuthenticated && String(rev.user_id) === String(user?.user_id ?? user?.id) ? reviewEditor(rev) : isAuthenticated && <form onSubmit={event => void reportReview(event, rev)}><label>Lý do báo cáo<input name="reason" required maxLength={1024} /></label><button type="submit" disabled={submittingReview}>Báo cáo đánh giá</button></form>}
              </div>
            );
          })}
          {reviewsState.status === 'empty' && (
            <div className="empty-subtle">
              <Icon name="star" size={28} />
              <p>Chưa có đánh giá nào cho địa điểm này. Hãy là người đầu tiên chia sẻ!</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
