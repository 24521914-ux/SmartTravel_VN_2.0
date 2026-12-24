import { useState, type ReactNode } from 'react';
import { Button, Icon } from '../../shared/ui';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../shared/ui/Sheet';
import { cn } from '../../shared/lib/cn';
import { useAppPreferences } from '../providers/AppPreferences';

export interface BackOfficeNavItem {
  id: string;
  label: string;
  icon?: string;
  badge?: string | number;
  dataAdminTab?: string;
}

export interface BackOfficeShellProps {
  title: string;
  subtitle?: string;
  navItems?: BackOfficeNavItem[];
  activeNavId?: string;
  onSelectNav?: (id: string) => void;
  headerActions?: ReactNode;
  children: ReactNode;
}

export function BackOfficeShell({
  title,
  subtitle,
  navItems = [],
  activeNavId,
  onSelectNav,
  headerActions,
  children,
}: BackOfficeShellProps) {
  const { text } = useAppPreferences();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const hasSidebar = navItems.length > 0 && Boolean(onSelectNav);

  const navList = (
    <nav
      aria-label={text('Điều hướng khu vực quản lý', 'Management navigation')}
      className="flex flex-col gap-1 p-3"
    >
      {navItems.map(item => {
        const active = item.id === activeNavId;
        return (
          <Button
            key={item.id}
            data-admin-tab={item.dataAdminTab}
            variant={active ? 'secondary' : 'subtle'}
            size="sm"
            className={cn(
              'min-h-10 w-full justify-between px-3 text-left text-[14px] leading-[20px]',
              active && 'font-semibold',
            )}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              onSelectNav?.(item.id);
              setSidebarOpen(false);
            }}
          >
            <span className="flex min-w-0 items-center gap-2">
              {item.icon && <Icon name={item.icon} size={16} />}
              <span className="truncate">{item.label}</span>
            </span>
            {item.badge !== undefined && item.badge !== null && (
              <span className="rounded-full bg-[var(--color-surface)] px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--color-text-secondary)]">
                {item.badge}
              </span>
            )}
          </Button>
        );
      })}
    </nav>
  );

  return (
    <div
      data-ui-v2
      className="flex min-h-[calc(100dvh-64px)] w-full bg-[var(--color-background)] text-[14px] leading-[20px] lg:min-h-[calc(100dvh-80px)]"
    >
      {hasSidebar && (
        <aside className="hidden w-[240px] shrink-0 border-r border-[var(--color-border)] bg-[var(--color-surface)] lg:block">
          <div className="sticky top-20 max-h-[calc(100dvh-80px)] overflow-y-auto">
            {navList}
          </div>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {hasSidebar && (
              <Button
                variant="outline"
                size="icon"
                className="lg:hidden"
                aria-label={text('Mở danh mục quản lý', 'Open management sidebar')}
                onClick={() => setSidebarOpen(true)}
              >
                <Icon name="sidebar" size={18} />
              </Button>
            )}
            <div className="min-w-0">
              <h1 className="m-0 truncate text-[20px] leading-[28px] font-bold text-[var(--color-heading)]">
                {title}
              </h1>
              {subtitle && (
                <p className="m-0 mt-0.5 truncate text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {headerActions && <div className="flex shrink-0 items-center gap-2">{headerActions}</div>}
        </div>

        <div className="flex-1 p-4 sm:p-6">
          <div className="mx-auto w-full max-w-[1320px]">{children}</div>
        </div>
      </div>

      {hasSidebar && (
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent
            side="left"
            closeLabel={text('Đóng danh mục', 'Close sidebar')}
            className="w-[280px] max-w-[85vw] p-0"
          >
            <SheetHeader className="border-b border-[var(--color-border)] p-4">
              <SheetTitle>{title}</SheetTitle>
              <SheetDescription>
                {text('Chọn mục quản lý để thao tác.', 'Select a section to manage.')}
              </SheetDescription>
            </SheetHeader>
            {navList}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
