import { useEffect, useState, type FormEvent } from 'react';
import type { ApiClient, Page, Resource, TravelClient } from '../../shared/api';
import { tokenStore } from '../../api/session';
import { Button, Icon, ProtectedImage, RoundedSelect, ShortId, formatRelativeTime, localizeModerationStatus } from '../../shared/ui';
import { useToast } from '../../app/providers/ToastProvider';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import './admin-approval.css';

export interface AdminApprovalDashboardProps {
  travel: TravelClient;
  apiClient: ApiClient;
  defaultTab?: 'kyc' | 'contribute';
}

type ApprovalTab = 'kyc' | 'contribute';

interface QuickEditDraft {
  placeId: string;
  version: number;
  name: string;
  description: string;
  category: string;
  servicesText: string;
  geographicUnitId: string;
  latitude: string;
  longitude: string;
  googleMapsUrl: string;
  retainedImageUrls: string[];
}

function badgeClassForStatus(raw: string): 'is-open' | 'is-pending' | 'is-approved' | 'is-hidden' | 'is-rejected' {
  const code = raw.toUpperCase();
  if (code === 'APPROVED' || code === 'PUBLISHED') return 'is-approved';
  if (code === 'HIDDEN') return 'is-hidden';
  if (code === 'REJECTED') return 'is-rejected';
  return 'is-pending';
}

