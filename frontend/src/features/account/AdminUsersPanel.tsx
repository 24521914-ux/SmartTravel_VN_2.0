import { useEffect, useState, type FormEvent } from 'react';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { Badge, Button, ErrorState, Icon, RoundedSelect, ShortId, localizeModerationStatus } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';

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

  function saveRoles(event: FormEvent<HTMLFormElement>, user: Resource) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      const updated = await travel.mutate(
        'identity',
        `/admin/users/${encodeURIComponent(String(user.user_id))}/roles`,
        { roles: data.getAll('roles') },
        'PUT',
        Number(user.version),
      );
      setUsers(old =>
        old.map(row => (row.user_id === user.user_id ? { ...row, ...updated } : row)),
      );
      setMessage(text('Đã cập nhật vai trò.', 'Updated user roles.'));
    });
  }

  return (
    <section
      className="travel-panel"
      aria-label={text('Quản lý người dùng', 'User Management')}
      style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: '0 0 4px' }}>{text('Người dùng và quyền truy cập', 'Users & Access Control')}</h2>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
            {text(
              'Tìm kiếm theo email/tên, lọc theo vai trò & trạng thái, phân quyền USER / BUSINESS / ADMIN và khóa tài khoản.',
              'Search by email/name, filter by role & status, assign USER / BUSINESS / ADMIN roles, and lock/unlock accounts.',
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          disabled={busy}
          onClick={() => void run(() => load(undefined, searchQuery, roleFilter, statusFilter))}
        >
          <Icon name="refresh" size={14} /> {text('Tải lại người dùng', 'Reload users')}
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <form
        onSubmit={handleSearchSubmit}
        style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          alignItems: 'center',
          padding: 14,
          borderRadius: 12,
          background: 'var(--color-surface-subtle)',
          border: '1px solid var(--color-border)',
        }}
      >
        <input
          type="search"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder={text('Tìm kiếm theo email, tên hiển thị hoặc doanh nghiệp...', 'Search by email, display name, or company...')}
          aria-label={text('Tìm kiếm người dùng theo email hoặc tên', 'Search users by email or name')}
          style={{
            flex: '1 1 260px',
            padding: '9px 12px',
            borderRadius: 10,
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface)',
            color: 'var(--color-text-primary)',
          }}
        />
        <RoundedSelect
          id="admin-user-role-filter"
          fitContent
          label={text('Lọc vai trò', 'Filter Role')}
          value={roleFilter}
          disabled={busy}
          onChange={setRoleFilter}
          options={[
            { value: 'ALL', label: text('Tất cả vai trò', 'All roles') },
            { value: 'USER', label: 'USER' },
            { value: 'BUSINESS', label: 'BUSINESS' },
            { value: 'ADMIN', label: 'ADMIN' },
          ]}
        />
        <RoundedSelect
          id="admin-user-status-filter"
          fitContent
          label={text('Lọc trạng thái', 'Filter Status')}
          value={statusFilter}
          disabled={busy}
          onChange={setStatusFilter}
          options={[
            { value: 'ALL', label: text('Tất cả trạng thái', 'All statuses') },
            { value: 'ACTIVE', label: text('Đang hoạt động', 'Active') },
            { value: 'DISABLED', label: text('Đã khóa', 'Disabled') },
          ]}
        />
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          <Icon name="search" size={14} /> {text('Tìm kiếm', 'Search')}
        </Button>
      </form>

      {error && <ErrorState message={error} onRetry={() => void run(() => load())} />}
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">{text('Đang xử lý người dùng...', 'Processing users...')}</p>}

      <div className="travel-grid">
        {users.map(user => {
          const userStatus = String(user.status ?? 'ACTIVE');
          const userRoles = Array.isArray(user.roles) ? (user.roles as string[]) : [];
          return (
            <article
              className="travel-panel"
              style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
              key={`${user.user_id}:${user.version}`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem' }}>{String(user.display_name)}</h3>
                  {user.email != null && (
                    <div style={{ fontSize: '0.84rem', color: 'var(--color-primary)', fontWeight: 600, wordBreak: 'break-all' }}>
                      {String(user.email)}
                    </div>
                  )}
                </div>
                <Badge variant={userStatus === 'ACTIVE' ? 'success' : 'danger'}>{userStatus}</Badge>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                <ShortId value={user.user_id} />
                {user.account_type != null && (
                  <span>
                    · {String(user.account_type) === 'BUSINESS' ? text('Doanh nghiệp', 'Business') : text('Cá nhân', 'Personal')}
                  </span>
                )}
                {Boolean(user.kyc_status) && String(user.kyc_status) !== 'NONE' && (
                  <span>· KYC: {localizeModerationStatus(user.kyc_status, text)}</span>
                )}
              </div>

              {userStatus !== 'DELETED' && (
                <>
                  <form onSubmit={e => saveRoles(e, user)} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <fieldset
                      style={{
                        border: '1px solid var(--color-border)',
                        borderRadius: 10,
                        padding: '8px 12px',
                        display: 'flex',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <legend style={{ fontSize: '0.78rem', padding: '0 4px', fontWeight: 600 }}>
                        {text(`Vai trò của ${String(user.display_name)}`, `Roles of ${String(user.display_name)}`)}
                      </legend>
                      {['USER', 'BUSINESS', 'ADMIN'].map(role => (
                        <label key={role} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.85rem' }}>
                          <input
                            name="roles"
                            type="checkbox"
                            value={role}
                            defaultChecked={userRoles.includes(role)}
                          />
                          {role}
                        </label>
                      ))}
                    </fieldset>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn-primary" disabled={busy}>
                        {text('Lưu vai trò', 'Save roles')}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              text(
                                `${userStatus === 'ACTIVE' ? 'Khóa' : 'Mở khóa'} tài khoản ${String(user.display_name)}?`,
                                `${userStatus === 'ACTIVE' ? 'Disable' : 'Enable'} account ${String(user.display_name)}?`,
                              ),
                            )
                          ) {
                            void run(async () => {
                              const updated = await travel.mutate(
                                'identity',
                                `/admin/users/${encodeURIComponent(String(user.user_id))}/status`,
                                { status: userStatus === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' },
                                'PATCH',
                                Number(user.version),
                              );
                              setUsers(old =>
                                old.map(row => (row.user_id === user.user_id ? { ...row, ...updated } : row)),
                              );
                              setMessage(text('Đã cập nhật trạng thái tài khoản.', 'Updated account status.'));
                            });
                          }
                        }}
                      >
                        {userStatus === 'ACTIVE'
                          ? text('Khóa tài khoản', 'Lock account')
                          : text('Mở khóa tài khoản', 'Unlock account')}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </article>
          );
        })}
      </div>

      {!busy && users.length === 0 && (
        <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
          {text('Không tìm thấy tài khoản nào khớp điều kiện lọc.', 'No accounts match the current search/filter.')}
        </p>
      )}

      {cursor && (
        <button className="btn-secondary" disabled={busy} onClick={() => void run(() => load(cursor))}>
          {text('Xem thêm người dùng', 'Load more users')}
        </button>
      )}
    </section>
  );
}
