import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { Resource, TravelClient } from '../../shared/api';
import { ConfirmDialog, EmptyState, StatusBadge } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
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
  ShortId,
  localizeModerationStatus,
} from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';

export interface BusinessPortalProps {
  travel: TravelClient;
  busy?: boolean;
}

const resourceId = (row: Resource) => String(row.id ?? row.business_id ?? '');

export function BusinessPortal({ travel, busy = false }: BusinessPortalProps) {
  const { showToast } = useToast();
  const { text } = useAppPreferences();
  const [businesses, setBusinesses] = useState<Resource[]>([]);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [members, setMembers] = useState<Resource[]>([]);
  const [activeTab, setActiveTab] = useState<'profile' | 'members' | 'verification' | 'requests'>('profile');
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [submission, setSubmission] = useState<Resource | null>(null);

  const [requestPlaceId, setRequestPlaceId] = useState('');
  const [requestEvidence, setRequestEvidence] = useState('');
  const [kycDocs, setKycDocs] = useState('');

  const [deleteBusinessTarget, setDeleteBusinessTarget] = useState<Resource | null>(null);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<Resource | null>(null);

  async function act(action: () => Promise<void>) {
    setLoading(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không thực hiện được yêu cầu.', 'Request failed.'));
    } finally {
      setLoading(false);
    }
  }

  async function loadBusinesses() {
    setError('');
    setLoading(true);
    try {
      const data = await travel.readAll('catalog', '/businesses');
      setBusinesses(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được doanh nghiệp.', 'Could not load businesses.'));
    } finally {
      setLoading(false);
    }
  }

  async function openBusinessManagement(b: Resource) {
    setSelected(b);
    setActiveTab('profile');
    setSubmission(null);
    setMembers([]);
    setError('');
    setLoading(true);
    try {
      const bId = resourceId(b);
      setSelected(await travel.read<Resource>('catalog', `/businesses/${encodeURIComponent(bId)}`));
      const membersData = await travel.readAll('catalog', `/businesses/${encodeURIComponent(bId)}/members`);
      setMembers(membersData.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được thành viên.', 'Could not load members.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBusinesses();
  }, [travel]);

  async function handleCreateBusiness(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError('');
    setLoading(true);
    try {
      const created = await travel.mutate<Resource>('catalog', '/businesses', { name: name.trim() });
      setBusinesses(prev => [created, ...prev]);
      setName('');
      showToast(text('Đã tạo doanh nghiệp.', 'Business created.'), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tạo được doanh nghiệp.', 'Could not create business.'));
    } finally {
      setLoading(false);
    }
  }

  async function submitEvidence(e: FormEvent, isManagementRequest: boolean) {
    e.preventDefault();
    if (!selected) return;
    setError('');
    setLoading(true);
    try {
      const evidence_keys = (isManagementRequest ? requestEvidence : kycDocs)
        .split(/[,\n]/)
        .map(v => v.trim())
        .filter(Boolean);
      const result = await travel.mutate<Resource>(
        'catalog',
        `/businesses/${encodeURIComponent(resourceId(selected))}/${isManagementRequest ? 'claims' : 'verification'}`,
        isManagementRequest ? { place_id: requestPlaceId.trim(), evidence_keys } : { evidence_keys },
      );
      setSubmission(result);
      showToast(
        text(
          'Đã gửi hồ sơ; chờ quản trị viên xét duyệt.',
          'Submission received; pending administrator review.',
        ),
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không gửi được hồ sơ.', 'Could not submit request.'));
    } finally {
      setLoading(false);
    }
  }

  const memberColumns = useMemo(
    () => [
      {
        id: 'member',
        header: text('Thành viên', 'Member'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <ShortId value={row.original.user_id ?? row.original.member_id ?? row.original.id} />
        ),
      },
      {
        id: 'role',
        header: text('Vai trò', 'Role'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <div className="flex items-center gap-2">
            <Badge variant="info">{String(row.original.role ?? 'EDITOR')}</Badge>
            <Select
              value={String(row.original.role ?? 'EDITOR')}
              disabled={loading || busy || !selected}
              onValueChange={role => {
                if (!selected) return;
                void act(async () => {
                  const mid = String(row.original.member_id ?? row.original.id);
                  await travel.mutate(
                    'catalog',
                    `/businesses/${encodeURIComponent(resourceId(selected))}/members/${encodeURIComponent(mid)}`,
                    { role },
                    'PATCH',
                    Number(row.original.version),
                  );
                  await openBusinessManagement(selected);
                  setActiveTab('members');
                });
              }}
            >
              <SelectTrigger
                aria-label={`${text('Vai trò', 'Role')} ${String(row.original.user_id ?? row.original.member_id ?? row.original.id)}`}
                className="h-9 min-h-9 w-[124px] text-[13px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OWNER">OWNER</SelectItem>
                <SelectItem value="EDITOR">EDITOR</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ),
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || busy || !selected}
              onClick={() => {
                if (!selected) return;
                void act(async () => {
                  const mid = String(row.original.member_id ?? row.original.id);
                  const member = await travel.read<Resource>(
                    'catalog',
                    `/businesses/${encodeURIComponent(resourceId(selected))}/members/${encodeURIComponent(mid)}`,
                  );
                  setMembers(previous => previous.map(m => (m === row.original ? member : m)));
                });
              }}
            >
              {text('Tải lại thành viên', 'Reload member')}
            </Button>
            <Button
              type="button"
              variant="subtle"
              size="sm"
              disabled={loading || busy}
              className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
              onClick={() => setDeleteMemberTarget(row.original)}
            >
              {text('Xóa membership', 'Remove membership')}
            </Button>
          </div>
        ),
      },
    ],
    [busy, loading, selected, text, travel],
  );

  const steps = [
    { num: 1, title: text('Tạo doanh nghiệp', 'Create business'), done: businesses.length > 0 },
    { num: 2, title: text('Gửi xác minh', 'Submit verification'), done: false },
    { num: 3, title: text('Yêu cầu quyền quản lý', 'Request management access'), done: false },
    { num: 4, title: text('Đề nghị thay đổi', 'Submit change request'), done: false },
  ];

  return (
    <div className="business-portal-layout flex flex-col gap-6 text-[14px] leading-[20px]">
      {/* 4-Step Business Workflow Bar */}
      <ol
        aria-label={text('Quy trình hồ sơ doanh nghiệp', 'Business onboarding workflow')}
        className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4"
      >
        {steps.map(step => (
          <li
            key={step.num}
            className="flex items-center gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3"
          >
            <span
              className={
                step.done
                  ? 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--status-success-bg)] text-[12px] font-bold text-[var(--status-success-fg)] tabular-nums'
                  : 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--selection-bg)] text-[12px] font-bold text-[var(--selection-fg)] tabular-nums'
              }
            >
              {step.done ? <Icon name="check" size={14} /> : step.num}
            </span>
            <span className="font-semibold text-[var(--color-heading)]">{step.title}</span>
          </li>
        ))}
      </ol>

      <div
        role="note"
        className="flex items-start gap-2.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-info-bg)] px-4 py-3 text-[13px] leading-[19px] text-[var(--status-info-fg)]"
      >
        <Icon name="info" size={16} className="mt-0.5 shrink-0" />
        <span>
          {text(
            'Lưu ý (F-16): Một số API tra cứu danh sách yêu cầu quản lý và đề nghị sửa đổi chưa có endpoint riêng — bạn cần nhập mã định danh thủ công khi gửi đề nghị.',
            'Note (F-16): Dedicated listing endpoints for management requests and change requests are not yet available — please enter record IDs manually.',
          )}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 font-medium text-[var(--status-error-fg)]"
        >
          <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {submission && (
        <p
          role="status"
          className="m-0 flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3"
        >
          <span>{text('Mã hồ sơ:', 'Submission ID:')}</span>
          <ShortId value={submission.request_id ?? submission.verification_id ?? submission.claim_id ?? submission.id} />
          <span>·</span>
          <span>{text('Trạng thái:', 'Status:')}</span>
          <StatusBadge status={submission.status} />
        </p>
      )}

      {/* Create Business Card */}
      <section aria-label={text('Đăng ký tổ chức hoặc doanh nghiệp', 'Register business or organization')}>
        <Card kind="panel">
          <CardHeader>
            <CardTitle>{text('Đăng ký tổ chức / doanh nghiệp mới', 'Register new business / organization')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateBusiness} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <FormField id="biz-name" label={text('Tên doanh nghiệp', 'Business name')} className="flex-1">
                <Input
                  id="biz-name"
                  type="text"
                  required
                  placeholder={text('Công ty TNHH Du lịch...', 'Travel Co., Ltd...')}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </FormField>
              <Button type="submit" variant="primary" disabled={loading || busy} icon="building" className="shrink-0">
                {text('Tạo doanh nghiệp', 'Create business')}
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>

      {/* Selected Business Studio */}
      {selected && (
        <section aria-label={text('Quản lý chi tiết doanh nghiệp', 'Business management details')}>
          <Card kind="panel">
            <CardHeader className="flex flex-col gap-3 border-b border-[var(--color-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-[20px]">
                    {text('Doanh nghiệp:', 'Business:')} {String(selected.name)}
                  </CardTitle>
                  <StatusBadge status={selected.status ?? 'ACTIVE'} />
                </div>
                <div className="flex items-center gap-2 text-[13px] text-[var(--color-text-secondary)]">
                  <span>{text('Mã định danh:', 'Business ID:')}</span>
                  <ShortId value={resourceId(selected)} />
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setSelected(null)}>
                {text('Đóng quản lý', 'Close')}
              </Button>
            </CardHeader>

            <CardContent className="mt-4">
              <Tabs
                value={activeTab}
                onValueChange={v => setActiveTab(v as 'profile' | 'members' | 'verification' | 'requests')}
              >
                <TabsList aria-label={text('Quản lý doanh nghiệp', 'Business tabs')}>
                  <TabsTrigger value="profile">{text('Hồ sơ', 'Profile')}</TabsTrigger>
                  <TabsTrigger value="members">
                    {text(`Thành viên (${members.length})`, `Members (${members.length})`)}
                  </TabsTrigger>
                  <TabsTrigger value="verification">{text('Xác minh KYC', 'KYC Verification')}</TabsTrigger>
                  <TabsTrigger value="requests">
                    {text('Yêu cầu quyền quản lý', 'Management Requests')}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="profile">
                  <div className="flex max-w-[540px] flex-col gap-4 pt-2">
                    <h3 className="m-0 text-[16px] font-bold text-[var(--color-heading)]">
                      {text('Thông tin pháp lý', 'Legal Information')}
                    </h3>
                    <form
                      key={String(selected.version)}
                      className="flex flex-col gap-3"
                      onSubmit={e => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget);
                        void act(async () => {
                          const result = await travel.mutate<Resource>(
                            'catalog',
                            `/businesses/${encodeURIComponent(resourceId(selected))}`,
                            { name: String(data.get('name')).trim() },
                            'PATCH',
                            Number(selected.version),
                          );
                          setSelected(result);
                          await loadBusinesses();
                          showToast(text('Đã lưu tên doanh nghiệp.', 'Business name saved.'), 'success');
                        });
                      }}
                    >
                      <FormField id="biz-rename-input" label={text('Tên doanh nghiệp mới', 'New business name')}>
                        <Input
                          id="biz-rename-input"
                          name="name"
                          required
                          defaultValue={String(selected.name)}
                        />
                      </FormField>
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" variant="secondary" disabled={loading || busy}>
                          {text('Lưu tên doanh nghiệp', 'Save business name')}
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          disabled={loading || busy}
                          onClick={() => setDeleteBusinessTarget(selected)}
                        >
                          {text('Xóa doanh nghiệp', 'Delete business')}
                        </Button>
                      </div>
                    </form>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                        <span className="text-[12px] text-[var(--color-text-secondary)]">
                          {text('Tên pháp nhân', 'Legal name')}
                        </span>
                        <p className="m-0 font-semibold text-[var(--color-heading)]">{String(selected.name)}</p>
                      </div>
                      <div className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                        <span className="text-[12px] text-[var(--color-text-secondary)]">
                          {text('Trạng thái', 'Status')}
                        </span>
                        <p className="m-0 font-semibold text-[var(--status-success-fg)]">
                          {localizeModerationStatus(selected.status ?? 'ACTIVE', text)}
                        </p>
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="members">
                  <div className="flex flex-col gap-4 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="m-0 text-[16px] font-bold text-[var(--color-heading)]">
                          {text('Danh sách thành viên quản trị', 'Management members')}
                        </h3>
                        <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                          {text(
                            'Xác nhận lại quyền chủ sở hữu của tài khoản đang đăng nhập.',
                            'Confirm ownership permissions for the signed-in account.',
                          )}
                        </p>
                      </div>
                      <form
                        onSubmit={e => {
                          e.preventDefault();
                          void act(async () => {
                            await travel.mutate(
                              'catalog',
                              `/businesses/${encodeURIComponent(resourceId(selected))}/members`,
                              { role: 'OWNER' },
                            );
                            await openBusinessManagement(selected);
                            setActiveTab('members');
                          });
                        }}
                      >
                        <Button type="submit" variant="secondary" size="sm" disabled={loading || busy}>
                          {text('Xác nhận quyền chủ sở hữu', 'Confirm owner role')}
                        </Button>
                      </form>
                    </div>

                    <DataTable
                      ariaLabel={text('Danh sách thành viên doanh nghiệp', 'Business members table')}
                      data={members}
                      columns={memberColumns}
                      getRowId={(r, i) => String(r.member_id ?? r.id ?? i)}
                      loading={loading}
                      paginationMode="none"
                      emptyTitle={text('Chưa có thành viên khác', 'No other members yet')}
                      emptyDescription={text(
                        'Chưa có thành viên nào khác trong tổ chức.',
                        'No additional members have joined this organization.',
                      )}
                    />
                  </div>
                </TabsContent>

                <TabsContent value="verification">
                  <div className="flex max-w-[540px] flex-col gap-3 pt-2">
                    <h3 className="m-0 text-[16px] font-bold text-[var(--color-heading)]">
                      {text('Gửi hồ sơ xác minh KYC', 'Submit KYC verification')}
                    </h3>
                    <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                      {text(
                        'Cung cấp mã tài liệu giấy chứng nhận đăng ký kinh doanh và giấy phép lữ hành (nếu có).',
                        'Provide object keys for your business registration certificate and travel license (if any).',
                      )}
                    </p>
                    <form onSubmit={e => void submitEvidence(e, false)} className="flex flex-col gap-4">
                      <FormField
                        id="kyc-doc-url"
                        label={text(
                          'Mã tài liệu đã tải lên (phân cách bằng dấu phẩy)',
                          'Uploaded document keys (comma-separated)',
                        )}
                      >
                        <Input
                          id="kyc-doc-url"
                          type="text"
                          required
                          placeholder="private/giay-phep.pdf"
                          value={kycDocs}
                          onChange={e => setKycDocs(e.target.value)}
                        />
                      </FormField>
                      <div>
                        <Button type="submit" variant="secondary" disabled={loading || busy} icon="shield">
                          {text('Gửi xác minh KYC', 'Submit KYC verification')}
                        </Button>
                      </div>
                    </form>
                  </div>
                </TabsContent>

                <TabsContent value="requests">
                  <div className="flex max-w-[540px] flex-col gap-3 pt-2">
                    <h3 className="m-0 text-[16px] font-bold text-[var(--color-heading)]">
                      {text('Yêu cầu quyền quản lý địa điểm', 'Request place management access')}
                    </h3>
                    <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                      {text(
                        'Nếu doanh nghiệp là đơn vị chủ quản hoặc đối tác vận hành của một địa điểm trong danh mục, gửi yêu cầu quyền quản lý tại đây.',
                        'If your business owns or operates a place in the catalog, submit a management request here.',
                      )}
                    </p>
                    <form onSubmit={e => void submitEvidence(e, true)} className="flex flex-col gap-4">
                      <FormField
                        id="claim-place-id"
                        label={text('Mã địa điểm muốn quản lý', 'Target place ID')}
                      >
                        <Input
                          id="claim-place-id"
                          type="text"
                          required
                          pattern="[0-9a-fA-F-]{36}"
                          placeholder={text('UUID địa điểm', 'Place UUID')}
                          value={requestPlaceId}
                          onChange={e => setRequestPlaceId(e.target.value)}
                        />
                      </FormField>
                      <FormField
                        id="claim-evidence"
                        label={text('Minh chứng quyền sở hữu / Hợp đồng', 'Ownership proof / contract')}
                      >
                        <Input
                          id="claim-evidence"
                          type="text"
                          required
                          placeholder="private/hop-dong.pdf"
                          value={requestEvidence}
                          onChange={e => setRequestEvidence(e.target.value)}
                        />
                      </FormField>
                      <div>
                        <Button type="submit" variant="secondary" disabled={loading || busy} icon="check">
                          {text('Gửi yêu cầu quyền quản lý', 'Submit management request')}
                        </Button>
                      </div>
                    </form>
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </section>
      )}

      {/* Change Request for Managed Places */}
      <Card kind="panel">
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-[var(--color-heading)]">
            <span>
              {text(
                'Đề nghị sửa địa điểm đang quản lý',
                'Propose edits for a managed place',
              )}
            </span>
            <Icon name="chevronDown" size={18} className="shrink-0 text-[var(--color-text-secondary)] transition-transform group-open:rotate-180" />
          </summary>
          <form
            className="mt-4 grid max-w-[640px] grid-cols-1 gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2"
            onSubmit={e => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void act(async () => {
                const fields: Resource = {};
                if (String(data.get('name')).trim()) fields.name = String(data.get('name')).trim();
                if (String(data.get('price')).trim()) {
                  fields.price = Number(data.get('price'));
                  fields.currency = 'VND';
                }
                const result = await travel.mutate<Resource>(
                  'catalog',
                  `/claims/${encodeURIComponent(String(data.get('claim_id')))}/change-requests`,
                  { fields, expected_version: Number(data.get('version')) },
                );
                setSubmission(result);
                showToast(
                  text('Đã gửi đề nghị thay đổi; chờ xử lý.', 'Change request submitted; pending review.'),
                  'success',
                );
              });
            }}
          >
            <FormField id="cr-request-id" label={text('Mã yêu cầu quản lý được duyệt', 'Approved request ID')}>
              <Input id="cr-request-id" name="claim_id" required pattern="[0-9a-fA-F-]{36}" />
            </FormField>
            <FormField id="cr-place-version" label={text('Phiên bản địa điểm', 'Place version')}>
              <Input id="cr-place-version" name="version" type="number" min="1" step="1" required />
            </FormField>
            <FormField id="cr-place-name" label={text('Tên địa điểm đề nghị', 'Proposed place name')}>
              <Input id="cr-place-name" name="name" />
            </FormField>
            <FormField id="cr-place-price" label={text('Giá đề nghị (VND)', 'Proposed price (VND)')}>
              <Input id="cr-place-price" name="price" type="number" min="0" />
            </FormField>
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary" disabled={loading || busy}>
                {text('Gửi đề nghị sửa địa điểm', 'Submit change request')}
              </Button>
            </div>
          </form>
        </details>
      </Card>

      {/* Businesses Grid */}
      {businesses.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {businesses.map(b => {
            const bId = resourceId(b);
            const bName = String(b.name ?? text('Doanh nghiệp', 'Business'));
            const bStatus = String(b.status ?? 'ACTIVE');
            return (
              <article
                key={bId}
                className="business-card flex flex-col gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--selection-bg)] text-[var(--selection-fg)]"
                  >
                    <Icon name="building" size={20} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="m-0 truncate text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                      {bName}
                    </h2>
                    <div className="mt-1">
                      <StatusBadge status={bStatus} />
                    </div>
                  </div>
                </div>
                {!(selected && resourceId(selected) === resourceId(b)) && (
                  <div className="mt-auto flex justify-end border-t border-[var(--color-border)] pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      icon="edit"
                      onClick={() => void openBusinessManagement(b)}
                    >
                      {text('Quản lý doanh nghiệp', 'Manage business')}
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        !loading && !error && (
          <EmptyState
            icon="building"
            title={text('Chưa có doanh nghiệp nào', 'No businesses yet')}
            description={text(
              'Bạn chưa có doanh nghiệp nào. Hãy tạo doanh nghiệp ở biểu mẫu phía trên để bắt đầu!',
              'Create a business using the form above to get started.',
            )}
          />
        )
      )}

      {/* Delete Business ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteBusinessTarget)}
        onOpenChange={open => { if (!open) setDeleteBusinessTarget(null); }}
        title={text('Xóa doanh nghiệp?', 'Delete business?')}
        description={text(
          `Doanh nghiệp "${String(deleteBusinessTarget?.name ?? '')}" sẽ bị xóa khỏi danh sách quản lý.`,
          `Business "${String(deleteBusinessTarget?.name ?? '')}" will be deleted.`,
        )}
        confirmLabel={text('Xóa doanh nghiệp', 'Delete business')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={loading}
        onConfirm={() => {
          if (!deleteBusinessTarget) return;
          const target = deleteBusinessTarget;
          setDeleteBusinessTarget(null);
          void act(async () => {
            await travel.mutate(
              'catalog',
              `/businesses/${encodeURIComponent(resourceId(target))}`,
              undefined,
              'DELETE',
              Number(target.version),
            );
            setSelected(null);
            await loadBusinesses();
          });
        }}
      />

      {/* Delete Member ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteMemberTarget)}
        onOpenChange={open => { if (!open) setDeleteMemberTarget(null); }}
        title={text('Xóa thành viên?', 'Remove member?')}
        description={text(
          'Quyền truy cập quản lý doanh nghiệp của thành viên này sẽ bị thu hồi.',
          'This member will lose management access to the business.',
        )}
        confirmLabel={text('Xóa membership', 'Remove membership')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={loading}
        onConfirm={() => {
          if (!deleteMemberTarget || !selected) return;
          const m = deleteMemberTarget;
          setDeleteMemberTarget(null);
          void act(async () => {
            const mid = String(m.member_id ?? m.id);
            await travel.mutate(
              'catalog',
              `/businesses/${encodeURIComponent(resourceId(selected))}/members/${encodeURIComponent(mid)}`,
              undefined,
              'DELETE',
              Number(m.version),
            );
            await openBusinessManagement(selected);
            setActiveTab('members');
          });
        }}
      />
    </div>
  );
}
