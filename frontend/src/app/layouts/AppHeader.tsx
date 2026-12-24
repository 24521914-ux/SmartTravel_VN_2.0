import { type CSSProperties, type ReactNode } from 'react';
import { useAuth } from '../providers/AuthProvider';
import { useToast } from '../providers/ToastProvider';
import { useAppPreferences } from '../providers/AppPreferences';
import { Button, Icon, usePressGlass } from '../../shared/ui';
import { Avatar, AvatarFallback } from '../../shared/ui/Avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../shared/ui/DropdownMenu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../shared/ui/Sheet';
import { cn } from '../../shared/lib/cn';

export interface LayoutProps {
  children?: ReactNode;
  activeSection: string;
  onNavigate: (section: string) => void;
  isMenuOpen: boolean;
  setIsMenuOpen: (open: boolean) => void;
  onOpenAuthModal?: () => void;
}

interface PrimaryNavItem {
  id: 'Khám phá' | 'Gợi ý' | 'Chuyến đi' | 'Bộ sưu tập';
  labelVi: string;
  labelEn: string;
  icon: string;
}

const PRIMARY_NAV: PrimaryNavItem[] = [
  { id: 'Khám phá', labelVi: 'Khám phá', labelEn: 'Explore', icon: 'compass' },
  { id: 'Gợi ý', labelVi: 'Gợi ý', labelEn: 'Recommendations', icon: 'sparkle' },
  { id: 'Chuyến đi', labelVi: 'Chuyến đi', labelEn: 'Trips', icon: 'route' },
  { id: 'Bộ sưu tập', labelVi: 'Bộ sưu tập', labelEn: 'Collections', icon: 'layers' },
];

function NavTabButton({
  item,
  active,
  label,
  onClick,
}: {
  item: PrimaryNavItem;
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  const press = usePressGlass();
  return (
    <button
      type="button"
      className={cn(
        'press-glass st-nav-item-underline inline-flex h-11 items-center gap-1.5 rounded-[12px] border-0 bg-transparent px-3',
        'text-[14px] leading-[20px] font-semibold whitespace-nowrap cursor-pointer transition-colors duration-150',
        active
          ? 'text-[var(--color-link)]'
          : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-heading)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
      )}
      style={{ '--press-glass-radius': '12px' } as CSSProperties}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      {...press}
    >
      <Icon name={item.icon} size={17} weight={active ? 'fill' : 'regular'} />
      <span>{label}</span>
    </button>
  );
}

