import { useEffect, useState } from 'react';
import type { ApiClient, Page, Resource, TravelClient } from '../../shared/api';
import { tokenStore } from '../../api/session';
import { Badge, Button, Icon, RoundedSelect } from '../../shared/ui';
import { useToast } from '../../app/providers/ToastProvider';
import './admin-approval.css';

export interface AdminApprovalDashboardProps {
  travel: TravelClient;
  apiClient: ApiClient;
}

type ApprovalTab = 'kyc' | 'contribute';

export function AdminApprovalDashboard({ travel }: AdminApprovalDashboardProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ApprovalTab>('kyc');
  const [kycFilter, setKycFilter] = useState('PENDING');
  const [contribFilter, setContribFilter] = useState('PENDING_APPROVAL');
  const [businesses, setBusinesses] = useState<Resource[]>([]);
  const [contributions, setContributions] = useState<Resource[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadKycQueue(status = kycFilter) {
    setLoading(true);
    setError('');
    try {
      const page = await travel.read<Page>('identity', `/admin/businesses?status=${encodeURIComponent(status)}&limit=50`);
      setBusinesses(page.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách hồ sơ KYC doanh nghiệp.');
    } finally {
      setLoading(false);
    }
  }

  async function loadContributeQueue(status = contribFilter) {
    setLoading(true);
    setError('');
    try {
      const page = await travel.read<Page>(
        'catalog',
        `/admin/places/contributions?status=${encodeURIComponent(status)}&authorType=USER&limit=50`,
      );
      setContributions(page.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách bài đóng góp.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === 'kyc') {
      void loadKycQueue(kycFilter);
    } else {
      void loadContributeQueue(contribFilter);
    }
  }, [activeTab, kycFilter, contribFilter]);

  async function handleOpenProtectedDocument(url: string, download = false) {
    const trimmed = url.trim();
    if (!trimmed) return;
    if (/^https?:\/\//i.test(trimmed) && !trimmed.includes('/api/')) {
      window.open(trimmed, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const access = tokenStore.get()?.access_token;
      const resp = await fetch(trimmed, {
        headers: access ? { Authorization: `Bearer ${access}` } : {},
      });
      if (!resp.ok) {
        throw new Error(`Không mở được tệp (HTTP ${resp.status}).`);
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `giay-phep-dkdn.${blob.type.includes('pdf') ? 'pdf' : blob.type.includes('png') ? 'png' : 'jpg'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
      } else {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải tài liệu pháp lý.', 'error');
    }
  }

  async function handleKycDecision(biz: Resource, decision: 'APPROVED' | 'REJECTED') {
    const id = String(biz.business_profile_id ?? biz.id ?? biz.user_id);
    const reason = (reasons[id] ?? '').trim();
    if (decision === 'REJECTED' && !reason) {
      setError('Vui lòng nhập lý do từ chối hồ sơ KYC doanh nghiệp.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await travel.mutate(
        'identity',
        `/admin/businesses/${encodeURIComponent(id)}/kyc-status`,
        {
          kyc_status: decision,
          rejection_reason: decision === 'REJECTED' ? reason : null,
        },
        'PATCH',
      );
      showToast(
        decision === 'APPROVED'
          ? `Đã duyệt KYC cho doanh nghiệp "${String(biz.company_name)}"!`
          : `Đã từ chối hồ sơ KYC của "${String(biz.company_name)}".`,
        'success',
      );
      await loadKycQueue(kycFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái KYC.');
    } finally {
      setLoading(false);
    }
  }

  async function handleContributeDecision(place: Resource, status: 'PUBLISHED' | 'REJECTED') {
    const id = String(place.place_id ?? place.id);
    const reason = (reasons[id] ?? '').trim();
    if (status === 'REJECTED' && !reason) {
      setError('Vui lòng nhập lý do từ chối bài đóng góp của người dùng.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await travel.mutate(
        'catalog',
        `/admin/places/${encodeURIComponent(id)}/status`,
        {
          status,
          rejection_reason: status === 'REJECTED' ? reason : null,
        },
        'PATCH',
        Number(place.version),
      );
      showToast(
        status === 'PUBLISHED'
          ? `Đã duyệt xuất bản địa điểm "${String(place.name)}"!`
          : `Đã từ chối bài đóng góp "${String(place.name)}".`,
        'success',
      );
      await loadContributeQueue(contribFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái bài đóng góp.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="travel-panel admin-approval-hub" aria-label="Phê duyệt KYC Doanh nghiệp và Bài đóng góp">
      <div className="admin-approval-header">
        <div>
          <h2 style={{ margin: '0 0 4px', fontSize: '1.35rem', fontWeight: 800 }}>
            Trung tâm Phê duyệt KYC & Kiểm duyệt Contribute
          </h2>
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
            Xét duyệt pháp nhân doanh nghiệp (KYB/KYC) và kiểm duyệt bài đóng góp địa điểm từ tài khoản cá nhân.
          </p>
        </div>

        <div className="admin-approval-tabs" role="tablist" aria-label="Loại phê duyệt quản trị">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'kyc'}
            className={`admin-approval-tab ${activeTab === 'kyc' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('kyc')}
          >
            <Icon name="building" size={16} />
            <span>Duyệt Doanh nghiệp (KYC Approval)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'contribute'}
            className={`admin-approval-tab ${activeTab === 'contribute' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('contribute')}
          >
            <Icon name="pin" size={16} />
            <span>Duyệt Bài đóng góp (Contribute Moderation)</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(220,38,38,0.1)', color: 'var(--color-destructive)', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {activeTab === 'kyc' && (
        <>
          <div className="admin-approval-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label htmlFor="admin-kyc-status-filter" style={{ margin: 0, fontWeight: 600 }}>
                Trạng thái KYC:
              </label>
              <RoundedSelect
                id="admin-kyc-status-filter"
                fitContent
                label="Trạng thái KYC"
                value={kycFilter}
                disabled={loading}
                onChange={setKycFilter}
                options={[
                  { value: 'PENDING', label: 'Chờ duyệt (PENDING)' },
                  { value: 'APPROVED', label: 'Đã duyệt (APPROVED)' },
                  { value: 'REJECTED', label: 'Đã từ chối (REJECTED)' },
                  { value: 'ALL', label: 'Tất cả hồ sơ' },
                ]}
              />
            </div>
            <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={() => void loadKycQueue(kycFilter)}>
              <Icon name="refresh" size={14} /> Làm mới danh sách KYC
            </Button>
          </div>

          {businesses.length === 0 && !loading ? (
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              Không có hồ sơ doanh nghiệp nào ở trạng thái {kycFilter}.
            </p>
          ) : (
            <div className="admin-approval-grid">
              {businesses.map(biz => {
                const id = String(biz.business_profile_id ?? biz.id ?? biz.user_id);
                const status = String(biz.kyc_status ?? 'PENDING');
                const licenseUrl = String(biz.business_license_url ?? '');
                return (
                  <article key={id} className="admin-approval-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px', fontSize: '1.1rem' }}>{String(biz.company_name)}</h3>
                        <small style={{ color: 'var(--color-text-secondary)' }}>{String(biz.email ?? '')}</small>
                      </div>
                      <Badge variant={status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning'}>
                        {status}
                      </Badge>
                    </div>

                    <dl className="admin-approval-dl">
                      <dt>Mã số thuế:</dt>
                      <dd>{String(biz.tax_code ?? '—')}</dd>
                      <dt>Điện thoại:</dt>
                      <dd>{String(biz.phone_number ?? '—')}</dd>
                      <dt>Trụ sở chính:</dt>
                      <dd>{String(biz.headquarters_address ?? '—')}</dd>
                    </dl>

                    <div className="admin-bank-box">
                      <strong>Tài khoản ngân hàng doanh nghiệp</strong>
                      <span>Ngân hàng: {String(biz.bank_name ?? '—')} ({String(biz.bank_branch ?? '—')})</span>
                      <span>Số TK: <code>{String(biz.bank_account_number ?? '—')}</code></span>
                      <span>Chủ TK: {String(biz.bank_account_holder ?? '—')}</span>
                    </div>

                    {licenseUrl && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleOpenProtectedDocument(licenseUrl, false)}
                        >
                          <Icon name="eye" size={14} /> Xem Giấy phép ĐKDN
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleOpenProtectedDocument(licenseUrl, true)}
                        >
                          Tải xuống
                        </Button>
                      </div>
                    )}

                    {biz.rejection_reason != null && (
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-destructive)', fontWeight: 600 }}>
                        Lý do từ chối trước đó: {String(biz.rejection_reason)}
                      </p>
                    )}

                    <div className="admin-approval-actions">
                      <input
                        type="text"
                        placeholder="Nhập lý do từ chối (bắt buộc khi chọn Từ chối)..."
                        aria-label={`Lý do xét duyệt KYC cho ${String(biz.company_name)}`}
                        value={reasons[id] ?? ''}
                        onChange={e => setReasons(prev => ({ ...prev, [id]: e.target.value }))}
                      />
                      <div className="admin-approval-btn-row">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={loading || status === 'APPROVED'}
                          onClick={() => void handleKycDecision(biz, 'APPROVED')}
                        >
                          <Icon name="check" size={14} /> Duyệt (APPROVED)
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={loading}
                          onClick={() => void handleKycDecision(biz, 'REJECTED')}
                        >
                          <Icon name="x" size={14} /> Từ chối (REJECTED)
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'contribute' && (
        <>
          <div className="admin-approval-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label htmlFor="admin-contrib-status-filter" style={{ margin: 0, fontWeight: 600 }}>
                Trạng thái bài đóng góp (USER):
              </label>
              <RoundedSelect
                id="admin-contrib-status-filter"
                fitContent
                label="Trạng thái bài đóng góp"
                value={contribFilter}
                disabled={loading}
                onChange={setContribFilter}
                options={[
                  { value: 'PENDING_APPROVAL', label: 'Chờ duyệt (PENDING_APPROVAL)' },
                  { value: 'PUBLISHED', label: 'Đã xuất bản (PUBLISHED)' },
                  { value: 'REJECTED', label: 'Đã từ chối (REJECTED)' },
                ]}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={loading}
              onClick={() => void loadContributeQueue(contribFilter)}
            >
              <Icon name="refresh" size={14} /> Làm mới danh sách bài đăng
            </Button>
          </div>

          {contributions.length === 0 && !loading ? (
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              Không có bài đóng góp nào từ người dùng ở trạng thái {contribFilter}.
            </p>
          ) : (
            <div className="admin-approval-grid">
              {contributions.map(place => {
                const id = String(place.place_id ?? place.id);
                const status = String(place.status ?? 'PENDING_APPROVAL');
                const imgs = Array.isArray(place.image_urls) ? (place.image_urls as string[]) : [];
                const gmaps = String(place.google_maps_url ?? '');
                return (
                  <article key={id} className="admin-approval-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px', fontSize: '1.1rem' }}>{String(place.name)}</h3>
                        <small style={{ color: 'var(--color-text-secondary)' }}>
                          Người đăng: {String(place.author_type ?? 'USER')} · {String(place.business_category ?? 'Địa điểm')}
                        </small>
                      </div>
                      <Badge variant={status === 'PUBLISHED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning'}>
                        {status}
                      </Badge>
                    </div>

                    {imgs.length > 0 && (
                      <div className="admin-contrib-thumbs">
                        {imgs.map((src, i) => (
                          <a key={`${id}-img-${i}`} href={src} target="_blank" rel="noopener noreferrer">
                            <img src={src} alt={`${String(place.name)} ${i + 1}`} />
                          </a>
                        ))}
                      </div>
                    )}

                    <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.5 }}>
                      {String(place.description ?? '')}
                    </p>

                    <dl className="admin-approval-dl">
                      <dt>Địa chỉ:</dt>
                      <dd>{String(place.address ?? '—')}</dd>
                      <dt>Tọa độ:</dt>
                      <dd>
                        {String(place.latitude ?? '')}, {String(place.longitude ?? '')}
                      </dd>
                    </dl>

                    {gmaps && (
                      <div>
                        <a
                          href={gmaps}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--color-primary)' }}
                        >
                          Mở trên Google Maps ↗
                        </a>
                      </div>
                    )}

                    <div className="admin-approval-actions">
                      <input
                        type="text"
                        placeholder="Lý do từ chối bài đóng góp (nếu từ chối)..."
                        aria-label={`Lý do xét duyệt bài đóng góp ${String(place.name)}`}
                        value={reasons[id] ?? ''}
                        onChange={e => setReasons(prev => ({ ...prev, [id]: e.target.value }))}
                      />
                      <div className="admin-approval-btn-row">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={loading || status === 'PUBLISHED'}
                          onClick={() => void handleContributeDecision(place, 'PUBLISHED')}
                        >
                          <Icon name="check" size={14} /> Duyệt xuất bản (PUBLISHED)
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={loading || status === 'REJECTED'}
                          onClick={() => void handleContributeDecision(place, 'REJECTED')}
                        >
                          <Icon name="x" size={14} /> Từ chối (REJECTED)
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
