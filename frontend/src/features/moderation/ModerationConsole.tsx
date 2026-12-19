import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Icon, Button, RoundedSelect, ShortId, formatRelativeTime, localizeModerationStatus } from '../../shared/ui';
import type { TravelClient, Resource, Page } from '../../shared/api';
import { apiClient, tokenStore } from '../../api/session';
import { useToast } from '../../app/providers/ToastProvider';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { AdminApprovalDashboard } from './AdminApprovalDashboard';

export interface ModerationConsoleProps {
  travel: TravelClient;
  busy?: boolean;
}

const resourceId = (row: Resource) =>
  String(row.report_id ?? row.request_id ?? row.id ?? row.review_id ?? row.place_id ?? row.contribution_id ?? '');

type ModerationKind = 'reviews' | 'approved-history' | 'hidden-reviews' | 'reports' | 'contributions' | 'places';

function statusBadgeVariant(rawStatus: unknown): 'is-open' | 'is-pending' | 'is-approved' | 'is-hidden' | 'is-rejected' {
  const code = String(rawStatus ?? '').trim().toUpperCase();
  if (code === 'OPEN') return 'is-open';
  if (code === 'APPROVED' || code === 'PUBLISHED' || code === 'RESOLVED' || code === 'APPLIED') return 'is-approved';
  if (code === 'HIDDEN') return 'is-hidden';
  if (code === 'REJECTED' || code === 'DISMISSED') return 'is-rejected';
  return 'is-pending';
}

