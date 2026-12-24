import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { ConfirmDialog, StatusBadge } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  ShortId,
  localizeModerationStatus,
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

export function AdminUsersPanel({ travel }: { travel: TravelClient }) {
  const { text } = useAppPreferences();
  const [users, setUsers] = useState<Resource[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [roleTarget, setRoleTarget] = useState<Resource | null>(null);
  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [statusTarget, setStatusTarget] = useState<Resource | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : text('Không cập nhật được người dùng.', 'Could not update user.'));
    } finally {
      setBusy(false);
    }
  }

  async function load(next?: string, q = searchQuery, role = roleFilter, status = statusFilter) {
    const hasActiveFilter = q.trim() !== '' || role !== 'ALL' || status !== 'ALL';
    if (!next) {
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (q.trim()) params.set('q', q.trim());
        if (role !== 'ALL') params.set('role', role);
        if (status !== 'ALL') params.set('status', status);
        const richPage = await travel.read<Page>('identity', `/admin/users/search?${params.toString()}`);
        setUsers(richPage.items ?? []);
        setCursor(richPage.next_cursor ?? null);
        return;
      } catch {
        if (hasActiveFilter) throw new Error(text('Không tìm kiếm được người dùng.', 'User search failed.'));
      }
    }
    const page = await travel.read<Page>('identity', `/admin/users${next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
    setUsers(old => (next ? [...old, ...page.items] : page.items));
    setCursor(page.next_cursor ?? null);
  }

  useEffect(() => {
    void run(() => load(undefined, searchQuery, roleFilter, statusFilter));
  }, [travel, roleFilter, statusFilter]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void run(() => load(undefined, searchQuery, roleFilter, statusFilter));
  }

  function openRolesDialog(user: Resource) {
    const currentRoles = Array.isArray(user.roles) ? (user.roles as string[]) : [];
    setDraftRoles([...currentRoles]);
    setRoleTarget(user);
  }

  const columns = useMemo(
    () => [
      {
        accessorKey: 'display_name',
        header: text('Người dùng', 'User'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const u = row.original;
          return (
            <div className="flex min-w-[200px] flex-col gap-0.5">
              <span className="font-semibold text-[var(--color-heading)]">{String(u.display_name ?? '—')}</span>
              {u.email != null && (
                <span className="break-all text-[13px] font-medium text-[var(--color-link)]">{String(u.email)}</span>
              )}
              <ShortId value={u.user_id} />
            </div>
          );
        },
      },
      {
        id: 'account',
        header: text('Loại / KYC', 'Account / KYC'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const u = row.original;
          return (
            <div className="flex flex-col gap-1">
              <span>
                {String(u.account_type ?? 'USER') === 'BUSINESS'
                  ? text('Doanh nghiệp', 'Business')
                  : text('Cá nhân', 'Personal')}
              </span>
              {Boolean(u.kyc_status) && String(u.kyc_status) !== 'NONE' && (
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  KYC: {localizeModerationStatus(u.kyc_status, text)}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'roles',
        header: text('Vai trò', 'Roles'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => {
          const roles = Array.isArray(row.original.roles) ? (row.original.roles as string[]) : [];
          return (
            <div className="flex flex-wrap gap-1">
              {roles.map(r => (
                <Badge key={r} variant={r === 'ADMIN' ? 'info' : 'neutral'}>{r}</Badge>
              ))}
            </div>
          );
        },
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
          const u = row.original;
          const st = String(u.status ?? 'ACTIVE');
          if (st === 'DELETED') return <span className="text-[var(--color-text-secondary)]">—</span>;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => openRolesDialog(u)}>
                {text('Phân quyền', 'Roles')}
              </Button>
              <Button
                type="button"
                variant={st === 'ACTIVE' ? 'danger' : 'secondary'}
                size="sm"
                disabled={busy}
                onClick={() => setStatusTarget(u)}
              >
                {st === 'ACTIVE' ? text('Khóa tài khoản', 'Lock account') : text('Mở khóa tài khoản', 'Unlock account')}
              </Button>
            </div>
          );
        },
      },
    ],
    [busy, text],
  );

  return (
    <section aria-label={text('Quản lý người dùng', 'User Management')}>
      <Card kind="panel">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{text('Người dùng và quyền truy cập', 'Users & Access Control')}</CardTitle>
            <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
              {text(
                'Tìm kiếm theo email/tên, lọc theo vai trò & trạng thái, phân quyền USER / BUSINESS / ADMIN và khóa tài khoản.',
                'Search by email/name, filter by role & status, assign USER / BUSINESS / ADMIN roles, and lock/unlock accounts.',
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon="refresh"
            disabled={busy}
            onClick={() => void run(() => load(undefined, searchQuery, roleFilter, statusFilter))}
          >
            {text('Tải lại người dùng', 'Reload users')}
          </Button>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-wrap items-center gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3"
          >
            <Input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={text(
                'Tìm kiếm theo email, tên hiển thị hoặc doanh nghiệp...',
                'Search by email, display name, or company...',
              )}
              aria-label={text('Tìm kiếm người dùng theo email hoặc tên', 'Search users by email or name')}
              className="flex-1 min-w-[220px]"
            />
            <Select value={roleFilter} disabled={busy} onValueChange={setRoleFilter}>
              <SelectTrigger
                id="admin-user-role-filter"
                aria-label={text('Lọc vai trò', 'Filter Role')}
                className="h-11 min-h-11 w-[150px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{text('Tất cả vai trò', 'All roles')}</SelectItem>
                <SelectItem value="USER">USER</SelectItem>
                <SelectItem value="BUSINESS">BUSINESS</SelectItem>
                <SelectItem value="ADMIN">ADMIN</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} disabled={busy} onValueChange={setStatusFilter}>
              <SelectTrigger
                id="admin-user-status-filter"
                aria-label={text('Lọc trạng thái', 'Filter Status')}
                className="h-11 min-h-11 w-[170px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{text('Tất cả trạng thái', 'All statuses')}</SelectItem>
                <SelectItem value="ACTIVE">{text('Đang hoạt động', 'Active')}</SelectItem>
                <SelectItem value="DISABLED">{text('Đã khóa', 'Disabled')}</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" variant="primary" size="sm" icon="search" disabled={busy}>
              {text('Tìm kiếm', 'Search')}
            </Button>
          </form>

          {message && (
            <p role="status" className="m-0 rounded-[10px] bg-[var(--status-success-bg)] px-3 py-2 text-[14px] text-[var(--status-success-fg)]">
              {message}
            </p>
          )}

          <DataTable
            ariaLabel={text('Danh sách tài khoản người dùng', 'Users table')}
            data={users}
            columns={columns}
            getRowId={r => `${String(r.user_id)}:${String(r.version)}`}
            loading={busy}
            error={error}
            onRetry={() => void run(() => load())}
            paginationMode="cursor"
            hasMore={Boolean(cursor)}
            loadingMore={busy}
            onLoadMore={() => { if (cursor) void run(() => load(cursor)); }}
            selectionResetKey={`${roleFilter}-${statusFilter}`}
            emptyTitle={text('Không tìm thấy tài khoản', 'No accounts found')}
            emptyDescription={text(
              'Không tìm thấy tài khoản nào khớp điều kiện lọc.',
              'No accounts match the current search/filter.',
            )}
          />
        </CardContent>
      </Card>

      {/* Role Assignment Dialog */}
      <Dialog open={Boolean(roleTarget)} onOpenChange={open => { if (!open && !busy) setRoleTarget(null); }}>
        <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')}>
          <DialogHeader>
            <DialogTitle>
              {text(`Phân quyền: ${String(roleTarget?.display_name ?? '')}`, `Assign roles: ${String(roleTarget?.display_name ?? '')}`)}
            </DialogTitle>
            <DialogDescription>
              {text('Chọn các vai trò áp dụng cho tài khoản này.', 'Select roles assigned to this account.')}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-3">
            {(['USER', 'BUSINESS', 'ADMIN'] as const).map(role => {
              const checked = draftRoles.includes(role);
              return (
                <label key={role} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3.5 py-2 text-[14px] font-medium">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={val => {
                      setDraftRoles(prev =>
                        val === true ? (prev.includes(role) ? prev : [...prev, role]) : prev.filter(r => r !== role),
                      );
                    }}
                  />
                  <span>{role}</span>
                </label>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setRoleTarget(null)}>
              {text('Hủy', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={busy}
              onClick={() => {
                if (!roleTarget) return;
                const u = roleTarget;
                setRoleTarget(null);
                void run(async () => {
                  const updated = await travel.mutate(
                    'identity',
                    `/admin/users/${encodeURIComponent(String(u.user_id))}/roles`,
                    { roles: draftRoles },
                    'PUT',
                    Number(u.version),
                  );
                  setUsers(old => old.map(row => (row.user_id === u.user_id ? { ...row, ...updated } : row)));
                  setMessage(text('Đã cập nhật vai trò.', 'Updated user roles.'));
                });
              }}
            >
              {text('Lưu vai trò', 'Save roles')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Lock / Unlock Account ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        onOpenChange={open => { if (!open) setStatusTarget(null); }}
        title={
          String(statusTarget?.status) === 'ACTIVE'
            ? text(`Khóa tài khoản ${String(statusTarget?.display_name ?? '')}?`, `Lock account ${String(statusTarget?.display_name ?? '')}?`)
            : text(`Mở khóa tài khoản ${String(statusTarget?.display_name ?? '')}?`, `Unlock account ${String(statusTarget?.display_name ?? '')}?`)
        }
        description={
          String(statusTarget?.status) === 'ACTIVE'
            ? text('Tài khoản sẽ không thể đăng nhập cho đến khi được mở khóa.', 'This account will not be able to sign in until unlocked.')
            : text('Tài khoản sẽ được phép đăng nhập lại bình thường.', 'This account will regain sign-in access.')
        }
        confirmLabel={
          String(statusTarget?.status) === 'ACTIVE'
            ? text('Khóa tài khoản', 'Lock account')
            : text('Mở khóa tài khoản', 'Unlock account')
        }
        cancelLabel={text('Hủy', 'Cancel')}
        destructive={String(statusTarget?.status) === 'ACTIVE'}
        loading={busy}
        onConfirm={() => {
          if (!statusTarget) return;
          const u = statusTarget;
          const nextStatus = String(u.status) === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
          setStatusTarget(null);
          void run(async () => {
            const updated = await travel.mutate(
              'identity',
              `/admin/users/${encodeURIComponent(String(u.user_id))}/status`,
              { status: nextStatus },
              'PATCH',
              Number(u.version),
            );
            setUsers(old => old.map(row => (row.user_id === u.user_id ? { ...row, ...updated } : row)));
            setMessage(text('Đã cập nhật trạng thái tài khoản.', 'Updated account status.'));
          });
        }}
      />
    </section>
  );
}