export function AdminApprovalDashboard({
  travel,
  defaultTab = 'kyc',
}: AdminApprovalDashboardProps) {
  const { showToast } = useToast();
  const { text, locale } = useAppPreferences();
  const [activeTab, setActiveTab] = useState<ApprovalTab>(defaultTab);
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);
  const [kycFilter, setKycFilter] = useState('PENDING');
  const [contribFilter, setContribFilter] = useState('PENDING_APPROVAL');
  const [authorTypeFilter, setAuthorTypeFilter] = useState<'ALL' | 'USER' | 'BUSINESS'>('ALL');
  const [licenseFilter, setLicenseFilter] = useState<'ALL' | 'WITH_LICENSE' | 'WITHOUT_LICENSE'>('ALL');

  const [businesses, setBusinesses] = useState<Resource[]>([]);
  const [contributions, setContributions] = useState<Resource[]>([]);
  const [geoUnits, setGeoUnits] = useState<Resource[]>([]);
  const [categories, setCategories] = useState<Resource[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Quick-Edit & Approve Drawer state
  const [quickEdit, setQuickEdit] = useState<QuickEditDraft | null>(null);
  const [quickEditSaving, setQuickEditSaving] = useState(false);
  const [quickEditError, setQuickEditError] = useState('');

  async function loadReferenceData() {
    if (geoUnits.length > 0 && categories.length > 0) return;
    const [geoRes, catRes] = await Promise.allSettled([
      travel.read<Page>('catalog', '/geographic-units?limit=100'),
      travel.read<Page>('catalog', '/categories?limit=100'),
    ]);
    if (geoRes.status === 'fulfilled') setGeoUnits(geoRes.value.items ?? []);
    if (catRes.status === 'fulfilled') setCategories(catRes.value.items ?? []);
  }

  async function loadKycQueue(status = kycFilter) {
    setLoading(true);
    setError('');
    try {
      const page = await travel.read<Page>('identity', `/admin/businesses?status=${encodeURIComponent(status)}&limit=50`);
      setBusinesses(page.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được danh sách hồ sơ KYC doanh nghiệp.', 'Could not load business KYC profiles.'));
    } finally {
      setLoading(false);
    }
  }

  async function loadContributeQueue(
    status = contribFilter,
    authorType = authorTypeFilter,
    hasLicense = licenseFilter,
  ) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        status,
        authorType,
        limit: '50',
      });
      if (hasLicense === 'WITH_LICENSE') params.set('hasBranchLicense', 'true');
      else if (hasLicense === 'WITHOUT_LICENSE') params.set('hasBranchLicense', 'false');
      const page = await travel.read<Page>('catalog', `/admin/places/contributions?${params.toString()}`);
      setContributions(page.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được danh sách bài đóng góp.', 'Could not load contributed places.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === 'kyc') {
      void loadKycQueue(kycFilter);
    } else {
      void loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter);
      void loadReferenceData();
    }
  }, [activeTab, kycFilter, contribFilter, authorTypeFilter, licenseFilter]);

  async function handleOpenProtectedDocument(url: string, download = false, filenamePrefix = 'giay-phep') {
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
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `${filenamePrefix}.${blob.type.includes('pdf') ? 'pdf' : blob.type.includes('png') ? 'png' : 'jpg'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
      } else {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? `${text('Không thể mở tài liệu pháp lý', 'Could not open legal document')} (${err.message})`
          : text('Không thể mở tài liệu pháp lý.', 'Could not open legal document.'),
        'error',
      );
    }
  }

  async function handleKycDecision(biz: Resource, decision: 'APPROVED' | 'REJECTED') {
    const id = String(biz.business_profile_id ?? biz.id ?? biz.user_id);
    const reason = (reasons[id] ?? '').trim();
    if (decision === 'REJECTED' && !reason) {
      setError(text('Vui lòng nhập lý do từ chối hồ sơ KYC doanh nghiệp.', 'Please enter a rejection reason for the business KYC profile.'));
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
          ? text(`Đã duyệt KYC cho doanh nghiệp "${String(biz.company_name)}"!`, `Approved KYC for "${String(biz.company_name)}"!`)
          : text(`Đã từ chối hồ sơ KYC của "${String(biz.company_name)}".`, `Rejected KYC for "${String(biz.company_name)}".`),
        'success',
      );
      await loadKycQueue(kycFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không thể cập nhật trạng thái KYC.', 'Could not update KYC status.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleContributeDecision(place: Resource, status: 'PUBLISHED' | 'REJECTED' | 'HIDDEN') {
    const id = String(place.place_id ?? place.id);
    const reason = (reasons[id] ?? '').trim();
    if ((status === 'REJECTED' || status === 'HIDDEN') && !reason) {
      setError(text('Vui lòng nhập lý do trước khi từ chối hoặc tạm ẩn bài đăng.', 'Please provide a reason before rejecting or hiding this place.'));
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
          rejection_reason: status === 'PUBLISHED' ? null : reason,
        },
        'PATCH',
        Number(place.version),
      );
      showToast(
        status === 'PUBLISHED'
          ? text(`Đã duyệt xuất bản địa điểm "${String(place.name)}"!`, `Published "${String(place.name)}"!`)
          : status === 'HIDDEN'
            ? text(`Đã tạm ẩn cơ sở/địa điểm "${String(place.name)}".`, `Hidden "${String(place.name)}".`)
            : text(`Đã từ chối bài đóng góp "${String(place.name)}".`, `Rejected "${String(place.name)}".`),
        'success',
      );
      setContributions(prev =>
        contribFilter === 'ALL' ? prev.map(p => (String(p.place_id ?? p.id) === id ? { ...p, status } : p)) : prev.filter(p => String(p.place_id ?? p.id) !== id),
      );
      await loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không thể cập nhật trạng thái bài đóng góp.', 'Could not update place status.'));
    } finally {
      setLoading(false);
    }
  }

  function openQuickEditDrawer(place: Resource) {
    void loadReferenceData();
    const imgs = Array.isArray(place.image_urls) ? (place.image_urls as string[]) : [];
    const svcs = Array.isArray(place.services) ? (place.services as string[]) : [];
    setQuickEditError('');
    setQuickEdit({
      placeId: String(place.place_id ?? place.id),
      version: Number(place.version ?? 1),
      name: String(place.name ?? ''),
      description: String(place.description ?? ''),
      category: String(place.business_category ?? ''),
      servicesText: svcs.join(', '),
      geographicUnitId: String(place.geographic_unit_id ?? ''),
      latitude: place.latitude != null ? String(place.latitude) : '',
      longitude: place.longitude != null ? String(place.longitude) : '',
      googleMapsUrl: String(place.google_maps_url ?? ''),
      retainedImageUrls: [...imgs],
    });
  }

  async function handleSaveQuickEditAndApprove(e: FormEvent) {
    e.preventDefault();
    if (!quickEdit) return;
    if (!quickEdit.name.trim()) {
      setQuickEditError(text('Tên địa điểm không được để trống.', 'Place name is required.'));
      return;
    }
    if (!quickEdit.geographicUnitId.trim()) {
      setQuickEditError(text('Vui lòng chọn Tỉnh/Thành (Đơn vị hành chính) trước khi xuất bản.', 'Please select a Geographic Unit (Province/City) before publishing.'));
      return;
    }
    const latNum = Number(quickEdit.latitude);
    const lonNum = Number(quickEdit.longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || Math.abs(latNum) > 90 || Math.abs(lonNum) > 180) {
      setQuickEditError(text('Tọa độ vĩ độ / kinh độ không hợp lệ.', 'Invalid latitude / longitude coordinates.'));
      return;
    }

    setQuickEditSaving(true);
    setQuickEditError('');
    try {
      const parsedServices = quickEdit.servicesText
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      await travel.mutate(
        'catalog',
        `/admin/places/${encodeURIComponent(quickEdit.placeId)}/approve`,
        {
          name: quickEdit.name.trim(),
          description: quickEdit.description.trim(),
          category: quickEdit.category.trim() || null,
          services: parsedServices,
          geographicUnitId: quickEdit.geographicUnitId,
          latitude: latNum,
          longitude: lonNum,
          retainedImageUrls: quickEdit.retainedImageUrls,
        },
        'PATCH',
        quickEdit.version,
      );
      showToast(
        text(`Đã lưu chỉnh sửa & duyệt xuất bản "${quickEdit.name.trim()}"!`, `Saved edits & published "${quickEdit.name.trim()}"!`),
        'success',
      );
      const approvedId = quickEdit.placeId;
      setQuickEdit(null);
      if (contribFilter === 'PENDING_APPROVAL') {
        setContributions(prev => prev.filter(p => String(p.place_id ?? p.id) !== approvedId));
      } else {
        await loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter);
      }
    } catch (err) {
      setQuickEditError(err instanceof Error ? err.message : text('Không thể lưu & duyệt địa điểm.', 'Could not save and approve place.'));
    } finally {
      setQuickEditSaving(false);
    }
  }

  const geoOptions = [
    { value: '', label: text('— Chọn Tỉnh/Thành / Đơn vị hành chính —', '— Select Province / Geographic Unit —') },
    ...geoUnits.map(g => ({
      value: String(g.id ?? g.geographic_unit_id ?? ''),
      label: `${String(g.name ?? '')}${g.level ? ` (${String(g.level)})` : ''}`,
    })),
  ];

  return (
    <section
      className="travel-panel admin-approval-hub"
      aria-label={text('Phê duyệt KYC Doanh nghiệp và Bài đóng góp', 'Business KYC & Place Contribution Approval')}
    >
      <div className="admin-approval-header">
        <div>
          <span className="admin-service-pill">
            <Icon name="shield" size={13} />
            {activeTab === 'contribute'
              ? text('DỊCH VỤ DANH MỤC · KIỂM DUYỆT ĐỊA ĐIỂM', 'CATALOG SERVICE · PLACE MODERATION')
              : text('DỊCH VỤ ĐỊNH DANH · XÁC MINH DOANH NGHIỆP', 'IDENTITY SERVICE · BUSINESS KYC')}
          </span>
          <h2 style={{ margin: '0 0 4px', fontSize: '1.3rem', fontWeight: 800 }}>
            {text('Trung tâm Phê duyệt Địa điểm & Pháp nhân Doanh nghiệp', 'Place & Business KYC Approval Hub')}
          </h2>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
            {text(
              'Kiểm duyệt địa điểm/cơ sở đóng góp (cá nhân & doanh nghiệp, xem giấy phép cơ sở, sửa nhanh & duyệt) và xét duyệt hồ sơ KYC.',
              'Moderate contributed places/branches (personal & business, inspect branch licenses, quick-edit & approve) and review Business KYC.',
            )}
          </p>
        </div>

        <div className="admin-approval-tabs" role="tablist" aria-label={text('Loại phê duyệt quản trị', 'Approval tabs')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'kyc'}
            className={`admin-approval-tab ${activeTab === 'kyc' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('kyc')}
          >
            <Icon name="building" size={15} />
            <span>{text('Duyệt Doanh nghiệp', 'Business KYC')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'contribute'}
            className={`admin-approval-tab ${activeTab === 'contribute' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('contribute')}
          >
            <Icon name="pin" size={15} />
            <span>{text('Duyệt Bài đóng góp', 'Contribute Places')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: 10, background: 'rgba(244,63,94,0.12)', color: 'var(--color-destructive)', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {activeTab === 'kyc' && (
        <>
          <div className="admin-approval-toolbar">
            <div className="admin-filter-group">
              <div className="admin-filter-item">
                <label htmlFor="admin-kyc-status-filter" style={{ margin: 0, fontWeight: 600 }}>
                  {text('Trạng thái KYC:', 'KYC Status:')}
                </label>
                <RoundedSelect
                  id="admin-kyc-status-filter"
                  fitContent
                  label={text('Trạng thái KYC', 'KYC Status')}
                  value={kycFilter}
                  disabled={loading}
                  onChange={setKycFilter}
                  options={[
                    { value: 'PENDING', label: text('Chờ duyệt', 'Pending') },
                    { value: 'APPROVED', label: text('Đã duyệt', 'Approved') },
                    { value: 'REJECTED', label: text('Đã từ chối', 'Rejected') },
                    { value: 'ALL', label: text('Tất cả hồ sơ', 'All profiles') },
                  ]}
                />
              </div>
            </div>
            <button
              type="button"
              className="mod-btn mod-btn-dismiss"
              disabled={loading}
              onClick={() => void loadKycQueue(kycFilter)}
            >
              <Icon name="refresh" size={14} /> {text('Làm mới danh sách', 'Refresh list')}
            </button>
          </div>

          {businesses.length === 0 && !loading ? (
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              {text(
                `Không có hồ sơ doanh nghiệp nào ở trạng thái ${kycFilter === 'ALL' ? 'tất cả' : localizeModerationStatus(kycFilter, text)}.`,
                `No business profiles match filter ${kycFilter}.`,
              )}
            </p>
          ) : (
            <div className="admin-approval-list" role="list">
              {businesses.map(biz => {
                const id = String(biz.business_profile_id ?? biz.id ?? biz.user_id);
                const status = String(biz.kyc_status ?? 'PENDING');
                const licenseUrl = String(biz.business_license_url ?? '');
                const createdRel = formatRelativeTime(biz.created_at ?? biz.updated_at, locale);
                return (
                  <article key={id} role="listitem" className="admin-approval-row">
                    {/* Left 70%: Status, Company Details, Bank & License */}
                    <div className="admin-approval-row-main">
                      <div className="moderation-row-meta">
                        <span className={`mod-status-badge ${badgeClassForStatus(status)}`}>
                          {localizeModerationStatus(status, text)}
                        </span>
                        {biz.email != null && <span>{String(biz.email)}</span>}
                        {createdRel && (
                          <>
                            <span className="moderation-meta-dot" aria-hidden="true">•</span>
                            <span>{createdRel}</span>
                          </>
                        )}
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <ShortId value={id} />
                      </div>

                      <h3 className="moderation-row-title">{String(biz.company_name)}</h3>

                      <dl className="admin-approval-dl">
                        <div className="admin-approval-dl-pair">
                          <dt>{text('Mã số thuế:', 'Tax Code:')}</dt>
                          <dd>{String(biz.tax_code ?? '—')}</dd>
                        </div>
                        <div className="admin-approval-dl-pair">
                          <dt>{text('Điện thoại:', 'Phone:')}</dt>
                          <dd>{String(biz.phone_number ?? '—')}</dd>
                        </div>
                        <div className="admin-approval-dl-pair">
                          <dt>{text('Trụ sở:', 'Address:')}</dt>
                          <dd>{String(biz.headquarters_address ?? '—')}</dd>
                        </div>
                      </dl>

                      <div className="admin-bank-box">
                        <div>
                          <strong>{text('Ngân hàng:', 'Bank:')}</strong>{' '}
                          <span>
                            {String(biz.bank_name ?? '—')} ({String(biz.bank_branch ?? '—')}) ·{' '}
                            <code>{String(biz.bank_account_number ?? '—')}</code> · {String(biz.bank_account_holder ?? '—')}
                          </span>
                        </div>
                        {licenseUrl && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="mod-btn mod-btn-dismiss"
                              style={{ height: 30, minHeight: 30, padding: '0 10px', fontSize: '0.76rem' }}
                              onClick={() => void handleOpenProtectedDocument(licenseUrl, false, 'giay-phep-dkdn')}
                            >
                              <Icon name="eye" size={13} /> {text('Xem Giấy phép ĐKDN', 'View Business License')}
                            </button>
                            <button
                              type="button"
                              className="mod-btn mod-btn-dismiss"
                              style={{ height: 30, minHeight: 30, padding: '0 10px', fontSize: '0.76rem' }}
                              onClick={() => void handleOpenProtectedDocument(licenseUrl, true, 'giay-phep-dkdn')}
                            >
                              {text('Tải xuống', 'Download')}
                            </button>
                          </div>
                        )}
                      </div>

                      {biz.rejection_reason != null && (
                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-destructive)', fontWeight: 600 }}>
                          {text('Lý do từ chối trước đó:', 'Previous rejection reason:')} {String(biz.rejection_reason)}
                        </p>
                      )}
                    </div>

                    {/* Right 30%: Reason Input & Single-Row Actions */}
                    <div className="admin-approval-side">
                      <input
                        type="text"
                        placeholder={text('Lý do từ chối (bắt buộc khi từ chối)...', 'Rejection reason (required when rejecting)...')}
                        aria-label={`${text('Lý do xét duyệt KYC cho', 'KYC review reason for')} ${String(biz.company_name)}`}
                        value={reasons[id] ?? ''}
                        onChange={e => setReasons(prev => ({ ...prev, [id]: e.target.value }))}
                      />
                      <div className="admin-approval-btn-row">
                        <button
                          type="button"
                          className="mod-btn mod-btn-resolve"
                          disabled={loading || status === 'APPROVED'}
                          onClick={() => void handleKycDecision(biz, 'APPROVED')}
                        >
                          <Icon name="check" size={14} />
                          <span>{text('Duyệt hồ sơ', 'Approve')}</span>
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-hide"
                          disabled={loading}
                          onClick={() => void handleKycDecision(biz, 'REJECTED')}
                        >
                          <Icon name="x" size={14} />
                          <span>{text('Từ chối', 'Reject')}</span>
                        </button>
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
            <div className="admin-filter-group">
              <div className="admin-filter-item">
                <label htmlFor="admin-contrib-author-filter" style={{ margin: 0, fontWeight: 600 }}>
                  {text('Loại tác giả:', 'Author Type:')}
                </label>
                <RoundedSelect
                  id="admin-contrib-author-filter"
                  fitContent
                  label={text('Loại tác giả', 'Author Type')}
                  value={authorTypeFilter}
                  disabled={loading}
                  onChange={val => {
                    const nextType = val as 'ALL' | 'USER' | 'BUSINESS';
                    setAuthorTypeFilter(nextType);
                    if (nextType === 'BUSINESS' && contribFilter === 'PENDING_APPROVAL') {
                      setContribFilter('ALL');
                    }
                  }}
                  options={[
                    { value: 'ALL', label: text('Tất cả tác giả', 'All Authors') },
                    { value: 'USER', label: text('Cá nhân', 'Personal') },
                    { value: 'BUSINESS', label: text('Doanh nghiệp', 'Business') },
                  ]}
                />
              </div>

              <div className="admin-filter-item">
                <label htmlFor="admin-contrib-status-filter" style={{ margin: 0, fontWeight: 600 }}>
                  {text('Trạng thái:', 'Status:')}
                </label>
                <RoundedSelect
                  id="admin-contrib-status-filter"
                  fitContent
                  label={text('Trạng thái bài đóng góp', 'Contribution Status')}
                  value={contribFilter}
                  disabled={loading}
                  onChange={setContribFilter}
                  options={[
                    { value: 'PENDING_APPROVAL', label: text('Chờ duyệt', 'Pending Approval') },
                    { value: 'PUBLISHED', label: text('Đã xuất bản', 'Published') },
                    { value: 'REJECTED', label: text('Đã từ chối', 'Rejected') },
                    { value: 'HIDDEN', label: text('Đang tạm ẩn', 'Hidden') },
                    { value: 'ALL', label: text('Tất cả trạng thái', 'All Statuses') },
                  ]}
                />
              </div>

              <div className="admin-filter-item">
                <label htmlFor="admin-contrib-license-filter" style={{ margin: 0, fontWeight: 600 }}>
                  {text('Giấy phép KD:', 'Business License:')}
                </label>
                <RoundedSelect
                  id="admin-contrib-license-filter"
                  fitContent
                  label={text('Bộ lọc Giấy phép kinh doanh', 'Business License Filter')}
                  value={licenseFilter}
                  disabled={loading}
                  onChange={val => setLicenseFilter(val as 'ALL' | 'WITH_LICENSE' | 'WITHOUT_LICENSE')}
                  options={[
                    { value: 'ALL', label: text('Tất cả hồ sơ giấy phép', 'All License States') },
                    { value: 'WITH_LICENSE', label: text('Có giấy phép cơ sở', 'Has Branch License') },
                    { value: 'WITHOUT_LICENSE', label: text('Chưa đính kèm giấy phép', 'No License Attached') },
                  ]}
                />
              </div>
            </div>

            <button
              type="button"
              className="mod-btn mod-btn-dismiss"
              disabled={loading}
              onClick={() => void loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter)}
            >
              <Icon name="refresh" size={14} /> {text('Làm mới danh sách', 'Refresh Places')}
            </button>
          </div>

          {contributions.length === 0 && !loading ? (
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              {text(
                'Không có bài đóng góp nào khớp bộ lọc hiện tại.',
                'No contributed places match the current filters.',
              )}
            </p>
          ) : (
            <div className="admin-approval-list" role="list">
              {contributions.map(place => {
                const id = String(place.place_id ?? place.id);
                const status = String(place.status ?? 'PENDING_APPROVAL');
                const authorType = String(place.author_type ?? 'USER');
                const imgs = Array.isArray(place.image_urls) ? (place.image_urls as string[]) : [];
                const gmaps = String(place.google_maps_url ?? '');
                const branchLicenseUrl = String(place.branch_license_url ?? '');
                const createdRel = formatRelativeTime(place.created_at ?? place.updated_at, locale);
                return (
                  <article key={id} role="listitem" className="admin-approval-row">
                    {/* Left 70%: Place Summary, Description, Thumbnails, Coordinates, License */}
                    <div className="admin-approval-row-main">
                      <div className="moderation-row-meta">
                        <span className={`mod-status-badge ${badgeClassForStatus(status)}`}>
                          {localizeModerationStatus(status, text)}
                        </span>
                        <span>
                          {text('Tác giả:', 'Author:')}{' '}
                          <strong>
                            {authorType === 'BUSINESS' ? text('Doanh nghiệp', 'Business') : text('Cá nhân', 'Personal')}
                          </strong>
                        </span>
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <span>{String(place.business_category ?? text('Địa điểm', 'Place'))}</span>
                        {createdRel && (
                          <>
                            <span className="moderation-meta-dot" aria-hidden="true">•</span>
                            <span>{createdRel}</span>
                          </>
                        )}
                        <span className="moderation-meta-dot" aria-hidden="true">•</span>
                        <ShortId value={id} />
                      </div>

                      <h3 className="moderation-row-title">{String(place.name)}</h3>

                      {place.description != null && String(place.description).trim() !== '' && (
                        <blockquote className="moderation-row-quote">
                          {String(place.description)}
                        </blockquote>
                      )}

                      {imgs.length > 0 && (
                        <div className="admin-contrib-thumbs">
                          {imgs.map((src, i) => (
                            <a key={`${id}-img-${i}`} href={src} target="_blank" rel="noopener noreferrer">
                              <ProtectedImage src={src} alt={`${String(place.name)} ${i + 1}`} />
                            </a>
                          ))}
                        </div>
                      )}

                      <dl className="admin-approval-dl">
                        <div className="admin-approval-dl-pair">
                          <dt>{text('Địa chỉ:', 'Address:')}</dt>
                          <dd>{String(place.address ?? '—')}</dd>
                        </div>
                        <div className="admin-approval-dl-pair">
                          <dt>{text('Tọa độ:', 'Coordinates:')}</dt>
                          <dd>
                            {String(place.latitude ?? '')}, {String(place.longitude ?? '')}{' '}
                            {gmaps && (
                              <a
                                href={gmaps}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ marginLeft: 6, fontWeight: 600, color: 'var(--color-primary)' }}
                              >
                                {text('Google Maps ↗', 'Google Maps ↗')}
                              </a>
                            )}
                          </dd>
                        </div>
                      </dl>

                      {branchLicenseUrl && (
                        <div className="admin-license-box">
                          <strong>{text('Giấy phép ĐKKD cơ sở / chi nhánh', 'Branch / Facility Business License')}</strong>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="mod-btn mod-btn-dismiss"
                              style={{ height: 30, minHeight: 30, padding: '0 10px', fontSize: '0.76rem' }}
                              onClick={() => void handleOpenProtectedDocument(branchLicenseUrl, false, 'giay-phep-co-so')}
                            >
                              <Icon name="eye" size={13} /> {text('Xem Giấy phép cơ sở', 'View Branch License')}
                            </button>
                            <button
                              type="button"
                              className="mod-btn mod-btn-dismiss"
                              style={{ height: 30, minHeight: 30, padding: '0 10px', fontSize: '0.76rem' }}
                              onClick={() => void handleOpenProtectedDocument(branchLicenseUrl, true, 'giay-phep-co-so')}
                            >
                              {text('Tải xuống', 'Download')}
                            </button>
                          </div>
                        </div>
                      )}

                      {place.rejection_reason != null && (
                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-destructive)', fontWeight: 600 }}>
                          {text('Lý do từ chối / ẩn:', 'Moderation reason:')} {String(place.rejection_reason)}
                        </p>
                      )}
                    </div>

                    {/* Right 30%: Reason Input & Action Buttons */}
                    <div className="admin-approval-side">
                      <input
                        type="text"
                        placeholder={text('Lý do từ chối hoặc tạm ẩn...', 'Reason for rejecting or hiding...')}
                        aria-label={`${text('Lý do xét duyệt bài đóng góp', 'Moderation reason for')} ${String(place.name)}`}
                        value={reasons[id] ?? ''}
                        onChange={e => setReasons(prev => ({ ...prev, [id]: e.target.value }))}
                      />
                      <div className="admin-approval-btn-row">
                        <button
                          type="button"
                          className="mod-btn mod-btn-resolve"
                          disabled={loading || status === 'PUBLISHED'}
                          onClick={() => void handleContributeDecision(place, 'PUBLISHED')}
                        >
                          <Icon name="check" size={14} />
                          <span>{text('Duyệt ngay', 'Approve Now')}</span>
                        </button>
                        <button
                          type="button"
                          className="mod-btn mod-btn-dismiss"
                          disabled={loading}
                          onClick={() => openQuickEditDrawer(place)}
                        >
                          <Icon name="edit" size={14} />
                          <span>{text('Sửa nhanh & Duyệt', 'Quick-Edit & Approve')}</span>
                        </button>
                        {status === 'PUBLISHED' && (
                          <button
                            type="button"
                            className="mod-btn mod-btn-dismiss"
                            disabled={loading}
                            onClick={() => void handleContributeDecision(place, 'HIDDEN')}
                          >
                            <span>{text('Tạm ẩn', 'Hide')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="mod-btn mod-btn-hide"
                          disabled={loading || status === 'REJECTED'}
                          onClick={() => void handleContributeDecision(place, 'REJECTED')}
                        >
                          <Icon name="x" size={14} />
                          <span>{text('Từ chối', 'Reject')}</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Quick-Edit & Approve Drawer / Modal */}
      {quickEdit && (
        <div
          className="quick-edit-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={text('Sửa nhanh & Duyệt địa điểm', 'Quick-Edit & Approve Place')}
          onClick={e => {
            if (e.target === e.currentTarget && !quickEditSaving) setQuickEdit(null);
          }}
        >
          <form className="quick-edit-drawer" onSubmit={e => void handleSaveQuickEditAndApprove(e)}>
            <div className="quick-edit-header">
              <div>
                <h3 style={{ margin: '0 0 4px', fontSize: '1.2rem', fontWeight: 800 }}>
                  {text('Sửa nhanh & Duyệt xuất bản', 'Quick-Edit & Approve Publication')}
                </h3>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                  {text(
                    'Chuẩn hóa tên, mô tả, tỉnh/thành, tọa độ địa lý và loại bỏ ảnh chưa đạt chuẩn trước khi xuất bản.',
                    'Refine title, description, province/city, coordinates, and remove unsuitable photos before publishing.',
                  )}
                </p>
              </div>
              <button
                type="button"
                className="mod-btn mod-btn-dismiss"
                disabled={quickEditSaving}
                onClick={() => setQuickEdit(null)}
              >
                <Icon name="x" size={14} /> {text('Đóng', 'Close')}
              </button>
            </div>

            {quickEditError && (
              <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(244,63,94,0.12)', color: 'var(--color-destructive)', fontWeight: 600 }}>
                {quickEditError}
              </div>
            )}

            <div className="quick-edit-field">
              <label htmlFor="qe-place-name">{text('Tên địa điểm / cơ sở *', 'Place / Branch Name *')}</label>
              <input
                id="qe-place-name"
                required
                value={quickEdit.name}
                onChange={e => setQuickEdit(prev => (prev ? { ...prev, name: e.target.value } : prev))}
              />
            </div>

            <div className="quick-edit-field">
              <label htmlFor="qe-place-geo">{text('Tỉnh/Thành · Đơn vị hành chính *', 'Province / Geographic Unit *')}</label>
              <RoundedSelect
                id="qe-place-geo"
                label={text('Đơn vị hành chính', 'Geographic Unit')}
                value={quickEdit.geographicUnitId}
                onChange={val => setQuickEdit(prev => (prev ? { ...prev, geographicUnitId: val } : prev))}
                options={geoOptions}
              />
            </div>

            <div className="quick-edit-grid-2">
              <div className="quick-edit-field">
                <label htmlFor="qe-place-lat">{text('Vĩ độ *', 'Latitude *')}</label>
                <input
                  id="qe-place-lat"
                  type="number"
                  step="any"
                  required
                  value={quickEdit.latitude}
                  onChange={e => setQuickEdit(prev => (prev ? { ...prev, latitude: e.target.value } : prev))}
                />
              </div>
              <div className="quick-edit-field">
                <label htmlFor="qe-place-lon">{text('Kinh độ *', 'Longitude *')}</label>
                <input
                  id="qe-place-lon"
                  type="number"
                  step="any"
                  required
                  value={quickEdit.longitude}
                  onChange={e => setQuickEdit(prev => (prev ? { ...prev, longitude: e.target.value } : prev))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.84rem' }}>
              {quickEdit.latitude && quickEdit.longitude && (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${quickEdit.latitude},${quickEdit.longitude}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontWeight: 600, color: 'var(--color-primary)' }}
                >
                  {text('Kiểm tra tọa độ trên Google Maps ↗', 'Verify coordinates on Google Maps ↗')}
                </a>
              )}
              {quickEdit.googleMapsUrl && (
                <a
                  href={quickEdit.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontWeight: 600, color: 'var(--color-text-secondary)' }}
                >
                  {text('Link Google Maps người đăng gửi ↗', 'Submitted Google Maps URL ↗')}
                </a>
              )}
            </div>

            <div className="quick-edit-grid-2">
              <div className="quick-edit-field">
                <label htmlFor="qe-place-category">{text('Loại hình', 'Category')}</label>
                <input
                  id="qe-place-category"
                  list="qe-category-suggestions"
                  value={quickEdit.category}
                  onChange={e => setQuickEdit(prev => (prev ? { ...prev, category: e.target.value } : prev))}
                />
                <datalist id="qe-category-suggestions">
                  {categories.map(c => (
                    <option key={String(c.id ?? c.category_id)} value={String(c.name ?? '')} />
                  ))}
                </datalist>
              </div>
              <div className="quick-edit-field">
                <label htmlFor="qe-place-services">{text('Dịch vụ (phân tách dấu phẩy)', 'Services (comma-separated)')}</label>
                <input
                  id="qe-place-services"
                  value={quickEdit.servicesText}
                  onChange={e => setQuickEdit(prev => (prev ? { ...prev, servicesText: e.target.value } : prev))}
                />
              </div>
            </div>

            <div className="quick-edit-field">
              <label htmlFor="qe-place-desc">{text('Mô tả chi tiết', 'Description')}</label>
              <textarea
                id="qe-place-desc"
                rows={4}
                required
                value={quickEdit.description}
                onChange={e => setQuickEdit(prev => (prev ? { ...prev, description: e.target.value } : prev))}
              />
            </div>

            <div className="quick-edit-field">
              <label>
                {text(
                  `Ảnh được giữ lại (${quickEdit.retainedImageUrls.length} ảnh — bấm Xóa để loại ảnh không đạt chuẩn)`,
                  `Retained Photos (${quickEdit.retainedImageUrls.length} — click Remove to drop unsuitable photos)`,
                )}
              </label>
              {quickEdit.retainedImageUrls.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                  {text('Không còn ảnh đính kèm nào.', 'No photos retained.')}
                </p>
              ) : (
                <div className="quick-edit-images-grid">
                  {quickEdit.retainedImageUrls.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="quick-edit-image-card">
                      <ProtectedImage src={url} alt={`Preview ${idx + 1}`} />
                      <button
                        type="button"
                        className="quick-edit-image-remove"
                        onClick={() =>
                          setQuickEdit(prev =>
                            prev
                              ? { ...prev, retainedImageUrls: prev.retainedImageUrls.filter((_, i) => i !== idx) }
                              : prev,
                          )
                        }
                      >
                        {text('Xóa ảnh', 'Remove')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 'auto', paddingTop: 14, borderTop: '1px solid var(--color-border)' }}>
              <button
                type="button"
                className="mod-btn mod-btn-dismiss"
                disabled={quickEditSaving}
                onClick={() => setQuickEdit(null)}
              >
                {text('Hủy', 'Cancel')}
              </button>
              <Button type="submit" variant="primary" loading={quickEditSaving} className="mod-btn mod-btn-resolve">
                <Icon name="check" size={15} /> {text('Lưu & Duyệt', 'Save & Approve')}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