export function AppHeader({
  activeSection,
  onNavigate,
  isMenuOpen,
  setIsMenuOpen,
  onOpenAuthModal,
}: LayoutProps) {
  const { user, isAuthenticated, isAdmin, isBusiness, logout } = useAuth();
  const { showToast } = useToast();
  const { theme, locale, toggleTheme, toggleLocale, text } = useAppPreferences();
  const brandPress = usePressGlass();

  const displayName = user?.display_name ?? user?.email?.split('@')[0] ?? text('Tài khoản', 'Account');
  const initial = (user?.display_name ?? user?.email ?? 'U').trim().charAt(0).toUpperCase() || 'U';
  const roleLabel = isAdmin
    ? text('Quản trị viên', 'Administrator')
    : isBusiness
      ? text('Doanh nghiệp', 'Business')
      : text('Thành viên', 'Member');

  function handleLogout() {
    setIsMenuOpen(false);
    void logout().catch(() =>
      showToast(
        text(
          'Đã thoát trên thiết bị này; chưa xác nhận được đăng xuất với máy chủ.',
          'Signed out on this device; server sign-out could not be confirmed.',
        ),
        'error',
      ),
    );
  }

  function handleAuthClick() {
    setIsMenuOpen(false);
    if (onOpenAuthModal) onOpenAuthModal();
    else onNavigate('Tài khoản');
  }

  return (
    <header
      data-ui-v2
      role="banner"
      className={cn(
        'sticky top-0 z-[var(--z-sticky)] w-full border-b border-[var(--color-border)] bg-[var(--color-surface)]',
        'h-16 lg:h-20',
      )}
    >
      <div className="mx-auto flex h-full w-full max-w-[1360px] items-center justify-between gap-1.5 px-2 sm:gap-3 sm:px-4 lg:px-8">
        {/* Brand */}
        <button
          type="button"
          className={cn(
            'brand-badge press-glass inline-flex min-w-0 shrink items-center gap-2 rounded-[12px] border-0 bg-transparent px-1 py-1 sm:gap-2.5 sm:px-1.5',
            'cursor-pointer text-left transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]',
            'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
          )}
          style={{ '--press-glass-radius': '12px' } as CSSProperties}
          onClick={() => onNavigate('Khám phá')}
          aria-label={text('SmartTravel VN Trang chủ', 'SmartTravel VN Home')}
          {...brandPress}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--brand-navy)] text-[var(--footer-fg)]"
            aria-hidden="true"
          >
            <Icon name="compass" size={18} weight="bold" />
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="truncate text-[14px] font-bold tracking-[-0.01em] text-[var(--color-heading)] sm:text-[15px]">
              SmartTravel
            </span>
            <span className="mt-0.5 hidden text-[11px] font-semibold text-[var(--color-link)] min-[360px]:block">
              {text('Việt Nam', 'Vietnam')}
            </span>
          </span>
        </button>

        {/* Center primary navigation (exactly 4 items) */}
        <nav
          id="app-navigation"
          aria-label={text('Điều hướng chính', 'Primary navigation')}
          className="hidden items-center gap-1 lg:flex"
        >
          {PRIMARY_NAV.map(item => (
            <NavTabButton
              key={item.id}
              item={item}
              active={activeSection === item.id}
              label={text(item.labelVi, item.labelEn)}
              onClick={() => onNavigate(item.id)}
            />
          ))}
        </nav>

        {/* Right actions */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
          {isAuthenticated ? (
            <>
              <Button
                variant="subtle"
                size="icon"
                className={cn(
                  'relative',
                  activeSection === 'Thông báo' && 'bg-[var(--selection-bg)] text-[var(--selection-fg)]',
                )}
                aria-label={text('Thông báo', 'Notifications')}
                aria-current={activeSection === 'Thông báo' ? 'page' : undefined}
                title={text('Thông báo', 'Notifications')}
                onClick={() => onNavigate('Thông báo')}
              >
                <Icon name="bell" size={20} weight={activeSection === 'Thông báo' ? 'fill' : 'regular'} />
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-testid="header-avatar-menu"
                    aria-label={text('Mở menu tài khoản', 'Open account menu')}
                    className={cn(
                      'press-glass inline-flex h-11 items-center gap-2 rounded-full border border-[var(--color-border)]',
                      'bg-[var(--color-surface)] pl-1 pr-1 sm:pr-3 text-[14px] font-semibold text-[var(--color-text-primary)]',
                      'cursor-pointer transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]',
                      'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
                    )}
                    style={{ '--press-glass-radius': '9999px' } as CSSProperties}
                  >
                    <Avatar className="h-8 w-8">
                      <AvatarFallback>{initial}</AvatarFallback>
                    </Avatar>
                    <span className="hidden max-w-[130px] truncate sm:inline">{displayName}</span>
                    <Icon name="caretDown" size={14} className="hidden sm:inline text-[var(--color-text-secondary)]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="flex flex-col gap-0.5 py-2">
                    <span className="truncate text-[14px] font-semibold text-[var(--color-heading)]">
                      {displayName}
                    </span>
                    <span className="text-[12px] font-normal text-[var(--color-text-secondary)]">
                      {roleLabel}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    data-testid="menu-locale-toggle"
                    className="preference-locale"
                    onSelect={toggleLocale}
                  >
                    <Icon name="globe" size={16} />
                    <span>
                      {text('Ngôn ngữ: Tiếng Việt (VI)', 'Language: English (EN)')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="menu-theme-toggle"
                    className="preference-theme"
                    onSelect={toggleTheme}
                  >
                    <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
                    <span>
                      {theme === 'dark'
                        ? text('Giao diện: Tối → Sáng', 'Theme: Dark → Light')
                        : text('Giao diện: Sáng → Tối', 'Theme: Light → Dark')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => onNavigate('Tài khoản')}>
                    <Icon name="user" size={16} />
                    <span>{text('Tài khoản', 'Account')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onNavigate('Đóng góp')}>
                    <Icon name="pin" size={16} />
                    <span>{text('Đóng góp', 'Contribute')}</span>
                  </DropdownMenuItem>
                  {isBusiness && (
                    <DropdownMenuItem onSelect={() => onNavigate('Doanh nghiệp')}>
                      <Icon name="building" size={16} />
                      <span>{text('Doanh nghiệp', 'Business')}</span>
                    </DropdownMenuItem>
                  )}
                  {isAdmin && (
                    <DropdownMenuItem onSelect={() => onNavigate('Quản trị')}>
                      <Icon name="database" size={16} />
                      <span>{text('Quản trị', 'Admin')}</span>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={handleLogout}>
                    <Icon name="signOut" size={16} />
                    <span>{text('Đăng xuất', 'Sign out')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Button
                variant="subtle"
                size="icon"
                className="preference-theme"
                onClick={toggleTheme}
                aria-label={
                  theme === 'dark'
                    ? text('Chuyển sang giao diện sáng', 'Switch to light theme')
                    : text('Chuyển sang giao diện tối', 'Switch to dark theme')
                }
                title={theme === 'dark' ? text('Giao diện sáng', 'Light theme') : text('Giao diện tối', 'Dark theme')}
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
              </Button>
              <Button
                variant="subtle"
                size="sm"
                className="preference-locale min-w-11 px-2.5"
                onClick={toggleLocale}
                aria-label={locale === 'vi' ? 'Switch language to English' : 'Chuyển ngôn ngữ sang Tiếng Việt'}
                title={locale === 'vi' ? 'Tiếng Việt · Switch to English' : 'English · Chuyển sang Tiếng Việt'}
              >
                {locale === 'vi' ? 'VI' : 'EN'}
              </Button>
              <Button
                variant="outline"
                size="md"
                className="nav-auth-btn hidden sm:inline-flex"
                aria-label={text('Đăng nhập tài khoản', 'Sign in to your account')}
                title={text('Đăng nhập', 'Sign in')}
                onClick={handleAuthClick}
              >
                <Icon name="user" size={16} />
                <span>{text('Đăng nhập', 'Sign in')}</span>
              </Button>
            </>
          )}

          {/* Mobile hamburger (opens Sheet with native Radix focus return) */}
          <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="subtle"
                size="icon"
                className="mobile-menu-btn lg:hidden"
                aria-label={isMenuOpen ? text('Đóng menu', 'Close menu') : text('Mở menu', 'Open menu')}
                aria-expanded={isMenuOpen}
                aria-controls="mobile-navigation-sheet"
              >
                <Icon name={isMenuOpen ? 'x' : 'menu'} size={22} />
              </Button>
            </SheetTrigger>
            <SheetContent
              id="mobile-navigation-sheet"
              side="right"
              closeLabel={text('Đóng menu', 'Close menu')}
              className="flex flex-col gap-4"
            >
          <SheetHeader>
            <SheetTitle>{text('Menu điều hướng', 'Navigation menu')}</SheetTitle>
            <SheetDescription>
              {text('Khám phá và quản lý hành trình Việt Nam của bạn.', 'Explore and manage your Vietnam journeys.')}
            </SheetDescription>
          </SheetHeader>

          <nav aria-label={text('Điều hướng di động', 'Mobile navigation')} className="flex flex-col gap-1">
            {PRIMARY_NAV.map(item => {
              const active = activeSection === item.id;
              return (
                <Button
                  key={item.id}
                  variant={active ? 'secondary' : 'subtle'}
                  className="w-full justify-start"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setIsMenuOpen(false);
                    onNavigate(item.id);
                  }}
                >
                  <Icon name={item.icon} size={18} weight={active ? 'fill' : 'regular'} />
                  <span>{text(item.labelVi, item.labelEn)}</span>
                </Button>
              );
            })}
          </nav>

          <div className="h-px bg-[var(--color-border)]" />

          <div className="flex flex-col gap-1">
            {isAuthenticated ? (
              <>
                <Button
                  variant={activeSection === 'Thông báo' ? 'secondary' : 'subtle'}
                  className="w-full justify-start"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onNavigate('Thông báo');
                  }}
                >
                  <Icon name="bell" size={18} />
                  <span>{text('Thông báo', 'Notifications')}</span>
                </Button>
                <Button
                  variant={activeSection === 'Tài khoản' ? 'secondary' : 'subtle'}
                  className="w-full justify-start"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onNavigate('Tài khoản');
                  }}
                >
                  <Icon name="user" size={18} />
                  <span>{text('Tài khoản', 'Account')}</span>
                </Button>
                <Button
                  variant={activeSection === 'Đóng góp' ? 'secondary' : 'subtle'}
                  className="w-full justify-start"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onNavigate('Đóng góp');
                  }}
                >
                  <Icon name="pin" size={18} />
                  <span>{text('Đóng góp', 'Contribute')}</span>
                </Button>
                {isBusiness && (
                  <Button
                    variant={activeSection === 'Doanh nghiệp' ? 'secondary' : 'subtle'}
                    className="w-full justify-start"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onNavigate('Doanh nghiệp');
                    }}
                  >
                    <Icon name="building" size={18} />
                    <span>{text('Doanh nghiệp', 'Business')}</span>
                  </Button>
                )}
                {isAdmin && (
                  <Button
                    variant={activeSection === 'Quản trị' ? 'secondary' : 'subtle'}
                    className="w-full justify-start"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onNavigate('Quản trị');
                    }}
                  >
                    <Icon name="database" size={18} />
                    <span>{text('Quản trị', 'Admin')}</span>
                  </Button>
                )}
              </>
            ) : (
              <Button variant="outline" className="w-full justify-start" onClick={handleAuthClick}>
                <Icon name="user" size={18} />
                <span>{text('Đăng nhập', 'Sign in')}</span>
              </Button>
            )}
          </div>

          <div className="h-px bg-[var(--color-border)]" />

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="flex-1" onClick={toggleLocale}>
              <Icon name="globe" size={16} />
              <span>{locale === 'vi' ? 'VI' : 'EN'}</span>
            </Button>
            <Button variant="outline" size="sm" className="flex-1" onClick={toggleTheme}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
              <span>{theme === 'dark' ? text('Tối', 'Dark') : text('Sáng', 'Light')}</span>
            </Button>
          </div>

          {isAuthenticated && (
            <Button variant="danger" className="mt-auto w-full" onClick={handleLogout}>
              <Icon name="signOut" size={18} />
              <span>{text('Đăng xuất', 'Sign out')}</span>
            </Button>
          )}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
