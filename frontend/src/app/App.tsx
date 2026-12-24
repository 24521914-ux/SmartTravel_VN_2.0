import { lazy, Suspense, useState, useEffect, useTransition, type FormEvent } from 'react';
import { AppPreferencesProvider, AuthProvider, ToastProvider, useAppPreferences, useAuth, useToast } from './providers';
import { AppHeader, AppFooter, BackOfficeShell } from './layouts/LayoutShell';
import { ExploreSection } from '../features/places/ExploreSection';
import { AuthGate } from '../shared/patterns/AuthGate';
import { Button } from '../shared/ui/Button';
import { Icon } from '../shared/ui/Icon';
import { travelClient, apiClient, tokenStore } from '../api/session';
import type { Resource } from '../shared/api';
import { isSection, resolveRoute, SECTION_PATHS, type ResolvedRoute } from './routes';
import { aiEnabled } from '../shared/config/features';
import { prefetchMyTrips } from '../features/trips/tripPrefetch';
import {
  PENDING_TRIP_TEMPLATE_KEY,
  TripSuggestionsSection,
  type TripSuggestionTemplate,
} from '../features/trips/TripSuggestionsSection';
import '../features/collections/collections.css';
const preloadTripList = () => import('../features/trips/TripListPage');
const preloadTripWorkspace = () => import('../features/trips/TripWorkspacePage');
const RecommendationSection = lazy(() => import('../features/recommendations/RecommendationSection').then(m => ({ default: m.RecommendationSection })));
const MapPanel = lazy(() => import('../features/places/MapPanel').then(m => ({ default: m.MapPanel })));
const CollectionsPanel = lazy(() => import('../features/collections/CollectionsPanel').then(m => ({ default: m.CollectionsPanel })));
const TripListPage = lazy(() => preloadTripList().then(m => ({ default: m.TripListPage })));
const TripWorkspacePage = lazy(() => preloadTripWorkspace().then(m => ({ default: m.TripWorkspacePage })));
const NotificationPanel = lazy(() => import('../features/notifications/NotificationPanel').then(m => ({ default: m.NotificationPanel })));
const AccountPanel = lazy(() => import('../features/account/AccountPanel').then(m => ({ default: m.AccountPanel })));
const BusinessPortal = lazy(() => import('../features/businesses/BusinessPortal').then(m => ({ default: m.BusinessPortal })));
const ContributionsPanel = lazy(() => import('../features/contributions/ContributionsPanel').then(m => ({ default: m.ContributionsPanel })));
const AdminWorkspace = lazy(() => import('../features/moderation/AdminWorkspace').then(m => ({ default: m.AdminWorkspace })));
const DesignSystemPlayground =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_DS_PLAYGROUND === 'true'
    ? lazy(() => import('../features/design-system/DesignSystemPlayground').then(m => ({ default: m.DesignSystemPlayground })))
    : null;

