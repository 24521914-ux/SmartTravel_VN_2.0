import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { Resource, TravelClient } from '../../shared/api';
import { ConfirmDialog, StatusBadge } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  ShortId,
} from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';

export interface AdminIngestionConsoleProps {
  travel: TravelClient;
  busy?: boolean;
}

const resourceId = (row: Resource) => String(row.id ?? row.source_id ?? '');

export function AdminIngestionConsole({ travel, busy = false }: AdminIngestionConsoleProps) {
  const { showToast } = useToast();
  const { text } = useAppPreferences();
  const [sources, setSources] = useState<Resource[]>([]);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [allowStorage, setAllowStorage] = useState(false);
  const [allowTraining, setAllowTraining] = useState(false);
  const [deleteSourceTarget, setDeleteSourceTarget] = useState<Resource | null>(null);

  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState('INCREMENTAL');
  const [error, setError] = useState('');
  const [job, setJob] = useState<Resource | null>(null);
  const [jobRows, setJobRows] = useState<Resource[]>([]);
  const [jobView, setJobView] = useState('items');
  const [decisionAction, setDecisionAction] = useState('MATCH');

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

  function openSourceDialog(source: Resource | null) {
    setSelected(source);
    setAllowStorage(Boolean(source?.allow_storage));
    setAllowTraining(Boolean(source?.allow_training));
    setSourceDialogOpen(true);
  }

  async function sourceSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body = {
      name: String(data.get('name')),
      uri: String(data.get('uri')),
      secret_reference: String(data.get('secret_reference')),
      license_version: String(data.get('license_version')),
      allow_storage: allowStorage,
      allow_training: allowTraining,
    };
    await act(async () => {
      const result = await travel.mutate<Resource>(
        'ingestion',
        `/admin/data-sources${selected ? `/${encodeURIComponent(resourceId(selected))}` : ''}`,
        body,
        selected ? 'PATCH' : 'POST',
        selected ? Number(selected.version) : undefined,
      );
      setSelected(result);
      setSourceDialogOpen(false);
      await loadDataSources();
      showToast(text('Đã lưu nguồn dữ liệu.', 'Data source saved.'), 'success');
    });
  }

  async function loadDataSources() {
    setError('');
    setLoading(true);
    try {
      const data = await travel.readAll('ingestion', '/admin/data-sources');
      setSources(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được nguồn dữ liệu.', 'Could not load data sources.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDataSources();
  }, [travel]);

  async function handleStartImport(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError('');
    setLoading(true);
    const sourceId = resourceId(selected);
    try {
      const newJob = await travel.mutate<Resource>(
        'ingestion',
        `/admin/data-sources/${encodeURIComponent(sourceId)}/import-jobs`,
        { mode },
      );
      setJob(newJob);
      showToast(
        text('Đã tiếp nhận job; chờ xử lý và xác nhận từ Catalog.', 'Import job queued; waiting for Catalog confirmation.'),
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tạo được job nhập liệu.', 'Could not create import job.'));
    } finally {
      setLoading(false);
    }
  }

  async function refreshJob() {
    if (!job) return;
    setLoading(true);
    setError('');
    try {
      setJob(await travel.read<Resource>('ingestion', `/admin/import-jobs/${encodeURIComponent(String(job.job_id ?? job.id))}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không tải được trạng thái job.', 'Could not refresh job status.'));
    } finally {
      setLoading(false);
    }
  }

  const sourceColumns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: text('Nguồn dữ liệu', 'Source'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--selection-bg)] text-[var(--selection-fg)]">
              <Icon name="database" size={16} />
            </span>
            <div className="min-w-0">
              <p className="m-0 font-semibold text-[var(--color-heading)]">{String(row.original.name ?? '—')}</p>
              <p className="m-0 truncate text-[12px] text-[var(--color-text-secondary)]">{String(row.original.uri ?? '')}</p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <StatusBadge status={String(row.original.status ?? 'ACTIVE')} />
        ),
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const s = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelected(s);
                  setJob(null);
                  setJobRows([]);
                }}
              >
                {text('Xem chi tiết', 'Details')}
              </Button>
              <Button type="button" variant="subtle" size="sm" onClick={() => openSourceDialog(s)}>
                {text('Sửa', 'Edit')}
              </Button>
            </div>
          );
        },
      },
    ],
    [text],
  );

  const jobRowColumns = useMemo(
    () => [
      {
        id: 'id',
        header: text('Mã bản ghi', 'Item ID'),
        cell: ({ row }: { row: { original: Resource } }) => <ShortId value={row.original.item_id ?? row.original.id} />,
      },
      {
        id: 'summary',
        header: text('Thông tin', 'Summary'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <span className="break-words text-[13px]">
            {Object.entries(row.original)
              .filter(([key]) => !['payload', 'raw_payload'].includes(key))
              .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
              .join(' · ')}
          </span>
        ),
      },
    ],
    [text],
  );

  return (
    <div className="admin-ingestion-console flex flex-col gap-6">
      {error && (
        <p role="alert" className="m-0 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 font-medium text-[var(--status-error-fg)]">
          {error}
        </p>
      )}

      <Card kind="panel">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{text('Nguồn nhập dữ liệu du lịch', 'Tourism Data Ingestion Sources')}</CardTitle>
            <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
              {text(
                'Quản lý các nguồn dữ liệu mở, đối tác địa phương và kích hoạt tiến trình ingestion.',
                'Manage open data sources, local partner feeds, and trigger ingestion jobs.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" size="sm" icon="plus" onClick={() => openSourceDialog(null)}>
              {text('Tạo nguồn dữ liệu', 'Create source')}
            </Button>
            <Button type="button" variant="outline" size="sm" icon="refresh" disabled={loading || busy} onClick={() => void loadDataSources()}>
              {text('Làm mới nguồn dữ liệu', 'Refresh data sources')}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <DataTable
            ariaLabel={text('Bảng nguồn dữ liệu nhập liệu', 'Data sources table')}
            data={sources}
            columns={sourceColumns}
            getRowId={resourceId}
            loading={loading}
            paginationMode="none"
            emptyTitle={text('Chưa có nguồn dữ liệu', 'No data sources yet')}
          />

          {selected && (
            <form
              onSubmit={handleStartImport}
              className="flex flex-col gap-4 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[17px] font-bold text-[var(--color-heading)]">
                  {text('Kích hoạt nhập dữ liệu:', 'Trigger ingestion:')}{' '}
                  {String(selected.name ?? text('Nguồn dữ liệu địa điểm', 'Data source'))}
                </h3>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() =>
                      void act(async () => {
                        await travel.mutate(
                          'ingestion',
                          `/admin/data-sources/${encodeURIComponent(resourceId(selected))}/policy`,
                          { status: selected.status === 'REVOKED' ? 'PERMITTED' : 'REVOKED' },
                          'PATCH',
                          Number(selected.version),
                        );
                        setSelected(await travel.read('ingestion', `/admin/data-sources/${encodeURIComponent(resourceId(selected))}`));
                        await loadDataSources();
                      })
                    }
                  >
                    {selected.status === 'REVOKED'
                      ? text('Cho phép sử dụng nguồn', 'Permit source')
                      : text('Thu hồi quyền sử dụng nguồn', 'Revoke source')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={loading || busy}
                    onClick={() => setDeleteSourceTarget(selected)}
                  >
                    {text('Xóa nguồn dữ liệu', 'Delete source')}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <FormField id="import-mode" label={text('Chế độ nhập dữ liệu', 'Import mode')} className="w-[220px]">
                  <Select value={mode} onValueChange={setMode}>
                    <SelectTrigger id="import-mode" aria-label={text('Chế độ nhập dữ liệu', 'Import mode')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="INCREMENTAL">INCREMENTAL</SelectItem>
                      <SelectItem value="FULL">FULL</SelectItem>
                      <SelectItem value="REPLAY">REPLAY</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <Button type="submit" variant="primary" disabled={loading || busy} icon="refresh">
                  {text('Bắt đầu nhập dữ liệu', 'Start import')}
                </Button>
                <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                  {text('Hủy', 'Cancel')}
                </Button>
              </div>

              {job && (
                <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{text('Mã tiến trình:', 'Job ID:')}</span>
                    <ShortId value={job.job_id ?? job.id} />
                    <span>·</span>
                    <span>{text('Trạng thái:', 'Status:')}</span>
                    <StatusBadge status={String(job.status)} />
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void refreshJob()}>
                      {text('Cập nhật trạng thái job', 'Refresh job status')}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={loading || busy}
                      onClick={() =>
                        void act(async () => {
                          setJob(
                            await travel.mutate(
                              'ingestion',
                              `/admin/import-jobs/${encodeURIComponent(String(job.job_id ?? job.id))}/retry`,
                              undefined,
                              'POST',
                              Number(job.version),
                            ),
                          );
                        })
                      }
                    >
                      {text('Thử lại job lỗi', 'Retry failed job')}
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={loading || busy}
                      onClick={() =>
                        void act(async () => {
                          setJob(
                            await travel.mutate(
                              'ingestion',
                              `/admin/import-jobs/${encodeURIComponent(String(job.job_id ?? job.id))}/cancel`,
                              undefined,
                              'POST',
                              Number(job.version),
                            ),
                          );
                        })
                      }
                    >
                      {text('Hủy job', 'Cancel job')}
                    </Button>
                    <Select value={jobView} onValueChange={setJobView}>
                      <SelectTrigger
                        id="ingestion-job-view"
                        aria-label={text('Chi tiết job', 'Job detail')}
                        className="h-9 min-h-9 w-[160px]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="items">{text('Bản ghi', 'Items')}</SelectItem>
                        <SelectItem value="errors">{text('Lỗi xử lý', 'Errors')}</SelectItem>
                        <SelectItem value="candidates">{text('Ứng viên ghép', 'Candidates')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={loading || busy}
                      onClick={() =>
                        void act(async () => {
                          const result = await travel.readAll(
                            'ingestion',
                            `/admin/import-jobs/${encodeURIComponent(String(job.job_id ?? job.id))}/${jobView}`,
                          );
                          setJobRows(result.items);
                        })
                      }
                    >
                      {text('Tải chi tiết job', 'Load job detail')}
                    </Button>
                  </div>

                  {jobRows.length > 0 && (
                    <DataTable
                      ariaLabel={text('Chi tiết bản ghi job nhập liệu', 'Import job detail rows')}
                      data={jobRows}
                      columns={jobRowColumns}
                      getRowId={(r, i) => String(r.item_id ?? r.id ?? i)}
                      paginationMode="client"
                      initialPageSize={10}
                    />
                  )}
                </div>
              )}
            </form>
          )}
        </CardContent>
      </Card>

      {/* Match decision */}
      <Card kind="panel">
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-[var(--color-heading)]">
            <span>{text('Quyết định ghép bản ghi nhập liệu', 'Import item match decision')}</span>
            <Icon name="chevronDown" size={18} className="shrink-0 text-[var(--color-text-secondary)] transition-transform group-open:rotate-180" />
          </summary>
          <form
            className="mt-4 grid max-w-[640px] grid-cols-1 gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2"
            onSubmit={e => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void act(async () => {
                await travel.mutate(
                  'ingestion',
                  `/admin/import-items/${encodeURIComponent(String(data.get('item_id')))}/decision`,
                  {
                    action: decisionAction,
                    place_id: String(data.get('place_id')).trim() || null,
                    reason: data.get('reason'),
                  },
                  'POST',
                  Number(data.get('version')),
                );
                showToast(text('Đã lưu quyết định xử lý bản ghi.', 'Item decision saved.'), 'success');
              });
            }}
          >
            <FormField id="ing-item-id" label={text('Mã bản ghi', 'Item ID')}>
              <Input id="ing-item-id" name="item_id" required pattern="[0-9a-fA-F-]{36}" />
            </FormField>
            <FormField id="ing-item-version" label={text('Phiên bản bản ghi', 'Item version')}>
              <Input id="ing-item-version" name="version" type="number" required min="1" step="1" />
            </FormField>
            <FormField id="ingestion-decision-action" label={text('Quyết định', 'Decision')}>
              <Select value={decisionAction} onValueChange={setDecisionAction}>
                <SelectTrigger id="ingestion-decision-action" aria-label={text('Quyết định', 'Decision')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MATCH">{text('Ghép địa điểm hiện có', 'Match existing place')}</SelectItem>
                  <SelectItem value="CREATE">{text('Tạo địa điểm mới', 'Create new place')}</SelectItem>
                  <SelectItem value="REJECT">{text('Từ chối bản ghi', 'Reject item')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="ing-place-id" label={text('Mã địa điểm khi ghép', 'Place ID (for match)')}>
              <Input id="ing-place-id" name="place_id" pattern="[0-9a-fA-F-]{36}" />
            </FormField>
            <FormField id="ing-reason" label={text('Lý do', 'Reason')} className="sm:col-span-2">
              <Input id="ing-reason" name="reason" required />
            </FormField>
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary" disabled={loading || busy}>
                {text('Lưu quyết định ghép', 'Save decision')}
              </Button>
            </div>
          </form>
        </details>
      </Card>

      {/* Create / Edit Source Dialog */}
      <Dialog open={sourceDialogOpen} onOpenChange={open => { if (!open && !loading) setSourceDialogOpen(false); }}>
        <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')}>
          <DialogHeader>
            <DialogTitle>
              {selected ? text('Chỉnh sửa nguồn dữ liệu', 'Edit data source') : text('Tạo nguồn dữ liệu', 'Create data source')}
            </DialogTitle>
            <DialogDescription>
              {text('Chỉ nhập tên tham chiếu secret đã cấu hình, không nhập token hoặc mật khẩu.', 'Enter configured secret reference names only, never raw tokens or passwords.')}
            </DialogDescription>
          </DialogHeader>
          <form
            key={String(selected?.source_id ?? selected?.id ?? 'new')}
            onSubmit={e => void sourceSubmit(e)}
            className="mt-4 flex flex-col gap-4"
          >
            <FormField id="src-name" label={text('Tên nguồn', 'Source name')}>
              <Input id="src-name" name="name" required defaultValue={String(selected?.name ?? '')} />
            </FormField>
            <FormField id="src-uri" label={text('Địa chỉ nguồn', 'Source URI')}>
              <Input id="src-uri" name="uri" type="url" required defaultValue={String(selected?.uri ?? '')} />
            </FormField>
            <FormField
              id="src-secret-ref"
              label={text('Tham chiếu bí mật', 'Secret reference')}
              helperText={text('Chỉ nhập tên tham chiếu đã cấu hình, không nhập token hoặc mật khẩu.', 'Reference name only, never secrets.')}
            >
              <Input id="src-secret-ref" name="secret_reference" required defaultValue={String(selected?.secret_reference ?? '')} />
            </FormField>
            <FormField id="src-license" label={text('Phiên bản giấy phép', 'License version')}>
              <Input id="src-license" name="license_version" required defaultValue={String(selected?.license_version ?? '')} />
            </FormField>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[14px]">
              <Checkbox checked={allowStorage} onCheckedChange={v => setAllowStorage(v === true)} />
              <span>{text('Cho phép lưu trữ', 'Allow storage')}</span>
            </label>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[14px]">
              <Checkbox checked={allowTraining} onCheckedChange={v => setAllowTraining(v === true)} />
              <span>{text('Giấy phép cho phép huấn luyện', 'Allow training')}</span>
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSourceDialogOpen(false)}>
                {text('Hủy', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={loading}>
                {text('Lưu nguồn dữ liệu', 'Save source')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteSourceTarget)}
        onOpenChange={open => { if (!open) setDeleteSourceTarget(null); }}
        title={text('Xóa nguồn dữ liệu?', 'Delete data source?')}
        description={text(
          `Nguồn "${String(deleteSourceTarget?.name ?? '')}" sẽ bị xóa.`,
          `Data source "${String(deleteSourceTarget?.name ?? '')}" will be deleted.`,
        )}
        confirmLabel={text('Xóa nguồn dữ liệu', 'Delete source')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={loading}
        onConfirm={() => {
          if (!deleteSourceTarget) return;
          const target = deleteSourceTarget;
          setDeleteSourceTarget(null);
          void act(async () => {
            await travel.mutate('ingestion', `/admin/data-sources/${encodeURIComponent(resourceId(target))}`, undefined, 'DELETE', Number(target.version));
            setSelected(null);
            await loadDataSources();
          });
        }}
      />
    </div>
  );
}
