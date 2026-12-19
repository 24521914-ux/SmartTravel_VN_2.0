import { useEffect, useState } from 'react';
import type { ApiClient, TravelClient } from '../../shared/api';
import { Icon } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { aiEnabled } from '../../shared/config/features';
import { AdminApprovalDashboard } from './AdminApprovalDashboard';
import { AdminUsersPanel } from '../account/AdminUsersPanel';
import { AdminCatalogManager } from '../catalog/AdminCatalogManager';
import { AdminIngestionConsole } from '../ingestion/AdminIngestionConsole';
import { AdminMediaPanel } from '../catalog/AdminMediaPanel';
import { AdminRankingDashboard } from '../recommendations/AdminRankingDashboard';
import './admin-approval.css';

export type AdminModuleTab = 'approval' | 'users' | 'catalog' | 'ingestion' | 'media' | 'ranking' | 'all';

function readInitialTab(): AdminModuleTab {
  const raw = new URLSearchParams(window.location.search).get('tab');
  if (raw && ['approval', 'users', 'catalog', 'ingestion', 'media', 'ranking', 'all'].includes(raw)) {
    return raw as AdminModuleTab;
  }
  return 'approval';
}

export function AdminWorkspace({
  travel,
  apiClient,
}: {
  travel: TravelClient;
  apiClient: ApiClient;
}) {
  const { text } = useAppPreferences();
  const [activeTab, setActiveTab] = useState<AdminModuleTab>(readInitialTab);

  useEffect(() => {
    const syncTab = () => setActiveTab(readInitialTab());
    window.addEventListener('popstate', syncTab);
    return () => window.removeEventListener('popstate', syncTab);
  }, []);

  function selectTab(next: AdminModuleTab) {
    setActiveTab(next);
    const url = new URL(window.location.href);
    if (next === 'approval') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  const navItems: Array<{ id: AdminModuleTab; icon: string; label: string }> = [
    { id: 'approval', icon: 'shield', label: text('Duyệt KYC & Contribute', 'KYC & Contribute') },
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
          <AdminApprovalDashboard travel={travel} apiClient={apiClient} defaultTab="kyc" />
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