function GuestPublicCollectionLookup() {
  const { text } = useAppPreferences();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [publicCollection, setPublicCollection] = useState<Resource | null>(null);
  const [publicItems, setPublicItems] = useState<Resource[]>([]);
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});

  async function openPublic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const collectionId = String(new FormData(event.currentTarget).get('collection_id')).trim();
    if (!collectionId) return;
    setLoading(true);
    setPublicCollection(null);
    setPublicItems([]);
    try {
      const collection = await travelClient.read('community', `/collections/${encodeURIComponent(collectionId)}`);
      const list = await travelClient.readAll('community', `/collections/${encodeURIComponent(collectionId)}/items`);
      setPublicCollection(collection);
      setPublicItems(list.items);
      const ids = [...new Set(list.items.map(item => String(item.place_id)))];
      if (ids.length > 0) {
        const results = await Promise.allSettled(ids.map(async pid => [pid, String((await travelClient.place(pid)).name)] as const));
        setPlaceNames(Object.fromEntries(results.map((r, i) => r.status === 'fulfilled' ? r.value : [ids[i], text('Địa điểm hiện không khả dụng', 'Place unavailable')])));
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="col-shared-bar" aria-label={text('Xem bộ sưu tập được chia sẻ', 'View a shared collection')} style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="col-shared-head">
        <Icon name="share" size={15} />
        <h2>{text('Xem bộ sưu tập được chia sẻ', 'View a shared collection')}</h2>
      </div>
      <form className="col-shared-form" onSubmit={e => void openPublic(e)}>
        <label className="col-shared-field">
          <span>{text('Mã bộ sưu tập', 'Collection ID')}</span>
          <input name="collection_id" required placeholder={text('Nhập mã bộ sưu tập công khai...', 'Enter public collection ID...')} />
        </label>
        <Button type="submit" disabled={loading} className="col-shared-submit">
          {text('Mở bộ sưu tập chia sẻ', 'Open shared collection')}
        </Button>
      </form>
      {publicCollection && (
        <div className="col-shared-preview">
          <div className="col-shared-preview-head">
            <h3>{String(publicCollection.name)}</h3>
            <span className="col-vis-tag is-public">{text('Công khai', 'Public')}</span>
          </div>
          {publicItems.length > 0 ? (
            <ul className="col-shared-list">
              {publicItems.map((item, idx) => (
                <li key={String(item.id ?? item.item_id ?? idx)}>
                  <span className="col-shared-idx">{idx + 1 < 10 ? `0${idx + 1}` : `${idx + 1}`}</span>
                  <p>{placeNames[String(item.place_id)] ?? text('Đang tải tên địa điểm…', 'Loading place name…')} · {String(item.note)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="col-muted-line">{text('Bộ sưu tập chia sẻ này hiện chưa có địa điểm nào.', 'This shared collection has no places yet.')}</p>
          )}
        </div>
      )}
    </section>
  );
}

export function AppContent() {
  if (DesignSystemPlayground && window.location.pathname === '/__design-system') {
    return (
      <Suspense fallback={<p role="status">Loading design system...</p>}>
        <DesignSystemPlayground />
      </Suspense>
    );
  }
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const { locale, text } = useAppPreferences();
  const { showToast } = useToast();
  const [routeState, setRouteState] = useState<ResolvedRoute>(() => resolveRoute(window.location));
  const activeSection = routeState.section;
  const resolvedSearch = routeState.canonicalUrl
    ? new URL(routeState.canonicalUrl, window.location.origin).search
    : '';
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [suggestedPlace, setSuggestedPlace] = useState<Resource | null>(null);
  const [tripSuggestionsToken, setTripSuggestionsToken] = useState(0);
  const [isPending, startTransition] = useTransition();

  // Read direct links, browser history and legacy hash bookmarks through one resolver.
  useEffect(() => {
    function syncFromUrl() {
      const next = resolveRoute(window.location);
      if (next.canonicalUrl && next.canonicalUrl !== window.location.pathname + window.location.search + window.location.hash) {
        window.history.replaceState(null, '', next.canonicalUrl);
      }
      setRouteState(next);
      setIsMenuOpen(false);
    }
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  function handleNavigate(section: string) {
    if (!isSection(section)) return;
    const path = SECTION_PATHS[section];
    if (window.location.pathname + window.location.search + window.location.hash !== path) {
      window.history.pushState(null, '', path);
    }
    setIsMenuOpen(false);
    startTransition(() => {
      setRouteState({ section, canonicalUrl: path, tripId: null, dayId: null });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }

  function handleOpenTrip(tripId: string, dayId?: string | null) {
    const query = dayId ? `?ngay=${encodeURIComponent(dayId)}` : '';
    const path = `${SECTION_PATHS['Chuyến đi']}/${encodeURIComponent(tripId)}${query}`;
    if (window.location.pathname + window.location.search + window.location.hash !== path) {
      window.history.pushState(null, '', path);
    }
    setIsMenuOpen(false);
    startTransition(() => {
      setRouteState({ section: 'Chuyến đi', canonicalUrl: path, tripId, dayId: dayId ?? null });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }

  function handleDayUrlSync(dayId: string | null) {
    if (!routeState.tripId) return;
    const query = dayId ? `?ngay=${encodeURIComponent(dayId)}` : '';
    const nextUrl = `${SECTION_PATHS['Chuyến đi']}/${encodeURIComponent(routeState.tripId)}${query}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }

  function handleNavigateToTripSuggestions() {
    const target = `${SECTION_PATHS['Chuyến đi']}#goi-y-lich-trinh`;
    if (window.location.pathname + window.location.search + window.location.hash !== target) {
      window.history.pushState(null, '', target);
    }
    setIsMenuOpen(false);
    setTripSuggestionsToken(n => n + 1);
    startTransition(() => {
      setRouteState({ section: 'Chuyến đi', canonicalUrl: target, tripId: null, dayId: null });
    });
  }

  function handleGuestStartFromTemplate(template: TripSuggestionTemplate) {
    try {
      sessionStorage.setItem(PENDING_TRIP_TEMPLATE_KEY, template.id);
    } catch {
      // Ignore storage failures in restricted browser modes
    }
    const title = locale === 'en' ? template.titleEn : template.titleVi;
    showToast(
      text(
        `Đăng nhập để bắt đầu lên kế hoạch từ mẫu “${title}”. Lựa chọn của bạn đã được giữ lại.`,
        `Sign in to start planning from “${title}”. Your selected template will be preserved.`,
      ),
      'info',
    );
    handleNavigate('Tài khoản');
  }

  useEffect(() => {
    if (activeSection === 'Chuyến đi' && tokenStore.get()) {
      void preloadTripList();
      void preloadTripWorkspace();
      void prefetchMyTrips(travelClient).catch(() => {});
    }
  }, [activeSection]);

  useEffect(() => {
    if (
      activeSection === 'Chuyến đi' &&
      !isAuthenticated &&
      !authLoading &&
      window.location.hash === '#goi-y-lich-trinh'
    ) {
      const timer = window.setTimeout(() => {
        const target = document.getElementById('goi-y-lich-trinh');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          target.focus({ preventScroll: true });
        }
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [activeSection, isAuthenticated, authLoading, tripSuggestionsToken]);

  const isTripWorkspace = activeSection === 'Chuyến đi' && isAuthenticated && Boolean(routeState.tripId);
  const isTripStudio = activeSection === 'Chuyến đi' && isAuthenticated;
  const isAccountSettings = activeSection === 'Tài khoản' && isAuthenticated;
  const isBackOffice = activeSection === 'Doanh nghiệp' || activeSection === 'Quản trị';
  const isRecommendationCatalog = activeSection === 'Gợi ý';
  const isMapDirectory = activeSection === 'Bản đồ';

  return (
    <div className={`app-container ${activeSection === 'Khám phá' ? 'explore-page-active ' : ''}${isRecommendationCatalog ? 'rec-catalog-page ' : ''}${isMapDirectory ? 'map-directory-page ' : ''}${isTripStudio ? 'trip-studio-active ' : ''}${isAccountSettings ? 'account-settings-active ' : ''}${activeSection === 'Tài khoản' && !isAuthenticated ? 'account-guest-page' : ''}`} aria-busy={isPending}>
      <a
        className="skip-link fixed left-4 top-2 z-[var(--z-toast)] -translate-y-[200%] rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-[14px] font-semibold text-[var(--color-heading)] shadow-[var(--shadow-dropdown)] focus:translate-y-0 focus:outline-2 focus:outline-[var(--color-focus)] focus:outline-offset-[2px]"
        href="#main-content"
      >
        {text('Chuyển đến nội dung chính', 'Skip to main content')}
      </a>
      {/* Top solid Design System v1.0 header */}
      <AppHeader
        activeSection={activeSection ?? ''}
        onNavigate={handleNavigate}
        isMenuOpen={isMenuOpen}
        setIsMenuOpen={setIsMenuOpen}
      />

      <main className={`main-content ${activeSection === 'Khám phá' || activeSection === 'Gợi ý' || activeSection === 'Bản đồ' || activeSection === 'Bộ sưu tập' || isTripStudio || activeSection === 'Tài khoản' || isBackOffice ? 'main-content-landing !p-0 !max-w-none' : ''}`} id="main-content" tabIndex={-1}>
        {activeSection === null && <section className="travel-panel">
          <h1>{text('Không tìm thấy trang', 'Page not found')}</h1>
          <p>{text('Đường dẫn này không tồn tại. Bạn có thể quay lại trang khám phá.', 'This page does not exist. You can return to Explore.')}</p>
          <Button variant="outline" onClick={() => handleNavigate('Khám phá')}>{text('Về trang khám phá', 'Back to Explore')}</Button>
        </section>}
        {activeSection === 'Tài khoản' && !isAuthenticated && (
          <h1 className="sr-only">{text('Tài khoản', 'Account')}</h1>
        )}
        {activeSection && activeSection !== 'Khám phá' && activeSection !== 'Gợi ý' && activeSection !== 'Bản đồ' && !(activeSection === 'Bộ sưu tập' && isAuthenticated) && !isTripStudio && activeSection !== 'Tài khoản' && !isBackOffice && <div style={{ marginBottom: '24px' }}>
          <h1 style={{ fontSize: '2.1rem', fontWeight: 800, color: 'var(--color-text-primary)' }}>
            {text(activeSection, ({ 'Gợi ý': 'Recommendations', 'Bản đồ': 'Map', 'Bộ sưu tập': 'Collections', 'Chuyến đi': 'Trips', 'Tài khoản': 'Account', 'Thông báo': 'Notifications', 'Đóng góp': 'Contribute', 'Doanh nghiệp': 'Business', 'Quản trị': 'Administration' } as Record<string, string>)[activeSection] ?? activeSection)}
          </h1>
        </div>}

        {/* Section View Routing */}
        <Suspense fallback={<p role="status">{text('Đang mở trang...', 'Opening page...')}</p>}>
        {activeSection === 'Khám phá' && (
          <ExploreSection
            travel={travelClient}
            onNavigate={handleNavigate}
            onNavigateToTrip={place => { setSuggestedPlace(place ?? null); handleNavigate('Chuyến đi'); }}
            onNavigateToTripSuggestions={handleNavigateToTripSuggestions}
          />
        )}

        {activeSection === 'Gợi ý' && (
          <RecommendationSection
            travel={travelClient}
            onNavigate={handleNavigate}
          />
        )}

        {activeSection === 'Bản đồ' && (
          <MapPanel travel={travelClient} />
        )}

        {activeSection === 'Bộ sưu tập' && (
          authLoading ? <p role="status">{text('Đang kiểm tra đăng nhập...', 'Checking your account...')}</p> : !isAuthenticated ? (
            <AuthGate
              headingId="collections-auth-title"
              visualHeadingId="collections-auth-visual-title"
              eyebrow={text('BỘ SƯU TẬP CỦA BẠN', 'YOUR COLLECTIONS')}
              title={text('Lưu giữ những điểm đến truyền cảm hứng cho bạn.', 'Keep the places that inspire you.')}
              description={text('Đăng nhập để tạo bộ sưu tập riêng tư hoặc công khai, thêm ghi chú cho từng điểm đến. Bạn vẫn có thể mở mã bộ sưu tập công khai bên dưới.', 'Sign in to create private or public collections with notes. You can still look up a public collection ID below.')}
              ctaLabel={text('Đăng nhập để quản lý bộ sưu tập', 'Sign in to manage collections')}
              note={text('Bộ sưu tập được lưu an toàn trong tài khoản của bạn.', 'Your collections stay saved to your account.')}
              onSignIn={() => handleNavigate('Tài khoản')}
              imageSrc="/images/editorial/hue.webp"
              imageAlt={text('Cổng kiến trúc cổ cố đô Huế trong ánh sương sớm.', 'Historic gate of Hue Imperial City in morning mist.')}
              locationLabel={text('Huế · Việt Nam', 'Hue · Vietnam')}
              photoLabel={text('LƯU TRỮ HÀNH TRÌNH', 'TRAVEL ARCHIVE')}
              visualEyebrow={text('SỔ TAY ĐIỂM ĐẾN', 'DESTINATION NOTEBOOK')}
              visualTitle={text('Gom trọn yêu thích vào từng bộ sưu tập.', 'Gather your favorites into collections.')}
              visualSubtitle={text('Chia sẻ danh sách công khai với bạn đồng hành chỉ bằng một mã bộ sưu tập.', 'Share public lists with friends using a single collection ID.')}
            >
              <GuestPublicCollectionLookup />
            </AuthGate>
          ) : (
            <CollectionsPanel travel={travelClient} />
          )
        )}

        {activeSection === 'Chuyến đi' && (
          authLoading ? <p role="status">{text('Đang kiểm tra đăng nhập...', 'Checking your account...')}</p> : !isAuthenticated ? (
            <div className="flex flex-col gap-6">
              <TripSuggestionsSection
                isAuthenticated={false}
                isEmptyTrips
                onStartPlan={handleGuestStartFromTemplate}
              />
              <AuthGate
                headingId="trip-auth-title"
                visualHeadingId="trip-auth-visual-title"
                eyebrow={text('HÀNH TRÌNH CỦA BẠN', 'YOUR NEXT JOURNEY')}
                title={text('Mỗi chuyến đi đáng nhớ bắt đầu từ một kế hoạch.', 'Every memorable trip starts with a plan.')}
                description={text('Đăng nhập để tạo lịch trình riêng, lưu những điểm muốn ghé và tiếp tục sắp xếp chuyến đi bất cứ lúc nào.', 'Sign in to build an itinerary, save places you want to visit, and keep planning whenever you’re ready.')}
                ctaLabel={text('Đăng nhập để tạo chuyến đi', 'Sign in to plan a trip')}
                note={text('Lịch trình được lưu trong tài khoản của bạn.', 'Your itineraries stay saved to your account.')}
                onSignIn={() => handleNavigate('Tài khoản')}
                imageSrc="/images/editorial/ha-long.webp"
                imageAlt={text('Các đảo đá vôi trên mặt nước xanh ở Vịnh Hạ Long.', 'Limestone islands rising from the water in Ha Long Bay.')}
                locationLabel={text('Vịnh Hạ Long · Việt Nam', 'Ha Long Bay · Vietnam')}
                photoLabel={text('CẢM HỨNG DU LỊCH', 'TRAVEL INSPIRATION')}
                visualEyebrow={text('ĐIỀU GÌ ĐANG GỌI BẠN LÊN ĐƯỜNG?', 'WHERE WILL THE ROAD TAKE YOU?')}
                visualTitle={text('Một nơi mới. Một câu chuyện của riêng bạn.', 'A new place. A story of your own.')}
                visualSubtitle={text('Gom những điểm muốn đến thành hành trình mang dấu ấn riêng.', 'Bring the places you want to see together in a journey that feels like yours.')}
              />
            </div>
          ) : routeState.tripId ? (
            <TripWorkspacePage
              key={`${user?.user_id}:${routeState.tripId}`}
              travel={travelClient}
              tripId={routeState.tripId}
              initialDayId={routeState.dayId}
              suggestedPlace={suggestedPlace}
              onBackToTrips={() => handleNavigate('Chuyến đi')}
              onDayUrlSync={handleDayUrlSync}
            />
          ) : (
            <TripListPage
              key={user?.user_id}
              travel={travelClient}
              onOpenTrip={id => handleOpenTrip(id)}
              focusSuggestionsToken={tripSuggestionsToken}
            />
          )
        )}

        {activeSection === 'Thông báo' && (
          <NotificationPanel travel={travelClient} />
        )}

        {activeSection === 'Tài khoản' && (
          <AccountPanel />
        )}

        {activeSection === 'Doanh nghiệp' && (
          <BackOfficeShell title={text('Doanh nghiệp', 'Business')}>
            <BusinessPortal travel={travelClient} />
          </BackOfficeShell>
        )}

        {activeSection === 'Quản trị' && (() => {
          const params = new URLSearchParams(resolvedSearch);
          const rawTab = params.get('tab');
          const initialTab = rawTab && ['approval', 'moderation', 'users', 'catalog', 'ingestion', 'media', 'ranking', 'all'].includes(rawTab) && (rawTab !== 'ranking' || aiEnabled)
            ? (rawTab as 'approval' | 'moderation' | 'users' | 'catalog' | 'ingestion' | 'media' | 'ranking' | 'all')
            : 'approval';
          const initialApprovalSubTab = params.get('sub') === 'contribute' ? 'contribute' : 'kyc';
          return (
            <BackOfficeShell title={text('Quản trị', 'Administration')}>
              <AdminWorkspace
                travel={travelClient}
                apiClient={apiClient}
                initialTab={initialTab}
                initialApprovalSubTab={initialApprovalSubTab}
              />
            </BackOfficeShell>
          );
        })()}
        {activeSection === 'Đóng góp' && (
          authLoading ? <p role="status">{text('Đang kiểm tra đăng nhập...', 'Checking your account...')}</p> : !isAuthenticated ? (
            <AuthGate
              headingId="contribute-auth-title"
              visualHeadingId="contribute-auth-visual-title"
              eyebrow={text('ĐÓNG GÓP CỘNG ĐỒNG', 'COMMUNITY CONTRIBUTIONS')}
              title={text('Cùng chia sẻ những địa điểm đáng nhớ của Việt Nam.', 'Help share memorable places across Vietnam.')}
              description={text('Đăng nhập bằng tài khoản Cá nhân hoặc Doanh nghiệp đã xác thực KYC để gửi địa điểm mới, chỉnh sửa thông tin và theo dõi trạng thái duyệt.', 'Sign in with a Personal or KYC-verified Business account to submit new places, propose edits, and track moderation status.')}
              ctaLabel={text('Đăng nhập để đóng góp', 'Sign in to contribute')}
              note={text('Mọi đóng góp đều được liên kết với tài khoản của bạn để đảm bảo chất lượng.', 'Contributions are tied to your account for quality and attribution.')}
              onSignIn={() => handleNavigate('Tài khoản')}
              imageSrc="/images/editorial/hoi-an.webp"
              imageAlt={text('Đèn lồng vàng rực rỡ trên phố cổ Hội An lúc chiều tối.', 'Lantern-lit streets of Hoi An ancient town at dusk.')}
              locationLabel={text('Hội An · Việt Nam', 'Hoi An · Vietnam')}
              photoLabel={text('CỘNG ĐỒNG SMARTTRAVEL', 'SMARTTRAVEL COMMUNITY')}
              visualEyebrow={text('MỖI ĐÓNG GÓP ĐỀU GIÁ TRỊ', 'EVERY TIP MATTERS')}
              visualTitle={text('Giúp người đi sau khám phá trọn vẹn hơn.', 'Help fellow travelers discover better.')}
              visualSubtitle={text('Địa điểm cá nhân gửi được kiểm duyệt trước khi xuất bản; cơ sở KYC APPROVED có thể xuất bản trực tiếp.', 'Personal submissions are reviewed before publishing; approved KYC businesses can publish directly.')}
            />
          ) : (
            <ContributionsPanel travel={travelClient} />
          )
        )}
        </Suspense>
      </main>

      {/* Global Footer (hidden on Trip Workspace, Account Settings, and BackOffice routes) */}
      {!isTripWorkspace && !isAccountSettings && !isBackOffice && <AppFooter onNavigate={handleNavigate} />}
    </div>
  );
}

export default function App() {
  return (
    <AppPreferencesProvider>
      <AuthProvider>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </AuthProvider>
    </AppPreferencesProvider>
  );
}
