import { useEffect, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { EmptyState, ErrorState, PageHeader, StatusBadge } from '../../shared/patterns';
import { Badge, Button, Card, CardContent, Icon } from '../../shared/ui';
import { Tabs, TabsList, TabsTrigger } from '../../shared/ui/Tabs';

export interface NotificationPanelProps {
  travel: TravelClient;
  busy?: boolean;
}

export function NotificationPanel({ travel, busy = false }: NotificationPanelProps) {
  const { text, locale } = useAppPreferences();
  const [notifications, setNotifications] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'KYC' | 'CONTRIBUTE' | 'REVIEW'>('ALL');

  async function loadNotifications(next?: string) {
    setLoading(true);
    setError(false);
    try {
      if (!next) {
        try {
          const richData = await travel.read<Page>('identity', '/me/notifications?rich=true&limit=50');
          setNotifications(richData.items ?? []);
          setCursor(richData.next_cursor ?? null);
          return;
        } catch {
          // Fallback to standard frozen notification feed if stubbed
        }
      }
      const data = await travel.read<Page>(
        'identity',
        `/me/notifications${next ? `?cursor=${encodeURIComponent(next)}` : ''}`,
      );
      setNotifications(previous => (next ? [...previous, ...data.items] : data.items));
      setCursor(data.next_cursor ?? null);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNotifications();
  }, [travel]);

  async function handleMarkAsRead(notif: Resource) {
    const id = String(notif.id ?? notif.notification_id ?? '');
    setLoading(true);
    setError(false);
    try {
      const updated = await travel.mutate(
        'identity',
        `/me/notifications/${encodeURIComponent(id)}/read`,
        undefined,
        'PATCH',
      );
      setNotifications(prev =>
        prev.map(n =>
          String(n.id ?? n.notification_id) === id ? { ...n, ...updated, read: true } : n,
        ),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  const unreadCount = notifications.filter(n => !(n.read ?? n.is_read)).length;

  const visibleNotifications = notifications.filter(n => {
    if (categoryFilter === 'ALL') return true;
    return String(n.category ?? 'SYSTEM').toUpperCase() === categoryFilter;
  });

  function categoryLabel(cat: string): string {
    switch (cat) {
      case 'KYC':
        return text('KYC Doanh nghiệp', 'Business KYC');
      case 'CONTRIBUTE':
        return text('Đóng góp địa điểm', 'Place Contribution');
      case 'REVIEW':
        return text('Đánh giá cộng đồng', 'Community Review');
      case 'TRIP':
        return text('Lịch trình', 'Trip');
      default:
        return text('Hệ thống', 'System');
    }
  }

  return (
    <div className="notifications-layout mx-auto flex w-full max-w-[960px] flex-col gap-6 px-4 pt-8 pb-16 md:px-6 md:pt-10 lg:px-8">
      <PageHeader
        title={text('Thông báo', 'Notifications')}
        description={text(
          'Theo dõi kết quả xét duyệt KYC doanh nghiệp, bài đăng đóng góp địa điểm, đánh giá cộng đồng và lịch trình.',
          'Track updates on Business KYC verification, contributed places, community reviews, and trip itineraries.',
        )}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {unreadCount > 0 && (
              <Badge variant="info" className="tabular-nums">
                {text(`${unreadCount} chưa đọc`, `${unreadCount} unread`)}
              </Badge>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon="refresh"
              onClick={() => void loadNotifications()}
              disabled={loading || busy}
            >
              {text('Làm mới', 'Refresh')}
            </Button>
          </div>
        }
      />

      <Tabs
        value={categoryFilter}
        onValueChange={v => setCategoryFilter(v as 'ALL' | 'KYC' | 'CONTRIBUTE' | 'REVIEW')}
      >
        <TabsList aria-label={text('Lọc thông báo theo loại', 'Filter notifications by category')}>
          <TabsTrigger value="ALL">{text('Tất cả', 'All')}</TabsTrigger>
          <TabsTrigger value="KYC">{text('KYC', 'KYC')}</TabsTrigger>
          <TabsTrigger value="CONTRIBUTE">{text('Đóng góp', 'Contributions')}</TabsTrigger>
          <TabsTrigger value="REVIEW">{text('Đánh giá', 'Reviews')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {error && <ErrorState onRetry={() => void loadNotifications()} />}

      {loading && (
        <p role="status" className="m-0 text-[14px] text-[var(--color-text-secondary)]">
          {text('Đang tải thông báo...', 'Loading notifications...')}
        </p>
      )}

      {visibleNotifications.length > 0 ? (
        <div className="flex flex-col gap-3">
          {visibleNotifications.map((notif, idx) => {
            const isRead = Boolean(notif.read ?? notif.is_read);
            const cat = String(notif.category ?? 'SYSTEM').toUpperCase();
            const statusBadge = String(notif.status_badge ?? '');
            const reason = notif.reason != null && String(notif.reason).trim() !== '' ? String(notif.reason) : '';
            const isNegative = statusBadge === 'REJECTED' || statusBadge === 'HIDDEN';

            return (
              <Card
                key={String(notif.notification_id ?? notif.id ?? idx)}
                kind="panel"
                className={cn(
                  'transition-colors',
                  !isRead && 'border-l-4 border-l-[var(--color-link)] bg-[var(--selection-bg)]/45',
                )}
              >
                <CardContent className="mt-0 flex items-start gap-4">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                      isRead
                        ? 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
                        : 'bg-[var(--color-link)] text-[var(--color-text-inverse)]',
                    )}
                  >
                    <Icon name={cat === 'KYC' ? 'building' : cat === 'CONTRIBUTE' ? 'pin' : 'bell'} size={18} />
                  </span>

                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="neutral">{categoryLabel(cat)}</Badge>
                        {statusBadge && <StatusBadge status={statusBadge} />}
                        {!isRead && (
                          <span
                            className="inline-block h-2 w-2 rounded-full bg-[var(--color-link)]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <span className="text-[12px] leading-[18px] text-[var(--color-text-secondary)] tabular-nums">
                        {notif.created_at
                          ? new Date(String(notif.created_at)).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')
                          : text('Mới', 'New')}
                      </span>
                    </div>

                    <h3 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                      {String(notif.title ?? text('Thông báo hệ thống', 'System notification'))}
                    </h3>

                    {Boolean(notif.body ?? notif.content) && (
                      <p className="m-0 text-[14px] leading-[22px] text-[var(--color-text-secondary)]">
                        {String(notif.body ?? notif.content ?? '')}
                      </p>
                    )}

                    {reason && (
                      <div
                        className={cn(
                          'rounded-[10px] border px-3 py-2 text-[14px] leading-[20px]',
                          isNegative
                            ? 'border-[var(--status-error-fg)]/40 bg-[var(--status-error-bg)] text-[var(--status-error-fg)]'
                            : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)]',
                        )}
                      >
                        <strong>
                          {text('Lý do / Ghi chú từ Quản trị viên: ', 'Moderator Reason / Note: ')}
                        </strong>
                        <span>{reason}</span>
                      </div>
                    )}

                    {!isRead && (
                      <div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleMarkAsRead(notif)}
                          disabled={loading || busy}
                        >
                          {text('Đánh dấu đã đọc', 'Mark as read')}
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        !loading && (
          <EmptyState
            icon="bell"
            title={text('Bạn đã xem hết cập nhật', 'You are all caught up')}
            description={text('Bạn chưa có thông báo mới nào.', 'You have no notifications yet.')}
          />
        )
      )}

      {cursor && (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={loading || busy}
            onClick={() => void loadNotifications(cursor)}
          >
            {text('Xem thêm thông báo', 'Load more notifications')}
          </Button>
        </div>
      )}
    </div>
  );
}
