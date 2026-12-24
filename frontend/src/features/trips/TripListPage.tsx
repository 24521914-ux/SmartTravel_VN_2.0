import { useEffect, useMemo, useState } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import { Button, Card, Icon, Skeleton } from '../../shared/ui';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import { EmptyState, ErrorState, PageHeader, StatusBadge } from '../../shared/patterns';
import {
  classifyTrip,
  countInclusiveDays,
  formatDateRangeCompact,
  sortTripsForTab,
  todayInVietnam,
  type TripListTab,
} from './tripDateUtils';
import { useTripList } from './hooks/useTripList';
import { TripCreateDialog } from './TripCreateDialog';
import { TripSuggestionsSection, type TripSuggestionTemplate } from './TripSuggestionsSection';

const BADGE_STATUS_MAP: Record<string, string> = {
  ongoing: 'ACTIVE',
  planned: 'APPROVED',
  ended: 'ENDED',
  draft: 'DRAFT',
  completed: 'COMPLETED',
  cancelled: 'CANCELLED',
};

export interface TripListPageProps {
  travel: TravelClient;
  onOpenTrip: (tripId: string) => void;
  focusSuggestionsToken?: number;
}

export function TripListPage({
  travel,
  onOpenTrip,
  focusSuggestionsToken = 0,
}: TripListPageProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const { showToast } = useToast();
  const {
    trips,
    destinations,
    catalogLoaded,
    loading,
    error,
    reload,
    createTrip,
    createTripFromTemplate,
    pendingTemplate,
    clearPendingTemplate,
  } = useTripList(travel, locale);

  const today = todayInVietnam();
  const [activeTab, setActiveTab] = useState<TripListTab>('upcoming');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<TripSuggestionTemplate | null>(null);

  // Count per tab
  const counts = useMemo(() => {
    const out: Record<TripListTab, number> = { upcoming: 0, draft: 0, past: 0 };
    for (const trip of trips) out[classifyTrip(trip, today).tab] += 1;
    return out;
  }, [trips, today]);

  // Select first non-empty tab automatically when data loads
  useEffect(() => {
    if (loading || trips.length === 0) return;
    if (counts[activeTab] === 0) {
      if (counts.upcoming > 0) setActiveTab('upcoming');
      else if (counts.draft > 0) setActiveTab('draft');
      else if (counts.past > 0) setActiveTab('past');
    }
  }, [loading, trips.length]);

  // Open focused 1-date template dialog only after Catalog places finish loading.
  useEffect(() => {
    if (!pendingTemplate || !catalogLoaded) return;
    setSelectedTemplate(pendingTemplate);
    setCreateOpen(true);
    clearPendingTemplate();
  }, [pendingTemplate, catalogLoaded, clearPendingTemplate]);

  useEffect(() => {
    if (focusSuggestionsToken > 0 || window.location.hash === '#goi-y-lich-trinh') {
      const timer = window.setTimeout(() => {
        document.getElementById('goi-y-lich-trinh')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [focusSuggestionsToken]);

  const tabTrips = useMemo(
    () => sortTripsForTab(trips, activeTab, today),
    [trips, activeTab, today],
  );

  function handleStartFromTemplate(template: TripSuggestionTemplate) {
    setSelectedTemplate(template);
    setCreateOpen(true);
  }

  function openBlankCreate() {
    setSelectedTemplate(null);
    setCreateOpen(true);
  }

  async function handleCreateSubmit(payload: Parameters<typeof createTrip>[0]) {
    const created = await createTrip(payload);
    const createdId = String(created.trip_id ?? created.id ?? '');
    showToast(text('Đã tạo chuyến đi mới.', 'Trip created.'), 'success');
    if (createdId) onOpenTrip(createdId);
  }

  async function handleCreateFromTemplate(
    template: TripSuggestionTemplate,
    startDate: string,
    idempotencyKey: string,
  ) {
    const outcome = await createTripFromTemplate(template, startDate, idempotencyKey);
    const createdId = String(outcome.trip.trip_id ?? outcome.trip.id ?? '');
    if (outcome.skippedNames.length > 0 || outcome.addedCount < outcome.totalRequested) {
      const suffix = outcome.skippedNames.length > 0 ? `: ${outcome.skippedNames.join(', ')}` : '';
      showToast(
        text(
          `Đã thêm ${outcome.addedCount}/${outcome.totalRequested} địa điểm${suffix}`,
          `Added ${outcome.addedCount}/${outcome.totalRequested} places${suffix}`,
        ),
        'warning',
        { durationMs: 8000 },
      );
    } else {
      showToast(
        text(
          `Đã thêm ${outcome.addedCount}/${outcome.totalRequested} địa điểm.`,
          `Added ${outcome.addedCount}/${outcome.totalRequested} places.`,
        ),
        'success',
      );
    }
    if (createdId) onOpenTrip(createdId);
  }

  const renderTripCard = (trip: Resource) => {
    const id = String(trip.trip_id ?? trip.id ?? '');
    const cls = classifyTrip(trip, today);
    const daysCount = countInclusiveDays(String(trip.start_date ?? ''), String(trip.end_date ?? ''));
    const budget = trip.budget == null ? null : Number(trip.budget);
    return (
      <Card
        key={id}
        data-testid="trip-list-card"
        data-trip-id={id}
        className="flex flex-col gap-3 p-5 transition-shadow duration-200 hover:shadow-[var(--shadow-dropdown)]"
      >
        <div className="flex flex-col items-start gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge
              status={BADGE_STATUS_MAP[cls.badgeKey] ?? 'INFO'}
              label={locale === 'en' ? cls.labelEn : cls.labelVi}
            />
            {cls.pastDue && (
              <StatusBadge status="FAILED" label={text('Đã quá ngày', 'Past due')} />
            )}
          </div>
          <h3 className="m-0 text-[20px] leading-[28px] font-semibold text-[var(--color-heading)]">
            {String(trip.name ?? text('Chuyến đi chưa đặt tên', 'Untitled trip'))}
          </h3>
        </div>

        <div className="flex flex-col gap-2 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
          <span className="inline-flex items-center gap-2">
            <Icon name="calendar" size={16} />
            {formatDateRangeCompact(trip.start_date, trip.end_date, locale)}
            {daysCount !== null && ` · ${text(`${daysCount} ngày`, `${daysCount} days`)}`}
          </span>
          {budget !== null && Number.isFinite(budget) && budget > 0 && (
            <span className="tabular-nums">
              {text('Ngân sách', 'Budget')} {formatCurrency(budget, String(trip.currency ?? 'VND'))}
            </span>
          )}
        </div>

        <div className="mt-auto pt-2">
          <Button variant="secondary" size="sm" onClick={() => onOpenTrip(id)}>
            <span>{text('Mở lịch trình', 'Open itinerary')}</span>
            <Icon name="arrow" size={15} />
          </Button>
        </div>
      </Card>
    );
  };

  const suggestionsBlock = (
    <TripSuggestionsSection
      isAuthenticated
      isEmptyTrips={!loading && trips.length === 0}
      onStartPlan={handleStartFromTemplate}
    />
  );

  return (
    <div data-ui-v2 className="st-container flex flex-col gap-6 py-8 lg:py-10">
      <PageHeader
        title={text('Chuyến đi', 'Trips')}
        description={text(
          'Quản lý lịch trình đã lưu theo trạng thái hoặc bắt đầu từ mẫu tham khảo.',
          'Manage your saved itineraries by status or start from a sample template.',
        )}
        action={
          <Button variant="primary" data-testid="trip-create-cta" onClick={openBlankCreate}>
            <Icon name="plus" size={16} />
            <span>{text('Tạo chuyến đi', 'Create trip')}</span>
          </Button>
        }
      />

      {!loading && trips.length === 0 && !error && suggestionsBlock}

      {error ? (
        <ErrorState
          title={text('Chưa tải được danh sách chuyến đi', 'Could not load trips')}
          message={error}
          onRetry={() => void reload()}
        />
      ) : loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-40 rounded-[20px]" />
          <Skeleton className="h-40 rounded-[20px]" />
          <Skeleton className="h-40 rounded-[20px]" />
        </div>
      ) : trips.length === 0 ? (
        <EmptyState
          title={text('Bạn chưa có chuyến đi nào', 'No trips yet')}
          description={text(
            'Tạo chuyến đi mới hoặc chọn một mẫu tham khảo bên trên để bắt đầu.',
            'Create a new trip or pick a sample template above to get started.',
          )}
        />
      ) : (
        <Tabs value={activeTab} onValueChange={v => setActiveTab(v as TripListTab)}>
          <TabsList aria-label={text('Nhóm chuyến đi', 'Trip status groups')}>
            <TabsTrigger value="upcoming" data-testid="trip-tab-upcoming">
              {text('Sắp tới', 'Upcoming')} ({counts.upcoming})
            </TabsTrigger>
            <TabsTrigger value="draft" data-testid="trip-tab-draft">
              {text('Nháp', 'Drafts')} ({counts.draft})
            </TabsTrigger>
            <TabsTrigger value="past" data-testid="trip-tab-past">
              {text('Đã qua', 'Past')} ({counts.past})
            </TabsTrigger>
          </TabsList>

          <TabsContent value={activeTab} className="pt-4">
            {tabTrips.length === 0 ? (
              <EmptyState
                title={text('Chưa có chuyến đi trong mục này', 'No trips in this tab')}
                description={text(
                  'Chuyển sang tab khác hoặc tạo chuyến đi mới.',
                  'Switch to another tab or create a new trip.',
                )}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {tabTrips.map(renderTripCard)}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      {(trips.length > 0 || error) && suggestionsBlock}

      <TripCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        destinations={destinations}
        template={selectedTemplate}
        onSubmit={handleCreateSubmit}
        onSubmitTemplate={handleCreateFromTemplate}
      />
    </div>
  );
}
