import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { tokenStore } from '../../api/session';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { ApiClient, Page, Resource, TravelClient } from '../../shared/api';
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
  FormField,
  Icon,
  Input,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import { QuickEditApproveSheet, type QuickEditDraft } from './QuickEditApproveSheet';

export interface UnifiedApprovalQueueProps {
  travel: TravelClient;
  apiClient: ApiClient;
  defaultTab?: 'kyc' | 'contribute' | 'catalog-review';
}

type ApprovalTab = 'kyc' | 'contribute' | 'catalog-review';

type RejectTarget =
  | { kind: 'kyc'; item: Resource }
  | { kind: 'contribute'; item: Resource; nextStatus: 'REJECTED' | 'HIDDEN' };

export function UnifiedApprovalQueue({
  travel,
  defaultTab = 'kyc',
}: UnifiedApprovalQueueProps) {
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [kycDetail, setKycDetail] = useState<Resource | null>(null);
  const [quickEdit, setQuickEdit] = useState<QuickEditDraft | null>(null);
  const [quickEditSaving, setQuickEditSaving] = useState(false);
  const [quickEditError, setQuickEditError] = useState('');
  const [rejectTarget, setRejectTarget] = useState<RejectTarget | null>(null);

  // Catalog business verification / management request review form (manual IDs — F-16)
  const [verifyKind, setVerifyKind] = useState('business-verifications');
  const [verifyAction, setVerifyAction] = useState('APPROVE');
  const [verifyError, setVerifyError] = useState('');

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
      setError(
        err instanceof Error
          ? err.message
          : text('Không tải được danh sách hồ sơ KYC doanh nghiệp.', 'Could not load business KYC profiles.'),
      );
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
      const params = new URLSearchParams({ status, authorType, limit: '50' });
      if (hasLicense === 'WITH_LICENSE') params.set('hasBranchLicense', 'true');
      else if (hasLicense === 'WITHOUT_LICENSE') params.set('hasBranchLicense', 'false');
      const page = await travel.read<Page>('catalog', `/admin/places/contributions?${params.toString()}`);
      setContributions(page.items ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Không tải được danh sách bài đóng góp.', 'Could not load contributed places.'),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === 'kyc') {
      void loadKycQueue(kycFilter);
    } else if (activeTab === 'contribute') {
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
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `${filenamePrefix}.${blob.type.includes('pdf') ? 'pdf' : blob.type.includes('png') ? 'png' : 'jpg'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
      } else {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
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

  async function handleKycDecision(biz: Resource, decision: 'APPROVED' | 'REJECTED', reason = '') {
    const id = String(biz.business_profile_id ?? biz.id ?? biz.user_id);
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
      setKycDetail(null);
      await loadKycQueue(kycFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không thể cập nhật trạng thái KYC.', 'Could not update KYC status.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleContributeDecision(place: Resource, status: 'PUBLISHED' | 'REJECTED' | 'HIDDEN', reason = '') {
    const id = String(place.place_id ?? place.id);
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
        contribFilter === 'ALL'
          ? prev.map(p => (String(p.place_id ?? p.id) === id ? { ...p, status } : p))
          : prev.filter(p => String(p.place_id ?? p.id) !== id),
      );
      await loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Không thể cập nhật trạng thái bài đóng góp.', 'Could not update place status.'),
      );
    } finally {
      setLoading(false);
    }
  }

  function openQuickEdit(place: Resource) {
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
      setQuickEditError(
        text(
          'Vui lòng chọn Tỉnh/Thành (Đơn vị hành chính) trước khi xuất bản.',
          'Please select a Geographic Unit (Province/City) before publishing.',
        ),
      );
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
      const parsedServices = quickEdit.servicesText.split(',').map(s => s.trim()).filter(Boolean);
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
        text(
          `Đã lưu chỉnh sửa & duyệt xuất bản "${quickEdit.name.trim()}"!`,
          `Saved edits & published "${quickEdit.name.trim()}"!`,
        ),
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

  async function handleCatalogReviewSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setVerifyError('');
    setLoading(true);
    try {
      await travel.mutate(
        'catalog',
        `/admin/${encodeURIComponent(verifyKind)}/${encodeURIComponent(String(data.get('verification')))}/review`,
        { action: verifyAction, reason: data.get('reason') },
        'POST',
        Number(data.get('version')),
      );
      showToast(text('Đã lưu quyết định xét duyệt.', 'Saved verification decision.'), 'success');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : text('Không lưu được quyết định.', 'Could not save decision.'));
    } finally {
      setLoading(false);
    }
  }

  const kycColumns = useMemo(
    () => [
      {
        accessorKey: 'company_name',
        header: text('Doanh nghiệp', 'Company'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const b = row.original;
          const id = String(b.business_profile_id ?? b.id ?? b.user_id);
          return (
            <div className="flex min-w-[200px] flex-col gap-0.5">
              <span className="font-semibold text-[var(--color-heading)]">{String(b.company_name ?? '—')}</span>
              <span className="text-[12px] text-[var(--color-text-secondary)]">
                {String(b.email ?? '')}
              </span>
              <ShortId value={id} />
            </div>
          );
        },
      },
      {
        accessorKey: 'tax_code',
        header: text('Mã số thuế', 'Tax Code'),
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => String(row.original.tax_code ?? '—'),
      },
      {
        id: 'status',
        accessorKey: 'kyc_status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <StatusBadge status={String(row.original.kyc_status ?? 'PENDING')} />
        ),
      },
      {
        id: 'license',
        header: text('Giấy phép', 'License'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => {
          const url = String(row.original.business_license_url ?? '');
          if (!url) return <span className="text-[var(--color-text-secondary)]">—</span>;
          return (
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="eye"
                onClick={() => void handleOpenProtectedDocument(url, false, 'giay-phep-dkdn')}
              >
                {text('Xem Giấy phép ĐKDN', 'View License')}
              </Button>
              <Button
                type="button"
                variant="subtle"
                size="sm"
                onClick={() => void handleOpenProtectedDocument(url, true, 'giay-phep-dkdn')}
              >
                {text('Tải xuống', 'Download')}
              </Button>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const b = row.original;
          const status = String(b.kyc_status ?? 'PENDING');
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={() => setKycDetail(b)}>
                {text('Chi tiết', 'Details')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon="check"
                disabled={loading || status === 'APPROVED'}
                onClick={() => void handleKycDecision(b, 'APPROVED')}
              >
                {text('Duyệt hồ sơ', 'Approve')}
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                icon="x"
                disabled={loading}
                onClick={() => setRejectTarget({ kind: 'kyc', item: b })}
              >
                {text('Từ chối', 'Reject')}
              </Button>
            </div>
          );
        },
      },
    ],
    [loading, text],
  );

  const contribColumns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: text('Địa điểm', 'Place'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const p = row.original;
          const id = String(p.place_id ?? p.id);
          const imgs = Array.isArray(p.image_urls) ? (p.image_urls as string[]) : [];
          return (
            <div className="flex min-w-[220px] items-center gap-3">
              {imgs[0] && (
                <ProtectedImage
                  src={imgs[0]}
                  alt={String(p.name)}
                  className="h-12 w-12 shrink-0 rounded-[8px] object-cover"
                />
              )}
              <div className="min-w-0">
                <p className="m-0 font-semibold text-[var(--color-heading)]">{String(p.name ?? '—')}</p>
                <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                  {String(p.business_category ?? text('Địa điểm', 'Place'))} · <ShortId value={id} />
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: 'author',
        accessorKey: 'author_type',
        header: text('Tác giả', 'Author'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const authorType = String(row.original.author_type ?? 'USER');
          const rel = formatRelativeTime(row.original.created_at ?? row.original.updated_at, locale);
          return (
            <div className="flex flex-col gap-0.5">
              <Badge variant="neutral">
                {authorType === 'BUSINESS' ? text('Doanh nghiệp', 'Business') : text('Cá nhân', 'Personal')}
              </Badge>
              {rel && <span className="text-[12px] text-[var(--color-text-secondary)]">{rel}</span>}
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <StatusBadge status={String(row.original.status ?? 'PENDING_APPROVAL')} />
        ),
      },
      {
        id: 'license',
        header: text('Giấy phép CS', 'Branch License'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => {
          const url = String(row.original.branch_license_url ?? '');
          if (!url) return <span className="text-[var(--color-text-secondary)]">—</span>;
          return (
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon="eye"
              onClick={() => void handleOpenProtectedDocument(url, false, 'giay-phep-co-so')}
            >
              {text('Xem Giấy phép cơ sở', 'View License')}
            </Button>
          );
        },
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const p = row.original;
          const status = String(p.status ?? 'PENDING_APPROVAL');
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon="check"
                disabled={loading || status === 'PUBLISHED'}
                onClick={() => void handleContributeDecision(p, 'PUBLISHED')}
              >
                {text('Duyệt ngay', 'Approve')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="edit"
                disabled={loading}
                onClick={() => openQuickEdit(p)}
              >
                {text('Sửa nhanh & Duyệt', 'Quick-Edit & Approve')}
              </Button>
              {status === 'PUBLISHED' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => setRejectTarget({ kind: 'contribute', item: p, nextStatus: 'HIDDEN' })}
                >
                  {text('Tạm ẩn', 'Hide')}
                </Button>
              )}
              <Button
                type="button"
                variant="danger"
                size="sm"
                icon="x"
                disabled={loading || status === 'REJECTED'}
                onClick={() => setRejectTarget({ kind: 'contribute', item: p, nextStatus: 'REJECTED' })}
              >
                {text('Từ chối', 'Reject')}
              </Button>
            </div>
          );
        },
      },
    ],
    [loading, locale, text],
  );

  return (
    <section
      className="admin-approval-hub flex flex-col gap-4"
      aria-label={text('Phê duyệt KYC Doanh nghiệp và Bài đóng góp', 'Business KYC & Place Contribution Approval')}
    >
      <Card kind="panel">
        <CardHeader>
          <CardTitle>{text('Hàng đợi phê duyệt thống nhất', 'Unified Approval Queue')}</CardTitle>
          <p className="m-0 text-[13px] leading-[19px] text-[var(--color-text-secondary)]">
            {text(
              'Hợp nhất xét duyệt KYC tài khoản doanh nghiệp, bài đóng góp địa điểm và hồ sơ xác minh / yêu cầu quyền quản lý trong Catalog.',
              'Unified queue for Business Account KYC, place contributions, and Catalog verifications / management requests.',
            )}
          </p>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 font-medium text-[var(--status-error-fg)]"
            >
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={v => setActiveTab(v as ApprovalTab)}>
            <TabsList aria-label={text('Loại phê duyệt quản trị', 'Approval queue filter')}>
              <TabsTrigger value="kyc">
                <Icon name="building" size={15} />
                <span>{text('KYC tài khoản DN', 'Business Account KYC')}</span>
              </TabsTrigger>
              <TabsTrigger value="contribute">
                <Icon name="pin" size={15} />
                <span>{text('Đóng góp địa điểm', 'Place Contributions')}</span>
              </TabsTrigger>
              <TabsTrigger value="catalog-review">
                <Icon name="shield" size={15} />
                <span>{text('Xác minh & Yêu cầu quản lý', 'Verifications & Requests')}</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="kyc">
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--color-text-secondary)]">
                      {text('Trạng thái KYC:', 'KYC Status:')}
                    </span>
                    <Select value={kycFilter} onValueChange={setKycFilter} disabled={loading}>
                      <SelectTrigger
                        id="admin-kyc-status-filter"
                        aria-label={text('Trạng thái KYC', 'KYC Status')}
                        className="h-10 min-h-10 w-[180px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PENDING">{text('Chờ duyệt', 'Pending')}</SelectItem>
                        <SelectItem value="APPROVED">{text('Đã duyệt', 'Approved')}</SelectItem>
                        <SelectItem value="REJECTED">{text('Đã từ chối', 'Rejected')}</SelectItem>
                        <SelectItem value="ALL">{text('Tất cả hồ sơ', 'All profiles')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon="refresh"
                    disabled={loading}
                    onClick={() => void loadKycQueue(kycFilter)}
                  >
                    {text('Làm mới danh sách', 'Refresh list')}
                  </Button>
                </div>

                <DataTable
                  ariaLabel={text('Danh sách hồ sơ KYC doanh nghiệp', 'Business KYC table')}
                  data={businesses}
                  columns={kycColumns}
                  getRowId={r => String(r.business_profile_id ?? r.id ?? r.user_id)}
                  comfortable
                  loading={loading}
                  enableRowSelection
                  selectionResetKey={`kyc-${kycFilter}`}
                  bulkActions={(rows, clear) => (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={loading}
                      onClick={() => {
                        void (async () => {
                          for (const b of rows) {
                            if (String(b.kyc_status) !== 'APPROVED') {
                              await handleKycDecision(b, 'APPROVED');
                            }
                          }
                          clear();
                        })();
                      }}
                    >
                      {text(`Duyệt (${rows.length})`, `Approve (${rows.length})`)}
                    </Button>
                  )}
                  emptyTitle={text('Chưa có hồ sơ KYC phù hợp', 'No matching KYC profiles')}
                />
              </div>
            </TabsContent>

            <TabsContent value="contribute">
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Select
                      value={authorTypeFilter}
                      disabled={loading}
                      onValueChange={val => {
                        const nextType = val as 'ALL' | 'USER' | 'BUSINESS';
                        setAuthorTypeFilter(nextType);
                        if (nextType === 'BUSINESS' && contribFilter === 'PENDING_APPROVAL') {
                          setContribFilter('ALL');
                        }
                      }}
                    >
                      <SelectTrigger
                        id="admin-contrib-author-filter"
                        aria-label={text('Loại tác giả', 'Author Type')}
                        className="h-10 min-h-10 w-[160px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">{text('Tất cả tác giả', 'All Authors')}</SelectItem>
                        <SelectItem value="USER">{text('Cá nhân', 'Personal')}</SelectItem>
                        <SelectItem value="BUSINESS">{text('Doanh nghiệp', 'Business')}</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={contribFilter} disabled={loading} onValueChange={setContribFilter}>
                      <SelectTrigger
                        id="admin-contrib-status-filter"
                        aria-label={text('Trạng thái bài đóng góp', 'Contribution Status')}
                        className="h-10 min-h-10 w-[170px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PENDING_APPROVAL">{text('Chờ duyệt', 'Pending Approval')}</SelectItem>
                        <SelectItem value="PUBLISHED">{text('Đã xuất bản', 'Published')}</SelectItem>
                        <SelectItem value="REJECTED">{text('Đã từ chối', 'Rejected')}</SelectItem>
                        <SelectItem value="HIDDEN">{text('Đang tạm ẩn', 'Hidden')}</SelectItem>
                        <SelectItem value="ALL">{text('Tất cả trạng thái', 'All Statuses')}</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select
                      value={licenseFilter}
                      disabled={loading}
                      onValueChange={val => setLicenseFilter(val as 'ALL' | 'WITH_LICENSE' | 'WITHOUT_LICENSE')}
                    >
                      <SelectTrigger
                        id="admin-contrib-license-filter"
                        aria-label={text('Bộ lọc Giấy phép kinh doanh', 'Business License Filter')}
                        className="h-10 min-h-10 w-[190px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">{text('Tất cả hồ sơ giấy phép', 'All License States')}</SelectItem>
                        <SelectItem value="WITH_LICENSE">{text('Có giấy phép cơ sở', 'Has Branch License')}</SelectItem>
                        <SelectItem value="WITHOUT_LICENSE">{text('Chưa đính kèm giấy phép', 'No License Attached')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon="refresh"
                    disabled={loading}
                    onClick={() => void loadContributeQueue(contribFilter, authorTypeFilter, licenseFilter)}
                  >
                    {text('Làm mới danh sách', 'Refresh Places')}
                  </Button>
                </div>

                <DataTable
                  ariaLabel={text('Danh sách bài đóng góp địa điểm', 'Place contributions table')}
                  data={contributions}
                  columns={contribColumns}
                  getRowId={r => String(r.place_id ?? r.id)}
                  comfortable
                  loading={loading}
                  selectionResetKey={`contrib-${contribFilter}-${authorTypeFilter}-${licenseFilter}`}
                  emptyTitle={text('Chưa có bài đóng góp phù hợp', 'No matching contributions')}
                />
              </div>
            </TabsContent>

            <TabsContent value="catalog-review">
              <div className="flex max-w-[540px] flex-col gap-4 pt-2">
                <p className="m-0 text-[13px] leading-[19px] text-[var(--color-text-secondary)]">
                  {text(
                    'Dành riêng cho hồ sơ pháp nhân trong Catalog, yêu cầu quyền quản lý địa điểm và đề nghị sửa đổi (F-16: nhập mã hồ sơ thủ công cho đến khi API danh sách sẵn sàng).',
                    'For Catalog business verifications, place management requests, and edit proposals (F-16: enter record IDs manually until listing endpoints are available).',
                  )}
                </p>

                {verifyError && (
                  <p role="alert" className="m-0 text-[14px] font-medium text-[var(--status-error-fg)]">
                    {verifyError}
                  </p>
                )}

                <form onSubmit={e => void handleCatalogReviewSubmit(e)} className="flex flex-col gap-4">
                  <FormField id="verify-id" label={text('Mã hồ sơ xác minh', 'Verification ID')}>
                    <Input id="verify-id" name="verification" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
                  </FormField>

                  <FormField id="verify-kind" label={text('Loại hồ sơ', 'Record Type')}>
                    <Select value={verifyKind} onValueChange={setVerifyKind}>
                      <SelectTrigger id="verify-kind" aria-label={text('Loại hồ sơ', 'Record Type')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="business-verifications">
                          {text('Xác minh doanh nghiệp', 'Business Verification')}
                        </SelectItem>
                        <SelectItem value="claims">
                          {text('Yêu cầu quyền quản lý địa điểm', 'Place Management Request')}
                        </SelectItem>
                        <SelectItem value="change-requests">
                          {text('Yêu cầu sửa địa điểm', 'Place Change Request')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField id="verify-version" label={text('Phiên bản hồ sơ', 'Record Version')}>
                    <Input id="verify-version" name="version" type="number" min="1" step="1" required />
                  </FormField>

                  <FormField id="verify-action" label={text('Quyết định', 'Decision')}>
                    <Select value={verifyAction} onValueChange={setVerifyAction}>
                      <SelectTrigger id="verify-action" aria-label={text('Quyết định', 'Decision')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="APPROVE">{text('Chấp thuận hồ sơ', 'Approve')}</SelectItem>
                        <SelectItem value="REJECT">{text('Từ chối hồ sơ', 'Reject')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField id="verify-reason" label={text('Lý do nhận xét', 'Review Reason')}>
                    <Input
                      id="verify-reason"
                      name="reason"
                      required
                      placeholder={text('Giấy tờ hợp lệ, đúng thông tin đăng ký...', 'Valid documentation...')}
                    />
                  </FormField>

                  <div>
                    <Button type="submit" variant="primary" disabled={loading} icon="check">
                      {text('Lưu quyết định xác minh', 'Save Verification Decision')}
                    </Button>
                  </div>
                </form>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* KYC Detail Sheet */}
      <Sheet open={Boolean(kycDetail)} onOpenChange={open => { if (!open) setKycDetail(null); }}>
        <SheetContent side="right" closeLabel={text('Đóng chi tiết KYC', 'Close KYC details')} className="w-full max-w-[480px] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{String(kycDetail?.company_name ?? text('Chi tiết KYC', 'KYC Details'))}</SheetTitle>
            <SheetDescription>
              {text('Kiểm tra thông tin pháp nhân, ngân hàng và giấy phép ĐKDN.', 'Inspect company profile, bank details, and license.')}
            </SheetDescription>
          </SheetHeader>
          {kycDetail && (
            <div className="mt-5 flex flex-col gap-4 text-[14px]">
              <StatusBadge status={String(kycDetail.kyc_status ?? 'PENDING')} />
              <dl className="m-0 grid grid-cols-1 gap-3">
                <div>
                  <dt className="text-[12px] text-[var(--color-text-secondary)]">{text('Email', 'Email')}</dt>
                  <dd className="m-0 font-medium">{String(kycDetail.email ?? '—')}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--color-text-secondary)]">{text('Mã số thuế', 'Tax Code')}</dt>
                  <dd className="m-0 font-semibold tabular-nums">{String(kycDetail.tax_code ?? '—')}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--color-text-secondary)]">{text('Điện thoại', 'Phone')}</dt>
                  <dd className="m-0">{String(kycDetail.phone_number ?? '—')}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--color-text-secondary)]">{text('Trụ sở', 'Address')}</dt>
                  <dd className="m-0">{String(kycDetail.headquarters_address ?? '—')}</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--color-text-secondary)]">{text('Ngân hàng', 'Bank')}</dt>
                  <dd className="m-0">
                    {String(kycDetail.bank_name ?? '—')} ({String(kycDetail.bank_branch ?? '—')}) ·{' '}
                    <code className="tabular-nums">{String(kycDetail.bank_account_number ?? '—')}</code> ·{' '}
                    {String(kycDetail.bank_account_holder ?? '—')}
                  </dd>
                </div>
                {kycDetail.rejection_reason != null && (
                  <div>
                    <dt className="text-[12px] text-[var(--status-error-fg)]">{text('Lý do từ chối trước đó', 'Previous rejection reason')}</dt>
                    <dd className="m-0 font-medium text-[var(--status-error-fg)]">{String(kycDetail.rejection_reason)}</dd>
                  </div>
                )}
              </dl>
              <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loading || String(kycDetail.kyc_status) === 'APPROVED'}
                  icon="check"
                  onClick={() => void handleKycDecision(kycDetail, 'APPROVED')}
                >
                  {text('Duyệt hồ sơ', 'Approve')}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={loading}
                  icon="x"
                  onClick={() => setRejectTarget({ kind: 'kyc', item: kycDetail })}
                >
                  {text('Từ chối', 'Reject')}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <QuickEditApproveSheet
        draft={quickEdit}
        saving={quickEditSaving}
        error={quickEditError}
        geoUnits={geoUnits}
        categories={categories}
        onChange={setQuickEdit}
        onSubmit={e => void handleSaveQuickEditAndApprove(e)}
      />

      <ReasonRejectDialog
        open={Boolean(rejectTarget)}
        onOpenChange={open => { if (!open) setRejectTarget(null); }}
        title={
          rejectTarget?.kind === 'kyc'
            ? text('Từ chối hồ sơ KYC', 'Reject KYC Profile')
            : rejectTarget?.nextStatus === 'HIDDEN'
              ? text('Tạm ẩn địa điểm', 'Hide Place')
              : text('Từ chối bài đóng góp', 'Reject Contribution')
        }
        description={text('Lý do sẽ được lưu và gửi thông báo tới người đăng.', 'This reason will be stored and sent to the submitter.')}
        confirmLabel={
          rejectTarget?.kind === 'contribute' && rejectTarget.nextStatus === 'HIDDEN'
            ? text('Xác nhận tạm ẩn', 'Confirm hide')
            : text('Xác nhận từ chối', 'Confirm rejection')
        }
        loading={loading}
        onConfirm={async reason => {
          if (!rejectTarget) return;
          const target = rejectTarget;
          setRejectTarget(null);
          if (target.kind === 'kyc') {
            await handleKycDecision(target.item, 'REJECTED', reason);
          } else {
            await handleContributeDecision(target.item, target.nextStatus, reason);
          }
        }}
      />
    </section>
  );
}
