import { useEffect, useState } from 'react';
import { BackOfficeShell, type BackOfficeNavItem } from '../../app/layouts/BackOfficeShell';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { ApiClient, TravelClient } from '../../shared/api';
import { aiEnabled } from '../../shared/config/features';
import { AdminUsersPanel } from '../account/AdminUsersPanel';
import { AdminCatalogManager } from '../catalog/AdminCatalogManager';
import { AdminMediaPanel } from '../catalog/AdminMediaPanel';
import { AdminIngestionConsole } from '../ingestion/AdminIngestionConsole';
import { AdminRankingDashboard } from '../recommendations/AdminRankingDashboard';
import { CommunityModerationPanel } from './CommunityModerationPanel';
import { UnifiedApprovalQueue } from './UnifiedApprovalQueue';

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

  const navItems: BackOfficeNavItem[] = [
    { id: 'approval', dataAdminTab: 'approval', icon: 'shield', label: text('Duyệt hồ sơ', 'Approvals') },
    { id: 'moderation', dataAdminTab: 'moderation', icon: 'chat', label: text('Kiểm duyệt', 'Moderation') },
    { id: 'users', dataAdminTab: 'users', icon: 'user', label: text('Người dùng', 'Users') },
    { id: 'catalog', dataAdminTab: 'catalog', icon: 'pin', label: text('Danh mục', 'Catalog') },
    { id: 'ingestion', dataAdminTab: 'ingestion', icon: 'database', label: text('Nhập liệu', 'Ingestion') },
    { id: 'media', dataAdminTab: 'media', icon: 'image', label: text('Media', 'Media') },
    ...(aiEnabled
      ? [{ id: 'ranking', dataAdminTab: 'ranking', icon: 'sparkle', label: 'AI Ranking' }]
      : []),
    { id: 'all', dataAdminTab: 'all', icon: 'layers', label: text('Tổng hợp', 'All Modules') },
  ];

  return (
    <BackOfficeShell
      title={text('Quản trị', 'Administration')}
      subtitle={text(
        'Duyệt hồ sơ, kiểm duyệt cộng đồng, quản lý danh mục và hệ thống gợi ý.',
        'Approvals, community moderation, catalog management, and ranking.',
      )}
      navItems={navItems}
      activeNavId={activeTab}
      onSelectNav={id => selectTab(id as AdminModuleTab)}
    >
      <div className="flex flex-col gap-6 text-[14px] leading-[20px]">
        {(activeTab === 'approval' || activeTab === 'all') && (
          <UnifiedApprovalQueue travel={travel} apiClient={apiClient} defaultTab={approvalSubTab} />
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
    </BackOfficeShell>
  );
}