function ProtectedReviewImage({ src, alt }: { src: string; alt: string }) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    src.includes('/api/community/api/v1/admin/review-media/') ? '' : src,
  );

  useEffect(() => {
    if (!src.includes('/api/community/api/v1/admin/review-media/')) {
      setResolvedSrc(src);
      return;
    }
    let revoked = false;
    let objectUrl = '';
    void (async () => {
      try {
        const access = tokenStore.get()?.access_token;
        const resp = await fetch(src, {
          headers: access ? { Authorization: `Bearer ${access}` } : {},
        });
        if (!resp.ok) return;
        const blob = await resp.blob();
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      } catch {
        // Ignore preview fetch failure
      }
    })();
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (!resolvedSrc) {
    return (
      <div
        style={{
          height: 88,
          borderRadius: 6,
          background: 'var(--color-surface)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.75rem',
          color: 'var(--color-text-muted)',
        }}
      >
        Media
      </div>
    );
  }
  return <img src={resolvedSrc} alt={alt} />;
}

export function ModerationConsole({ travel, busy = false }: ModerationConsoleProps) {
  const { showToast } = useToast();
  const { text, locale, formatCurrency } = useAppPreferences();
  const [items, setItems] = useState<Resource[]>([]);
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<ModerationKind>('reviews');
  const [reason, setReason] = useState('');

  const isReviewMode = mode === 'reviews' || mode === 'approved-history' || mode === 'hidden-reviews';

  // Load user display_name map once for rich reporter / author labels
  useEffect(() => {
    let active = true;
    void travel
      .read<Page>('identity', '/admin/users/search?limit=100')
      .then(page => {
        if (!active) return;
        const next: Record<string, string> = {};
        for (const row of page.items ?? []) {
          const uid = String(row.user_id ?? row.id ?? '').trim();
          const dname = String(row.display_name ?? row.email ?? '').trim();
          if (uid && dname) next[uid] = dname;
        }
        setUserNames(prev => ({ ...prev, ...next }));
      })
      .catch(() => {
        // Optional enrichment when identity user search is available
      });
    return () => {
      active = false;
    };
  }, [travel]);

  // Resolve related place names for reviews, reports, and community edit suggestions
  useEffect(() => {
    let active = true;
    const needed = [
      ...new Set(
        items
          .map(it => String(it.place_id ?? it.target_id ?? '').trim())
          .filter(pid => pid.length > 0 && !placeNames[pid]),
      ),
    ];
    if (needed.length === 0) return () => { active = false; };
    void Promise.allSettled(
      needed.map(async pid => {
        try {
          const adminPlace = await travel.read<Resource>('catalog', `/admin/places/${encodeURIComponent(pid)}`);
          return [pid, String(adminPlace.name ?? '')] as const;
        } catch {
          const pubPlace = await travel.place(pid);
          return [pid, String(pubPlace.name ?? '')] as const;
        }
      }),
    ).then(results => {
      if (!active) return;
      const resolved: Record<string, string> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value[1]) {
          resolved[r.value[0]] = r.value[1];
        }
      }
      if (Object.keys(resolved).length > 0) {
        setPlaceNames(prev => ({ ...prev, ...resolved }));
      }
    });
    return () => {
      active = false;
    };
  }, [items, placeNames, travel]);

  async function loadItems() {
    setError('');
    setLoading(true);
    try {
      if (isReviewMode) {
        const targetStatus =
          mode === 'approved-history' ? 'APPROVED' : mode === 'hidden-reviews' ? 'HIDDEN' : 'PENDING';
        try {
          const enriched = await travel.read<Page>(
            'community',
            `/admin/reviews/queue?status=${encodeURIComponent(targetStatus)}&limit=50`,
          );
          setItems(enriched.items ?? []);
          return;
        } catch {
          const fallback = await travel.readAll(
            'community',
            `/admin/reviews${targetStatus !== 'PENDING' ? `?status=${encodeURIComponent(targetStatus)}` : ''}`,
          );
          setItems(fallback.items ?? []);
          return;
        }
      }
      if (mode === 'reports') {
        try {
          const richReports = await travel.read<Page>('community', '/admin/reports?rich=true');
          setItems(richReports.items ?? []);
          return;
        } catch {
          const fallbackReports = await travel.readAll('community', '/admin/reports');
          setItems(fallbackReports.items ?? []);
          return;
        }
      }
      const endpoint = `/admin/${mode}`;
      const service = mode === 'places' ? 'catalog' : 'community';
      const data = await travel.readAll(service, endpoint);
      setItems(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được hàng chờ kiểm duyệt.', 'Could not load moderation queue.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setItems([]);
    void loadItems();
  }, [mode, travel]);

  async function handleReviewMediaDecision(reviewId: string, mediaId: string, action: 'APPROVE' | 'REJECT') {
    setError('');
    setLoading(true);
    try {
      const mediaReason = reason.trim() || (action === 'APPROVE' ? 'Ảnh hợp lệ' : 'Ảnh không đạt chuẩn');
      const updated = await apiClient.request<Resource>(
        'community',
        `/api/v1/admin/review-media/${encodeURIComponent(mediaId)}/moderate`,
        { method: 'POST', body: { action, reason: mediaReason } },
      );
      setItems(prev =>
        prev.map(r => {
          if (resourceId(r) !== reviewId) return r;
          const mediaList = Array.isArray(r.review_media) ? (r.review_media as Resource[]) : [];
          return {
            ...r,
            review_media: mediaList.map(m =>
              String(m.media_id) === mediaId ? { ...m, status: updated.status } : m,
            ),
          };
        }),
      );
      showToast(
        action === 'APPROVE'
          ? text('Đã duyệt ảnh đính kèm đánh giá.', 'Approved attached review photo.')
          : text('Đã từ chối ảnh đính kèm đánh giá.', 'Rejected attached review photo.'),
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không cập nhật được trạng thái ảnh đính kèm.', 'Could not moderate review media.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleModerateItem(item: Resource, action: string) {
    const trimmedReason =
      reason.trim() ||
      (mode === 'approved-history' && action === 'HIDE'
        ? 'Quản trị viên ẩn đánh giá đã duyệt'
        : mode === 'hidden-reviews' && action === 'RESTORE'
          ? 'Quản trị viên khôi phục đánh giá'
          : mode === 'reports' && action === 'APPROVE'
            ? 'Đã xác minh báo cáo và giữ nguyên đánh giá'
            : mode === 'reports' && action === 'HIDE'
              ? 'Xác nhận báo cáo đúng sự thật và ẩn đánh giá vi phạm'
              : mode === 'reports' && action === 'REJECT'
                ? 'Bỏ qua báo cáo không đủ căn cứ'
                : '');
    if (mode !== 'places' && !trimmedReason) {
      setError(text('Nhập lý do trước khi lưu quyết định kiểm duyệt.', 'Please enter a moderation reason before saving.'));
      return;
    }
    const id = resourceId(item);
    const version = Number(item.version ?? 1);
    setError('');
    setLoading(true);
    try {
      if (mode === 'places') {
        await travel.mutate('catalog', `/admin/places/${encodeURIComponent(id)}/status`, { status: action }, 'PUT', version);
        showToast(
          text(
            `Đã cập nhật trạng thái địa điểm sang ${localizeModerationStatus(action, text)}.`,
            `Updated place status to ${action}.`,
          ),
          'success',
        );
      } else {
        if (isReviewMode && action === 'APPROVE' && Array.isArray(item.review_media)) {
          for (const media of item.review_media as Resource[]) {
            if (String(media.status) === 'PENDING' && !media.external_catalog) {
              await apiClient.request(
                'community',
                `/api/v1/admin/review-media/${encodeURIComponent(String(media.media_id))}/moderate`,
                { method: 'POST', body: { action: 'APPROVE', reason: trimmedReason } },
              );
            }
          }
        }
        const apiKind = isReviewMode ? 'reviews' : mode;
        const result = await travel.mutate(
          'community',
          `/admin/${apiKind}/${encodeURIComponent(id)}/moderate`,
          { action, reason: trimmedReason },
          'POST',
          version,
        );
        if (mode === 'reports' && action === 'HIDE') {
          showToast(
            text('Đã xử lý báo cáo và ẩn đánh giá vi phạm.', 'Resolved report and hid the reported review.'),
            'success',
          );
        } else if (mode === 'reports' && action === 'REJECT') {
          showToast(text('Đã bỏ qua báo cáo.', 'Dismissed report.'), 'success');
        } else {
          showToast(
            result.status === 'APPLYING'
              ? text('Đã duyệt; đang chờ danh mục áp dụng đóng góp.', 'Approved; waiting for Catalog to apply contribution.')
              : text('Đã lưu quyết định kiểm duyệt.', 'Saved moderation decision.'),
            'success',
          );
        }
      }
      setItems(prev => prev.filter(r => resourceId(r) !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không lưu được quyết định.', 'Could not save moderation decision.'));
    } finally {
      setLoading(false);
    }
  }

  async function reviewBusiness(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError('');
    setLoading(true);
    try {
      await travel.mutate(
        'catalog',
        `/admin/${String(data.get('kind'))}/${encodeURIComponent(String(data.get('verification')))}/review`,
        { action: data.get('action'), reason: data.get('reason') },
        'POST',
        Number(data.get('version')),
      );
      showToast(text('Đã lưu quyết định xét duyệt.', 'Saved verification decision.'), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không lưu được quyết định.', 'Could not save decision.'));
    } finally {
      setLoading(false);
    }
  }

  function resolvePersonLabel(userIdOrName: unknown): string {
    const raw = String(userIdOrName ?? '').trim();
    if (!raw) return '';
    if (userNames[raw]) return userNames[raw];
    return `#${raw.slice(0, 8)}`;
  }

  return (
    <div className="moderation-console-layout" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* 1. CATALOG-SERVICE PLACE MODERATION & KYC HUB */}
      <AdminApprovalDashboard travel={travel} apiClient={apiClient} defaultTab="contribute" />

      <details className="travel-panel kyc-review-accordion" style={{ padding: '18px 24px' }}>
        <summary style={{ fontWeight: 700, fontSize: '1.02rem', cursor: 'pointer', outline: 'none' }}>
          {text(
            'Xét duyệt hồ sơ xác minh doanh nghiệp & Yêu cầu quản lý địa điểm',
            'Business Verification & Place Claim Review',
          )}
        </summary>
        <form onSubmit={e => void reviewBusiness(e)} className="clay-form" style={{ marginTop: '16px', maxWidth: '520px' }}>
          <div className="form-group">
            <label htmlFor="verify-id">{text('Mã hồ sơ xác minh', 'Verification ID')}</label>
            <input id="verify-id" name="verification" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
          </div>
          <div className="form-group">
            <label htmlFor="verify-kind">{text('Loại hồ sơ', 'Record Type')}</label>
            <RoundedSelect
              id="verify-kind"
              name="kind"
              label={text('Loại hồ sơ', 'Record Type')}
              defaultValue="business-verifications"
              options={[
                { value: 'business-verifications', label: text('Xác minh doanh nghiệp', 'Business Verification') },
                { value: 'claims', label: text('Yêu cầu quản lý địa điểm', 'Place Claim') },
                { value: 'change-requests', label: text('Yêu cầu sửa địa điểm', 'Place Change Request') },
              ]}
            />
          </div>
          <div className="form-group">
            <label htmlFor="verify-version">{text('Phiên bản hồ sơ', 'Record Version')}</label>
            <input id="verify-version" name="version" type="number" min="1" step="1" required />
          </div>
          <div className="form-group">
            <label htmlFor="verify-action">{text('Quyết định', 'Decision')}</label>
            <RoundedSelect
              id="verify-action"
              name="action"
              label={text('Quyết định', 'Decision')}
              defaultValue="APPROVE"
              options={[
                { value: 'APPROVE', label: text('Chấp thuận hồ sơ', 'Approve') },
                { value: 'REJECT', label: text('Từ chối hồ sơ', 'Reject') },
              ]}
            />
          </div>
          <div className="form-group">
            <label htmlFor="verify-reason">{text('Lý do nhận xét', 'Review Reason')}</label>
            <input
              id="verify-reason"
              name="reason"
              required
              placeholder={text('Giấy tờ hợp lệ, đúng thông tin đăng ký...', 'Valid documentation...')}
            />
          </div>
          <Button type="submit" disabled={loading || busy} icon="check">
            {text('Lưu quyết định xác minh', 'Save Verification Decision')}
          </Button>
        </form>
      </details>

      {/* 2. COMMUNITY-SERVICE REVIEWS, APPROVED-HISTORY, REPORTS & CONTRIBUTIONS */}
      {error && (
        <p role="alert" className="travel-error" style={{ margin: 0 }}>
          {error}
        </p>
      )}

      <section className="travel-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <span className="admin-service-pill">
              <Icon name="star" size={13} />
              {mode === 'places'
                ? text('DỊCH VỤ DANH MỤC · ĐỊA ĐIỂM NHÁP', 'CATALOG SERVICE · DRAFT PLACES')
                : text('DỊCH VỤ CỘNG ĐỒNG · ĐÁNH GIÁ & BÁO CÁO', 'COMMUNITY SERVICE · REVIEWS & REPORTS')}
            </span>
            <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 800 }}>
              {text(
                'Kiểm duyệt Đánh giá, Lịch sử Đã duyệt & Báo cáo Cộng đồng',
                'Community Reviews, Approved History & Violation Reports',
              )}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div className="field-inline" style={{ gap: '10px' }}>
              <label htmlFor="moderation-mode-select" style={{ margin: 0 }}>
                <span>{text('Nội dung kiểm duyệt:', 'Moderation Queue:')}</span>
              </label>
              <RoundedSelect
                id="moderation-mode-select"
                fitContent
                label={text('Nội dung kiểm duyệt:', 'Moderation Queue:')}
                value={mode}
                disabled={loading || busy}
                onChange={val => setMode(val as ModerationKind)}
                options={[
                  { value: 'reviews', label: text('Đánh giá chờ duyệt', 'Pending Reviews') },
                  { value: 'approved-history', label: text('Lịch sử đánh giá đã duyệt', 'Approved Reviews History') },
                  { value: 'hidden-reviews', label: text('Đánh giá đang ẩn', 'Hidden Reviews') },
                  { value: 'reports', label: text('Báo cáo vi phạm cộng đồng', 'Violation Reports') },
                  { value: 'contributions', label: text('Đề xuất chỉnh sửa cộng đồng', 'Community Edit Suggestions') },
                  { value: 'places', label: text('Địa điểm nháp', 'Catalog Draft Places') },
                ]}
              />
            </div>

            <button
              type="button"
              className="mod-btn mod-btn-dismiss"
              onClick={() => void loadItems()}
              disabled={loading || busy}
            >
              <Icon name="refresh" size={14} /> {text('Làm mới hàng đợi', 'Refresh Queue')}
            </button>
          </div>
        </div>

        {mode !== 'places' && (
          <label htmlFor="moderation-reason" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600, fontSize: '0.88rem' }}>
            {text('Lý do kiểm duyệt', 'Moderation Reason')}
            <input
              id="moderation-reason"
              value={reason}
              onChange={e => setReason(e.target.value)}
              maxLength={1024}
              placeholder={text(
                'Nhập ghi chú hoặc lý do kiểm duyệt (áp dụng cho thao tác duyệt, ẩn đánh giá hoặc bỏ qua)...',
                'Enter moderation note or reason...',
              )}
              style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid var(--color-border)' }}
            />
          </label>
        )}

        {/* 1-Column Horizontal List View (70% Content Left · 30% Actions Right) */}
        <div className="moderation-queue-list" role="list">
          {items.map((item, idx) => {
            const id = resourceId(item) || String(idx);
            const rawStatus = item.report_status ?? item.status ?? 'PENDING';
            const relatedPlaceId = String(item.place_id ?? item.target_id ?? '').trim();
            const resolvedPlaceName = relatedPlaceId ? placeNames[relatedPlaceId] : '';
            const createdRel = formatRelativeTime(item.created_at ?? item.updated_at, locale);
            const reviewMediaList = Array.isArray(item.review_media) ? (item.review_media as Resource[]) : [];
            const fields = item.fields as Resource | undefined;

            // Build clean, non-duplicated heading + quote/detail for each moderation mode
            let rowHeading = '';
            let quoteBody = '';
            let extraDetail = '';

            if (mode === 'reports') {
              rowHeading = String(item.reason ?? text('Báo cáo nội dung đánh giá', 'Reported review item'));
              quoteBody = item.review_content != null ? String(item.review_content).trim() : '';
              if (quoteBody === rowHeading) quoteBody = '';
            } else if (isReviewMode) {
              const rawReviewText = String(item.content ?? item.body ?? item.description ?? '').trim();
              const explicitTitle = item.title != null ? String(item.title).trim() : '';
              if (explicitTitle && explicitTitle !== rawReviewText) {
                rowHeading = explicitTitle;
                quoteBody = rawReviewText;
              } else if (resolvedPlaceName) {
                rowHeading = `${text('Đánh giá tại', 'Review at')} ${resolvedPlaceName}`;
                quoteBody = rawReviewText;
              } else {
                rowHeading = explicitTitle || text('Đánh giá từ du khách', 'Traveler review');
                quoteBody = rawReviewText !== rowHeading ? rawReviewText : '';
              }
            } else if (mode === 'contributions') {
              rowHeading = String(
                fields?.name ??
                  item.name ??
                  item.title ??
                  resolvedPlaceName ??
                  text('Đề xuất chỉnh sửa cộng đồng', 'Community edit suggestion'),
              );
              const detailParts: string[] = [];
              if (item.type) {
                detailParts.push(
                  String(item.type) === 'ADD'
                    ? text('Loại: Thêm địa điểm mới', 'Type: New place')
                    : text('Loại: Cập nhật thông tin', 'Type: Edit existing place'),
                );
              }
              if (fields?.latitude != null && fields?.longitude != null) {
                detailParts.push(`${text('Tọa độ:', 'Coords:')} ${String(fields.latitude)}, ${String(fields.longitude)}`);
              }
              if (fields?.price != null) {
                detailParts.push(`${text('Giá đề xuất:', 'Suggested price:')} ${formatCurrency(Number(fields.price), String(fields.currency ?? 'VND'))}`);
              }
              extraDetail = detailParts.join(' · ');
            } else {
              rowHeading = String(item.name ?? item.title ?? text('Địa điểm nháp', 'Draft place'));
              const desc = String(item.description ?? item.address ?? '').trim();
              if (desc && desc !== rowHeading) extraDetail = desc;
            }

            const actorName =
              mode === 'reports'
                ? resolvePersonLabel(item.reporter_name ?? item.reporter_id)
                : resolvePersonLabel(item.author_name ?? item.display_name ?? item.user_id);

            return (
              <article
                key={String(id)}
                role="listitem"
                className="moderation-card moderation-row"
              >
                {/* Left Column (70%): Status, Context Meta, Reason/Heading, Horizontal Quote */}
                <div className="moderation-row-main">
                  <div className="moderation-row-meta">
                    <span className={`mod-status-badge ${statusBadgeVariant(rawStatus)}`}>
                      {localizeModerationStatus(rawStatus, text)}
                    </span>

                    {item.rating != null && (
                      <Badge variant="neutral">{`★ ${String(item.rating)}/5`}</Badge>
                    )}

                    {resolvedPlaceName && !(isReviewMode && rowHeading.includes(resolvedPlaceName)) && (
                      <span className="moderation-place-tag">
                        <Icon name="pin" size={13} />
                        <span>{resolvedPlaceName}</span>
                      </span>
                    )}

                    {actorName && (
                      <>
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <span>
                          {mode === 'reports'
                            ? `${text('Báo cáo bởi', 'Reported by')} ${actorName}`
                            : `${text('Bởi', 'By')} ${actorName}`}
                          {createdRel ? ` • ${createdRel}` : ''}
                        </span>
                      </>
                    )}

                    {!actorName && createdRel && (
                      <>
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <span>{createdRel}</span>
                      </>
                    )}

                    {mode === 'reports' && item.review_id != null ? (
                      <>
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span>{text('Đánh giá bị báo cáo:', 'Reported Review:')}</span>
                          <ShortId value={item.review_id} />
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <ShortId value={id} />
                      </>
                    )}
                  </div>

                  <h3 className="moderation-row-title">{rowHeading}</h3>

                  {extraDetail && (
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                      {extraDetail}
                    </p>
                  )}

                  {quoteBody && (
                    <blockquote className="moderation-row-quote">
                      “{quoteBody}”
                    </blockquote>
                  )}

                  {/* Attached review_media gallery during moderation */}
                  {isReviewMode && reviewMediaList.length > 0 && (
                    <div style={{ marginTop: 4 }}>
                      <strong style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                        {text(
                          `Ảnh đính kèm review_media (${reviewMediaList.length}):`,
                          `Attached review_media (${reviewMediaList.length}):`,
                        )}
                      </strong>
                      <div className="review-media-mod-list">
                        {reviewMediaList.map(m => {
                          const mid = String(m.media_id);
                          const mStatus = String(m.status ?? 'PENDING');
                          const previewSrc = String(m.admin_preview_url ?? m.public_url ?? '');
                          return (
                            <div key={mid} className="review-media-mod-item">
                              <ProtectedReviewImage src={previewSrc} alt={`${text('Ảnh đánh giá', 'Review photo')} ${mid.slice(0, 8)}`} />
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span className={`mod-status-badge ${statusBadgeVariant(mStatus)}`}>
                                  {localizeModerationStatus(mStatus, text)}
                                </span>
                              </div>
                              {!m.external_catalog && mode === 'reviews' && (
                                <div style={{ display: 'flex', gap: 4 }}>
                                  <button
                                    type="button"
                                    className="mod-btn mod-btn-resolve"
                                    style={{ height: 28, minHeight: 28, padding: '0 8px', fontSize: '0.73rem', flex: 1 }}
                                    disabled={loading || mStatus === 'APPROVED'}
                                    onClick={() => void handleReviewMediaDecision(String(id), mid, 'APPROVE')}
                                  >
                                    {text('Duyệt ảnh', 'Approve')}
                                  </button>
                                  <button
                                    type="button"
                                    className="mod-btn mod-btn-hide"
                                    style={{ height: 28, minHeight: 28, padding: '0 8px', fontSize: '0.73rem', flex: 1 }}
                                    disabled={loading || mStatus === 'REJECTED'}
                                    onClick={() => void handleReviewMediaDecision(String(id), mid, 'REJECT')}
                                  >
                                    {text('Từ chối', 'Reject')}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Column (30%): Single-Row Action Buttons with Clear Visual Hierarchy */}
                <div className="moderation-row-actions">
                  <div className="mod-action-group">
                    {mode === 'approved-history' ? (
                      <button
                        type="button"
                        className="mod-btn mod-btn-hide"
                        disabled={loading || busy}
                        onClick={() => void handleModerateItem(item, 'HIDE')}
                      >
                        <Icon name="shield" size={14} />
                        <span>{text('Ẩn đánh giá', 'Hide Review')}</span>
                      </button>
                    ) : mode === 'hidden-reviews' ? (
                      <button
                        type="button"
                        className="mod-btn mod-btn-resolve"
                        disabled={loading || busy}
                        onClick={() => void handleModerateItem(item, 'RESTORE')}
                      >
                        <Icon name="check" size={14} />
                        <span>{text('Khôi phục', 'Restore')}</span>
                      </button>
                    ) : mode === 'reports' ? (
                      <>
                        <button
                          type="button"
                          className="mod-btn mod-btn-resolve"
                          disabled={loading || busy}
                          title={text('Chấp nhận xử lý báo cáo và giữ nguyên đánh giá', 'Resolve report and keep review')}
                          onClick={() => void handleModerateItem(item, 'APPROVE')}
                        >
                          <Icon name="check" size={14} />
                          <span>{text('Chấp nhận', 'Resolve')}</span>
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-hide"
                          disabled={loading || busy}
                          title={text('Xác nhận vi phạm và ẩn đánh giá này', 'Confirm violation and hide review')}
                          onClick={() => void handleModerateItem(item, 'HIDE')}
                        >
                          <Icon name="shield" size={14} />
                          <span>{text('Ẩn đánh giá', 'Hide Review')}</span>
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-dismiss"
                          disabled={loading || busy}
                          title={text('Bỏ qua báo cáo không hợp lệ', 'Dismiss report')}
                          onClick={() => void handleModerateItem(item, 'REJECT')}
                        >
                          <Icon name="x" size={14} />
                          <span>{text('Bỏ qua', 'Dismiss')}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="mod-btn mod-btn-resolve"
                          disabled={loading || busy}
                          onClick={() => void handleModerateItem(item, mode === 'places' ? 'PUBLISHED' : 'APPROVE')}
                        >
                          <Icon name="check" size={14} />
                          <span>{text('Duyệt', 'Approve')}</span>
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-hide"
                          disabled={loading || busy}
                          onClick={() => void handleModerateItem(item, mode === 'places' ? 'HIDDEN' : 'REJECT')}
                        >
                          <Icon name="x" size={14} />
                          <span>{text('Từ chối', 'Reject')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {!loading && !error && items.length === 0 && (
          <div className="empty-subtle" style={{ margin: '8px 0 0' }}>
            <Icon name="check" size={34} />
            <p>
              {text(
                'Chưa có nội dung trong hàng đợi này. Mọi dữ liệu hiện đều tuân thủ quy chuẩn cộng đồng!',
                'No items in this moderation queue.',
              )}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
