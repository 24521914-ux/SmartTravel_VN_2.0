import { useEffect, useState } from 'react';
import type { ApiClient, TravelClient } from '../../shared/api';
import { Icon } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { aiEnabled } from '../../shared/config/features';
import { AdminApprovalDashboard } from './AdminApprovalDashboard';
import { CatalogBusinessReviewAccordion } from './CatalogBusinessReviewAccordion';
import { CommunityModerationPanel } from './CommunityModerationPanel';
import { AdminUsersPanel } from '../account/AdminUsersPanel';
import { AdminCatalogManager } from '../catalog/AdminCatalogManager';
import { AdminIngestionConsole } from '../ingestion/AdminIngestionConsole';
import { AdminMediaPanel } from '../catalog/AdminMediaPanel';
import { AdminRankingDashboard } from '../recommendations/AdminRankingDashboard';
import './admin-approval.css';

export type AdminModuleTab =
  | 'approval'
  | 'moderation'
  | 'users'
  | 'catalog'
  | 'ingestion'
  | 'media'
  | 'ranking'
  | 'all';

const ALL_ADMIN_TABS: readonly AdminModuleTab[] = [
  'approval',
  'moderation',
  'users',
  'catalog',
  'ingestion',
  'media',
  'ranking',
  'all',
];

export function parseAdminTab(search: string, isAiEnabled = aiEnabled): AdminModuleTab {
  const raw = new URLSearchParams(search).get('tab');
  if (raw === 'ranking' && !isAiEnabled) return 'approval';
  if (raw && (ALL_ADMIN_TABS as readonly string[]).includes(raw)) {
    return raw as AdminModuleTab;
  }
  return 'approval';
}

export function parseApprovalSubTab(search: string): 'kyc' | 'contribute' {
  return new URLSearchParams(search).get('sub') === 'contribute' ? 'contribute' : 'kyc';
}

export function AdminWorkspace({
  travel,
  apiClient,
  initialTab,
  initialApprovalSubTab,
}: {
  travel: TravelClient;
  apiClient: ApiClient;
  initialTab?: AdminModuleTab;
  initialApprovalSubTab?: 'kyc' | 'contribute';
}) {
  const { text } = useAppPreferences();
  const [activeTab, setActiveTab] = useState<AdminModuleTab>(
    () => initialTab ?? parseAdminTab(window.location.search),
  );
  const [approvalSubTab, setApprovalSubTab] = useState<'kyc' | 'contribute'>(
    () => initialApprovalSubTab ?? parseApprovalSubTab(window.location.search),
  );

  useEffect(() => {
    if (initialTab !== undefined) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialApprovalSubTab !== undefined) setApprovalSubTab(initialApprovalSubTab);
  }, [initialApprovalSubTab]);

  useEffect(() => {
    const syncTab = () => {
      setActiveTab(parseAdminTab(window.location.search));
      setApprovalSubTab(parseApprovalSubTab(window.location.search));
    };
    window.addEventListener('popstate', syncTab);
    return () => window.removeEventListener('popstate', syncTab);
  }, []);

  function selectTab(next: AdminModuleTab) {
    setActiveTab(next);
    const url = new URL(window.location.href);
    if (next === 'approval') {
      url.searchParams.delete('tab');
    } else {
      url.searchParams.set('tab', next);
      url.searchParams.delete('sub');
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  const navItems: Array<{ id: AdminModuleTab; icon: string; label: string }> = [
    { id: 'approval', icon: 'shield', label: text('Duyệt Doanh nghiệp & Đóng góp', 'Business & Contribute') },
    { id: 'moderation', icon: 'chat', label: text('Kiểm duyệt Cộng đồng', 'Community Moderation') },
    { id: 'users', icon: 'user', label: text('Người dùng & Quyền', 'Users & Roles') },
    { id: 'catalog', icon: 'pin', label: text('Danh mục Du lịch', 'Tourism Catalog') },
    { id: 'ingestion', icon: 'database', label: text('Nguồn & Nhập liệu', 'Data Ingestion') },
    { id: 'media', icon: 'image', label: text('Ảnh & Media', 'Media Quarantine') },
    ...(aiEnabled ? [{ id: 'ranking' as const, icon: 'sparkle', label: text('AI Ranking', 'AI Ranking') }] : []),
    { id: 'all', icon: 'layers', label: text('Tất cả phân hệ', 'All Modules') },
  ];

  return (
    <div className="admin-workspace-shell">
      <nav
        className="admin-workspace-sidebar"
        aria-label={text('Điều hướng phân hệ quản trị', 'Admin workspace navigation')}
      >
        <div style={{ padding: '4px 10px 8px', borderBottom: '1px solid var(--color-border)', marginBottom: 4 }}>
          <strong style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-muted)' }}>
            {text('Phân hệ Quản trị', 'Admin Modules')}
          </strong>
        </div>
        {navItems.map(item => (
          <button
            key={item.id}
            type="button"
            data-admin-tab={item.id}
            aria-current={activeTab === item.id ? 'page' : undefined}
            className={`admin-workspace-nav-btn ${activeTab === item.id ? 'is-active' : ''}`}
            onClick={() => selectTab(item.id)}
          >
            <Icon name={item.icon as never} size={16} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="admin-workspace-content">
        {(activeTab === 'approval' || activeTab === 'all') && (
          <>
            <AdminApprovalDashboard travel={travel} apiClient={apiClient} defaultTab={approvalSubTab} />
            <CatalogBusinessReviewAccordion travel={travel} />
          </>
        )}
        {(activeTab === 'moderation' || activeTab === 'all') && (
          <CommunityModerationPanel travel={travel} />
        )}
        {(activeTab === 'users' || activeTab === 'all') && <AdminUsersPanel travel={travel} />}
        {(activeTab === 'catalog' || activeTab === 'all') && <AdminCatalogManager travel={travel} />}
        {(activeTab === 'ingestion' || activeTab === 'all') && <AdminIngestionConsole travel={travel} />}
        {(activeTab === 'media' || activeTab === 'all') && <AdminMediaPanel apiClient={apiClient} />}
        {aiEnabled && (activeTab === 'ranking' || activeTab === 'all') && (
          <AdminRankingDashboard travel={travel} />
        )}
      </div>
    </div>
  );
}
