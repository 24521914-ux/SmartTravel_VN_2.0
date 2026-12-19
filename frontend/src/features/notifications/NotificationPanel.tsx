import { useEffect, useState } from 'react';
import { Badge, Icon, ErrorState, localizeModerationStatus } from '../../shared/ui';
import type { TravelClient, Resource, Page } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';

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
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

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
      const data = await travel.read<Page>('identity', `/me/notifications${next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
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
      const updated = await travel.mutate('identity', `/me/notifications/${encodeURIComponent(id)}/read`, undefined, 'PATCH');
      setNotifications(prev =>
        prev.map(n =>
          String(n.id ?? n.notification_id) === id
            ? { ...n, ...updated, read: true }
            : n,
        ),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  const visibleNotifications = notifications.filter(n => {
    if (categoryFilter === 'ALL') return true;
    return String(n.category ?? 'SYSTEM').toUpperCase() === categoryFilter;
  });

  function badgeVariantForStatus(statusBadge: string): 'success' | 'danger' | 'warning' | 'neutral' {
    if (statusBadge === 'APPROVED' || statusBadge === 'PUBLISHED') return 'success';
    if (statusBadge === 'REJECTED' || statusBadge === 'HIDDEN') return 'danger';
    if (statusBadge.includes('PENDING')) return 'warning';
    return 'neutral';
  }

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
    <div className="notifications-layout" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          {text(
            'Theo dõi kết quả xét duyệt KYC doanh nghiệp, bài đăng đóng góp địa điểm, đánh giá cộng đồng và lịch trình.',
            'Track updates on Business KYC verification, contributed places, community reviews, and trip itineraries.',
          )}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {(['ALL', 'KYC', 'CONTRIBUTE', 'REVIEW'] as const).map(cat => (
            <button
              key={cat}
              type="button"
              className={categoryFilter === cat ? 'btn-primary' : 'btn-subtle'}
              style={{ padding: '6px 12px', fontSize: '0.82rem' }}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat === 'ALL' ? text('Tất cả', 'All') : categoryLabel(cat)}
            </button>
          ))}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadNotifications()}
            disabled={loading || busy}
          >
            <Icon name="refresh" size={15} /> {text('Làm mới', 'Refresh')}
          </button>
        </div>
      </div>

      {error && <ErrorState onRetry={() => void loadNotifications()} />}
      {loading && <p role="status">{text('Đang tải thông báo...', 'Loading notifications...')}</p>}
      {visibleNotifications.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {visibleNotifications.map((notif, idx) => {
            const isRead = Boolean(notif.read ?? notif.is_read);
            const cat = String(notif.category ?? 'SYSTEM').toUpperCase();
            const statusBadge = String(notif.status_badge ?? '');
            const reason = notif.reason != null && String(notif.reason).trim() !== '' ? String(notif.reason) : '';
            return (
              <article
                key={String(notif.notification_id ?? notif.id ?? idx)}
                className="travel-panel"
                style={{
                  padding: '16px 20px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '16px',
                  background: isRead ? 'var(--color-surface)' : 'var(--color-primary-light)',
                  borderColor: isRead ? 'var(--color-border)' : 'var(--color-primary)',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: isRead ? 'var(--color-surface-sunken)' : 'var(--color-primary)',
                    color: isRead ? 'var(--color-text-secondary)' : '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Icon name={cat === 'KYC' ? 'building' : cat === 'CONTRIBUTE' ? 'pin' : 'bell'} size={18} />
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Badge variant="neutral">{categoryLabel(cat)}</Badge>
                      {statusBadge && (
                        <Badge variant={badgeVariantForStatus(statusBadge)}>
                          {localizeModerationStatus(statusBadge, text)}
                        </Badge>
                      )}
                      <h3 style={{ fontSize: '1.03rem', margin: 0, fontWeight: 700 }}>
                        {String(notif.title ?? text('Thông báo hệ thống', 'System notification'))}
                      </h3>
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      {notif.created_at
                        ? new Date(String(notif.created_at)).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')
                        : text('Mới', 'New')}
                    </span>
                  </div>

                  {Boolean(notif.body ?? notif.content) && (
                    <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', margin: '4px 0 8px 0', lineHeight: 1.5 }}>
                      {String(notif.body ?? notif.content ?? '')}
                    </p>
                  )}

                  {reason && (
                    <div
                      style={{
                        margin: '6px 0 10px',
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: statusBadge === 'REJECTED' || statusBadge === 'HIDDEN'
                          ? 'rgba(220, 38, 38, 0.09)'
                          : 'var(--color-surface-subtle)',
                        border: '1px solid var(--color-border)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <strong>{text('Lý do / Ghi chú từ Quản trị viên: ', 'Moderator Reason / Note: ')}</strong>
                      <span>{reason}</span>
                    </div>
                  )}

                  {!isRead && (
                    <button
                      type="button"
                      className="btn-subtle"
                      style={{ padding: '2px 8px', fontSize: '0.8125rem', color: 'var(--color-primary)' }}
                      onClick={() => void handleMarkAsRead(notif)}
                      disabled={loading || busy}
                    >
                      {text('Đánh dấu đã đọc', 'Mark as read')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        !loading && (
          <div className="empty-subtle">
            <Icon name="bell" size={38} />
            <h3 style={{ margin: 0, fontSize: '1.08rem' }}>
              {text('Bạn đã xem hết cập nhật', 'You are all caught up')}
            </h3>
            <p>{text('Bạn chưa có thông báo mới nào.', 'You have no notifications yet.')}</p>
          </div>
        )
      )}

      {cursor && (
        <button type="button" className="btn-secondary" disabled={loading || busy} onClick={() => void loadNotifications(cursor)}>
          {text('Xem thêm thông báo', 'Load more notifications')}
        </button>
      )}
    </div>
  );
}
