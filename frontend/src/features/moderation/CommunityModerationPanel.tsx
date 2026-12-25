import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../api/session';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { StatusBadge } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import { ReasonRejectDialog } from '../../shared/patterns/ReasonRejectDialog';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Icon,
  ProtectedImage,
  ShortId,
  formatRelativeTime,
} from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../shared/ui/Sheet';

export interface CommunityModerationPanelProps {
  travel: TravelClient;
  busy?: boolean;
}

const resourceId = (row: Resource) =>
  String(row.report_id ?? row.request_id ?? row.id ?? row.review_id ?? row.place_id ?? row.contribution_id ?? '');

type ModerationKind = 'reviews' | 'approved-history' | 'hidden-reviews' | 'reports' | 'contributions' | 'places';

type RejectState =
  | { kind: 'item'; item: Resource; action: string; title: string }
  | { kind: 'media'; reviewId: string; mediaId: string };

export function CommunityModerationPanel({ travel, busy = false }: CommunityModerationPanelProps) {
  const { showToast } = useToast();
  const { text, locale, formatCurrency } = useAppPreferences();
  const [items, setItems] = useState<Resource[]>([]);
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});
  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<ModerationKind>('reports');
  const [detailItem, setDetailItem] = useState<Resource | null>(null);
  const [rejectState, setRejectState] = useState<RejectState | null>(null);

  const isReviewMode = mode === 'reviews' || mode === 'approved-history' || mode === 'hidden-reviews';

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
        // Optional enrichment
      });
    return () => { active = false; };
  }, [travel]);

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
        if (r.status === 'fulfilled' && r.value[1]) resolved[r.value[0]] = r.value[1];
      }
      if (Object.keys(resolved).length > 0) {
        setPlaceNames(prev => ({ ...prev, ...resolved }));
      }
    });
    return () => { active = false; };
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
      setError(
        err instanceof Error
          ? err.message
          : text('Không tải được hàng chờ kiểm duyệt.', 'Could not load moderation queue.'),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setItems([]);
    setDetailItem(null);
    void loadItems();
  }, [mode, travel]);

  async function handleReviewMediaDecision(reviewId: string, mediaId: string, action: 'APPROVE' | 'REJECT', reason = '') {
    setError('');
    setLoading(true);
    try {
      const mediaReason = reason.trim() || 'Ảnh hợp lệ';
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
      setDetailItem(prev => {
        if (!prev || resourceId(prev) !== reviewId) return prev;
        const mediaList = Array.isArray(prev.review_media) ? (prev.review_media as Resource[]) : [];
        return {
          ...prev,
          review_media: mediaList.map(m =>
            String(m.media_id) === mediaId ? { ...m, status: updated.status } : m,
          ),
        };
      });
      showToast(
        action === 'APPROVE'
          ? text('Đã duyệt ảnh đính kèm đánh giá.', 'Approved attached review photo.')
          : text('Đã từ chối ảnh đính kèm đánh giá.', 'Rejected attached review photo.'),
        'success',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Không cập nhật được trạng thái ảnh đính kèm.', 'Could not moderate review media.'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleModerateItem(item: Resource, action: string, customReason = '') {
    const id = resourceId(item);
    const defaultReason =
      mode === 'reviews' && action === 'APPROVE'
        ? 'Đánh giá hợp lệ, đã duyệt'
        : mode === 'contributions' && action === 'APPROVE'
          ? 'Đề xuất hợp lệ, đã duyệt'
          : mode === 'approved-history' && action === 'HIDE'
            ? 'Quản trị viên ẩn đánh giá đã duyệt'
            : mode === 'hidden-reviews' && action === 'RESTORE'
              ? 'Quản trị viên khôi phục đánh giá'
              : mode === 'reports' && action === 'APPROVE'
                ? 'Đã xác minh báo cáo và giữ nguyên đánh giá'
                : mode === 'reports' && action === 'HIDE'
                  ? 'Xác nhận báo cáo đúng sự thật và ẩn đánh giá vi phạm'
                  : mode === 'reports' && action === 'REJECT'
                    ? 'Bỏ qua báo cáo không đủ căn cứ'
                    : '';
    const trimmedReason = customReason.trim() || defaultReason;
    const version = Number(item.version ?? 1);
    setError('');
    setLoading(true);
    try {
      if (mode === 'places') {
        await travel.mutate('catalog', `/admin/places/${encodeURIComponent(id)}/status`, { status: action }, 'PUT', version);
        showToast(text('Đã cập nhật trạng thái địa điểm.', 'Updated place status.'), 'success');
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
      setDetailItem(prev => (prev && resourceId(prev) === id ? null : prev));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Không lưu được quyết định.', 'Could not save moderation decision.'),
      );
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

  function summarizeRow(item: Resource) {
    const relatedPlaceId = String(item.place_id ?? item.target_id ?? '').trim();
    const resolvedPlaceName = relatedPlaceId ? placeNames[relatedPlaceId] : '';
    const fields = item.fields as Resource | undefined;
    let heading = '';
    let quoteBody = '';
    let extraDetail = '';

    if (mode === 'reports') {
      heading = String(item.reason ?? text('Báo cáo nội dung đánh giá', 'Reported review item'));
      quoteBody = item.review_content != null ? String(item.review_content).trim() : '';
      if (quoteBody === heading) quoteBody = '';
    } else if (isReviewMode) {
      const rawText = String(item.content ?? item.body ?? item.description ?? '').trim();
      const explicitTitle = item.title != null ? String(item.title).trim() : '';
      if (explicitTitle && explicitTitle !== rawText) {
        heading = explicitTitle;
        quoteBody = rawText;
      } else if (resolvedPlaceName) {
        heading = `${text('Đánh giá tại', 'Review at')} ${resolvedPlaceName}`;
        quoteBody = rawText;
      } else {
        heading = explicitTitle || text('Đánh giá từ du khách', 'Traveler review');
        quoteBody = rawText !== heading ? rawText : '';
      }
    } else if (mode === 'contributions') {
      heading = String(
        fields?.name ??
          item.name ??
          item.title ??
          resolvedPlaceName ??
          text('Đề xuất chỉnh sửa cộng đồng', 'Community edit suggestion'),
      );
      const parts: string[] = [];
      if (item.type) {
        parts.push(
          String(item.type) === 'ADD'
            ? text('Thêm địa điểm mới', 'New place')
            : text('Cập nhật thông tin', 'Edit existing place'),
        );
      }
      if (fields?.price != null) {
        parts.push(formatCurrency(Number(fields.price), String(fields.currency ?? 'VND')));
      }
      extraDetail = parts.join(' · ');
    } else {
      heading = String(item.name ?? item.title ?? text('Địa điểm nháp', 'Draft place'));
      const desc = String(item.description ?? item.address ?? '').trim();
      if (desc && desc !== heading) extraDetail = desc;
    }

    return { heading, quoteBody, extraDetail, resolvedPlaceName };
  }

  const columns = useMemo(
    () => [
      {
        id: 'content',
        header: text('Nội dung', 'Content'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => {
          const item = row.original;
          const id = resourceId(item);
          const { heading, quoteBody, extraDetail, resolvedPlaceName } = summarizeRow(item);
          const createdRel = formatRelativeTime(item.created_at ?? item.updated_at, locale);
          const actorName =
            mode === 'reports'
              ? resolvePersonLabel(item.reporter_name ?? item.reporter_id)
              : resolvePersonLabel(item.author_name ?? item.display_name ?? item.user_id);
          const reviewMediaList = Array.isArray(item.review_media) ? (item.review_media as Resource[]) : [];

          return (
            <div className="flex min-w-[260px] max-w-[540px] flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--color-text-secondary)]">
                {item.rating != null && <Badge variant="neutral">{`★ ${String(item.rating)}/5`}</Badge>}
                {resolvedPlaceName && !(isReviewMode && heading.includes(resolvedPlaceName)) && (
                  <span className="inline-flex items-center gap-1">
                    <Icon name="pin" size={12} />
                    <span>{resolvedPlaceName}</span>
                  </span>
                )}
                {actorName && <span>{actorName}</span>}
                {createdRel && <span>· {createdRel}</span>}
                <ShortId value={mode === 'reports' && item.review_id != null ? item.review_id : id} />
              </div>
              <p className="m-0 font-bold text-[var(--color-heading)]">{heading}</p>
              {extraDetail && (
                <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">{extraDetail}</p>
              )}
              {quoteBody && (
                <p className="m-0 line-clamp-2 border-l-2 border-[var(--color-border-control)] pl-2.5 text-[13px] italic text-[var(--color-text-secondary)]">
                  “{quoteBody}”
                </p>
              )}
              {isReviewMode && reviewMediaList.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
                    {text(
                      `Ảnh đính kèm review_media (${reviewMediaList.length})`,
                      `Attached review_media (${reviewMediaList.length})`,
                    )}
                  </span>
                  {reviewMediaList.slice(0, 3).map(m => (
                    <ProtectedImage
                      key={String(m.media_id)}
                      src={String(m.admin_preview_url ?? m.public_url ?? '')}
                      alt={text('Ảnh đánh giá', 'Review photo')}
                      className="h-10 w-10 rounded-[6px] object-cover"
                    />
                  ))}
                  <Button type="button" variant="subtle" size="sm" onClick={() => setDetailItem(item)}>
                    {text('Xem ảnh', 'Inspect photos')}
                  </Button>
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: text('Trạng thái', 'Status'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => (
          <StatusBadge status={row.original.report_status ?? row.original.status ?? 'PENDING'} />
        ),
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const item = row.original;
          const { heading } = summarizeRow(item);
          return (
            <div className="mod-action-group flex flex-nowrap items-center justify-end gap-1.5">
              {mode === 'approved-history' ? (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  icon="shield"
                  disabled={loading || busy}
                  onClick={() => void handleModerateItem(item, 'HIDE')}
                >
                  {text('Ẩn đánh giá', 'Hide Review')}
                </Button>
              ) : mode === 'hidden-reviews' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon="check"
                  disabled={loading || busy}
                  onClick={() => void handleModerateItem(item, 'RESTORE')}
                >
                  {text('Khôi phục', 'Restore')}
                </Button>
              ) : mode === 'reports' ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() => void handleModerateItem(item, 'APPROVE')}
                  >
                    {text('Chấp nhận', 'Resolve')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() => void handleModerateItem(item, 'HIDE')}
                  >
                    {text('Ẩn đánh giá', 'Hide Review')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() => void handleModerateItem(item, 'REJECT')}
                  >
                    {text('Bỏ qua', 'Dismiss')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon="check"
                    disabled={loading || busy}
                    onClick={() => void handleModerateItem(item, mode === 'places' ? 'PUBLISHED' : 'APPROVE')}
                  >
                    {text('Duyệt', 'Approve')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    icon="x"
                    disabled={loading || busy}
                    onClick={() =>
                      setRejectState({
                        kind: 'item',
                        item,
                        action: mode === 'places' ? 'HIDDEN' : 'REJECT',
                        title: `${text('Từ chối', 'Reject')}: ${heading}`,
                      })
                    }
                  >
                    {text('Từ chối', 'Reject')}
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [busy, isReviewMode, loading, locale, mode, placeNames, text, userNames],
  );

  const detailMedia = Array.isArray(detailItem?.review_media) ? (detailItem!.review_media as Resource[]) : [];

  return (
    <div className="moderation-console-layout flex flex-col gap-4">
      <Card kind="panel">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>
              {text(
                'Kiểm duyệt cộng đồng',
                'Community Moderation',
              )}
            </CardTitle>
            <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
              {text(
                'Quản lý 6 hàng đợi đánh giá, lịch sử, báo cáo vi phạm, đề xuất chỉnh sửa và địa điểm nháp.',
                'Manage 6 queues for reviews, history, violation reports, edit proposals, and draft places.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={mode} disabled={loading || busy} onValueChange={v => setMode(v as ModerationKind)}>
              <SelectTrigger
                id="moderation-mode-select"
                aria-label={text('Nội dung kiểm duyệt:', 'Moderation Queue:')}
                className="h-10 min-h-10 w-[240px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="reviews">{text('Đánh giá chờ duyệt', 'Pending Reviews')}</SelectItem>
                <SelectItem value="approved-history">{text('Lịch sử đánh giá đã duyệt', 'Approved Reviews History')}</SelectItem>
                <SelectItem value="hidden-reviews">{text('Đánh giá đang ẩn', 'Hidden Reviews')}</SelectItem>
                <SelectItem value="reports">{text('Báo cáo vi phạm cộng đồng', 'Violation Reports')}</SelectItem>
                <SelectItem value="contributions">{text('Đề xuất chỉnh sửa cộng đồng', 'Community Edit Suggestions')}</SelectItem>
                <SelectItem value="places">{text('Địa điểm nháp', 'Catalog Draft Places')}</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon="refresh"
              disabled={loading || busy}
              onClick={() => void loadItems()}
            >
              {text('Làm mới hàng đợi', 'Refresh Queue')}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="m-0 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-2.5 font-medium text-[var(--status-error-fg)]">
              {error}
            </p>
          )}

          <DataTable
            ariaLabel={text('Bảng hàng đợi kiểm duyệt cộng đồng', 'Community moderation queue table')}
            data={items}
            columns={columns}
            getRowId={(r, i) => resourceId(r) || String(i)}
            comfortable
            loading={loading}
            rowClassName={() => 'moderation-card moderation-row'}
            selectionResetKey={mode}
            emptyTitle={text('Hàng đợi trống', 'Queue is empty')}
            emptyDescription={text(
              'Chưa có nội dung trong hàng đợi này. Mọi dữ liệu hiện đều tuân thủ quy chuẩn cộng đồng!',
              'No items in this moderation queue.',
            )}
          />
        </CardContent>
      </Card>

      {/* Media & Details Sheet */}
      <Sheet open={Boolean(detailItem)} onOpenChange={open => { if (!open) setDetailItem(null); }}>
        <SheetContent side="right" closeLabel={text('Đóng chi tiết', 'Close details')} className="w-full max-w-[520px] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{text('Chi tiết & ảnh đính kèm', 'Details & attached media')}</SheetTitle>
            <SheetDescription>
              {text('Duyệt hoặc từ chối từng ảnh review_media.', 'Approve or reject each review_media attachment.')}
            </SheetDescription>
          </SheetHeader>
          {detailItem && (
            <div className="mt-5 flex flex-col gap-4">
              <p className="m-0 text-[14px] leading-[22px] text-[var(--color-text-primary)]">
                {String(detailItem.content ?? detailItem.body ?? detailItem.reason ?? '')}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {detailMedia.map(m => {
                  const mid = String(m.media_id);
                  const mStatus = String(m.status ?? 'PENDING');
                  return (
                    <div key={mid} className="flex flex-col gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                      <ProtectedImage
                        src={String(m.admin_preview_url ?? m.public_url ?? '')}
                        alt={`${text('Ảnh đánh giá', 'Review photo')} ${mid.slice(0, 8)}`}
                        className="h-32 w-full rounded-[8px] object-cover"
                      />
                      <StatusBadge status={mStatus} />
                      {!m.external_catalog && (mode === 'reviews' || mode === 'approved-history') && (
                        <div className="flex gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="flex-1"
                            disabled={loading || mStatus === 'APPROVED'}
                            onClick={() => void handleReviewMediaDecision(resourceId(detailItem), mid, 'APPROVE')}
                          >
                            {text('Duyệt ảnh', 'Approve')}
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            className="flex-1"
                            disabled={loading || mStatus === 'REJECTED'}
                            onClick={() => setRejectState({ kind: 'media', reviewId: resourceId(detailItem), mediaId: mid })}
                          >
                            {text('Từ chối', 'Reject')}
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <ReasonRejectDialog
        open={Boolean(rejectState)}
        onOpenChange={open => { if (!open) setRejectState(null); }}
        title={
          rejectState?.kind === 'media'
            ? text('Từ chối ảnh đính kèm', 'Reject attached photo')
            : rejectState?.title ?? text('Từ chối nội dung', 'Reject item')
        }
        description={text('Lý do từ chối là bắt buộc và được lưu vào lịch sử kiểm duyệt.', 'A rejection reason is required and recorded in the moderation log.')}
        loading={loading}
        onConfirm={async reason => {
          if (!rejectState) return;
          const target = rejectState;
          setRejectState(null);
          if (target.kind === 'media') {
            await handleReviewMediaDecision(target.reviewId, target.mediaId, 'REJECT', reason);
          } else {
            await handleModerateItem(target.item, target.action, reason);
          }
        }}
      />
    </div>
  );
}
