import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Resource, TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import { Button, Card, FormField, Icon, Input, Skeleton } from '../../shared/ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../shared/ui/DropdownMenu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../shared/ui/Sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import { ConfirmDialog, EmptyState, ErrorState, StatusBadge } from '../../shared/patterns';
import { cn } from '../../shared/lib/cn';
import {
  classifyTrip,
  formatDateRangeCompact,
  formatDayEyebrowDate,
  formatDurationShort,
  formatShortDayPillDate,
  countInclusiveDays,
  todayInVietnam,
  type TripWarningCode,
} from './tripDateUtils';
import { useTripWorkspace } from './hooks/useTripWorkspace';
import { TripMap, placeName, rowId, snapshot } from './TripMap';
import { placeImageCandidates } from '../places/media';
import { TripOverviewPanel } from './TripOverviewPanel';
import { TripDestinations } from './TripDestinations';
import { IntercityTransfers } from './IntercityTransfers';
import { TripStopSheet } from './TripStopSheet';
import { TripAddPlaceSheet } from './TripAddPlaceSheet';
import { TripSettingsSheet } from './TripSettingsSheet';

const BADGE_STATUS_MAP: Record<string, string> = {
  ongoing: 'ACTIVE',
  planned: 'APPROVED',
  ended: 'ENDED',
  draft: 'DRAFT',
  completed: 'COMPLETED',
  cancelled: 'CANCELLED',
};

type ActiveSheet =
  | null
  | { kind: 'stop'; itemId: string }
  | { kind: 'add-place' }
  | { kind: 'settings' };

export interface TripWorkspacePageProps {
  travel: TravelClient;
  tripId: string;
  initialDayId?: string | null;
  suggestedPlace?: Resource | null;
  onBackToTrips: () => void;
  onDayUrlSync?: (dayId: string | null) => void;
}

interface SortableStopProps {
  item: Resource;
  index: number;
  total: number;
  selected: boolean;
  highlighted: boolean;
  disabled: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onMove: (from: number, to: number, dir: 'up' | 'down') => void;
  registerBtnRef: (itemId: string, dir: 'up' | 'down', el: HTMLButtonElement | null) => void;
}

function SortableStopRow({
  item,
  index,
  total,
  selected,
  highlighted,
  disabled,
  onSelect,
  onEdit,
  onMove,
  registerBtnRef,
}: SortableStopProps) {
  const { locale, text } = useAppPreferences();
  const id = rowId(item);
  const name = placeName(item);
  const locked = Boolean(item.locked);
  const durationLabel = formatDurationShort(item.duration_minutes, locale);
  const place = snapshot(item);
  const address = typeof place.address === 'string' ? place.address : '';
  const images = placeImageCandidates(place);
  const [imageIndex, setImageIndex] = useState(0);
  const image = images[imageIndex];

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: disabled || locked,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? 'transform 150ms ease',
  };

  const canUp = index > 0 && !locked && !disabled;
  const canDown = index < total - 1 && !locked && !disabled;

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid="trip-timeline-item"
      data-item-id={id}
      onClick={onSelect}
      className={cn(
        'flex items-center gap-2 rounded-[16px] border px-2.5 py-2.5 sm:gap-3 sm:px-3 transition-colors duration-500 motion-reduce:transition-none',
        isDragging && 'opacity-40',
        highlighted
          ? 'border-[var(--color-link)] bg-[var(--selection-bg)]'
          : selected
            ? 'border-[var(--color-link)] bg-[var(--selection-bg)] shadow-[inset_0_0_0_1px_var(--color-link)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface)]',
      )}
    >
      <Button
        variant="subtle"
        size="sm"
        pressGlass={false}
        aria-label={text(`Kéo sắp xếp ${name}`, `Drag to reorder ${name}`)}
        disabled={disabled || locked}
        className={cn(
          'h-9 min-h-9 w-7 shrink-0 rounded-[8px] px-0 text-[var(--color-text-secondary)]',
          locked || disabled ? 'cursor-not-allowed opacity-40' : 'cursor-grab active:cursor-grabbing',
        )}
        {...attributes}
        {...listeners}
      >
        <Icon name="dotsSixVertical" size={16} />
      </Button>

      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-navy)] text-[13px] font-bold tabular-nums text-[var(--footer-fg)] dark:bg-[var(--color-link)] dark:text-[var(--brand-navy)]"
      >
        {index + 1}
      </span>

      <span
        aria-hidden="true"
        className="hidden h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] sm:flex"
      >
        {image ? (
          <img
            src={image}
            alt=""
            width="56"
            height="56"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            onError={() => setImageIndex(i => i + 1)}
          />
        ) : (
          <Icon name="compass" size={22} weight="light" />
        )}
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          <strong className="truncate text-[14px] leading-[20px] font-semibold text-[var(--color-heading)]">
            {name}
          </strong>
          {locked && (
            <span aria-label={text('Đã khóa', 'Locked')} className="inline-flex shrink-0">
              <Icon
                name="lock"
                size={13}
                className="text-[var(--status-warning-fg)]"
              />
            </span>
          )}
        </div>
        {address && (
          <span className="truncate text-[13px] leading-[18px] text-[var(--color-text-secondary)]">{address}</span>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-text-secondary)] empty:hidden">
          {durationLabel && (
            <span className="inline-flex items-center gap-1 xl:hidden">
              <Icon name="clock" size={12} />
              {durationLabel}
            </span>
          )}
          {typeof item.note === 'string' && item.note.trim() && (
            <span className="truncate max-w-[200px]">{item.note}</span>
          )}
        </div>
      </div>

      {durationLabel && (
        <span className="hidden shrink-0 items-center gap-1.5 text-[14px] leading-[20px] font-medium text-[var(--color-text-primary)] xl:inline-flex">
          <Icon name="clock" size={15} className="text-[var(--color-text-secondary)]" />
          {durationLabel}
        </span>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          ref={el => registerBtnRef(id, 'up', el)}
          variant="subtle"
          size="sm"
          className="min-h-9 w-9 p-0"
          disabled={!canUp}
          aria-label={text(`Đưa ${name} lên`, `Move ${name} up`)}
          onClick={e => {
            e.stopPropagation();
            onMove(index, index - 1, 'up');
          }}
        >
          <Icon name="arrowUp" size={15} />
        </Button>
        <Button
          ref={el => registerBtnRef(id, 'down', el)}
          variant="subtle"
          size="sm"
          className="min-h-9 w-9 p-0"
          disabled={!canDown}
          aria-label={text(`Đưa ${name} xuống`, `Move ${name} down`)}
          onClick={e => {
            e.stopPropagation();
            onMove(index, index + 1, 'down');
          }}
        >
          <Icon name="arrowDown" size={15} />
        </Button>
        <Button
          variant="subtle"
          size="sm"
          className="min-h-9 w-9 p-0"
          aria-label={text(`Chi tiết ${name}`, `Edit ${name}`)}
          onClick={e => {
            e.stopPropagation();
            onSelect();
            onEdit();
          }}
        >
          <Icon name="edit" size={14} />
        </Button>
      </div>
    </div>
  );
}

export function TripWorkspacePage({
  travel,
  tripId,
  initialDayId,
  suggestedPlace,
  onBackToTrips,
  onDayUrlSync,
}: TripWorkspacePageProps) {
  const { locale, text, formatCurrency } = useAppPreferences();
  const { showToast } = useToast();

  const ws = useTripWorkspace(travel, tripId, initialDayId, locale, onDayUrlSync);
  const [workspaceTab, setWorkspaceTab] = useState<'itinerary' | 'overview'>('itinerary');
  const [mobileView, setMobileView] = useState<'itinerary' | 'map'>('itinerary');
  const [mapExpanded, setMapExpanded] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(true);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const [addDayOpen, setAddDayOpen] = useState(false);
  const [newDayDate, setNewDayDate] = useState('');
  const [editDayOpen, setEditDayOpen] = useState(false);
  const [editDayDate, setEditDayDate] = useState('');
  const [confirmDeleteDay, setConfirmDeleteDay] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);

  const moveBtnRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const pendingFocusRef = useRef<{ itemId: string; dir: 'up' | 'down' } | null>(null);
  const registerBtnRef = useCallback((id: string, dir: 'up' | 'down', el: HTMLButtonElement | null) => {
    moveBtnRefs.current.set(`${id}:${dir}`, el);
  }, []);

  // Restore focus to moved stop's Up/Down button once save completes and buttons re-enable
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target || ws.disabled) return;
    pendingFocusRef.current = null;
    requestAnimationFrame(() => {
      const nextBtn = moveBtnRefs.current.get(`${target.itemId}:${target.dir}`);
      const fallbackDir = target.dir === 'up' ? 'down' : 'up';
      const fallbackBtn = moveBtnRefs.current.get(`${target.itemId}:${fallbackDir}`);
      if (nextBtn && !nextBtn.disabled) nextBtn.focus();
      else if (fallbackBtn && !fallbackBtn.disabled) fallbackBtn.focus();
    });
  }, [ws.disabled, ws.items]);

  // Auto-open Add Place sheet if arriving from Explore with suggestedPlace
  useEffect(() => {
    if (suggestedPlace && ws.trip && !ws.loading) {
      setActiveSheet({ kind: 'add-place' });
    }
  }, [suggestedPlace, ws.trip?.trip_id, ws.loading]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleMoveButton(from: number, to: number, dir: 'up' | 'down') {
    const moved = ws.items[from];
    if (!moved) return;
    const movedId = rowId(moved);
    pendingFocusRef.current = { itemId: movedId, dir };
    ws.reorder(from, to);
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id));
  }

  function handleDragCancel(_event: DragCancelEvent) {
    setActiveDragId(null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = ws.items.findIndex(i => rowId(i) === String(active.id));
    const to = ws.items.findIndex(i => rowId(i) === String(over.id));
    if (from >= 0 && to >= 0) ws.reorder(from, to);
  }

  const warningText = (code: TripWarningCode) => {
    const map: Record<TripWarningCode, string> = {
      BUDGET_EXCEEDED: text(
        'Tổng chi phí dự kiến đang vượt ngân sách cả chuyến.',
        'Estimated total exceeds your trip budget.',
      ),
      PRICE_UNKNOWN: text(
        'Một số địa điểm chưa có giá nên tổng ước tính chưa đầy đủ.',
        'Some stops have unknown prices, so totals are incomplete.',
      ),
      PLACE_UNAVAILABLE: text(
        'Có địa điểm trong lịch trình hiện không còn khả dụng trên Catalog.',
        'One or more stops are no longer available in Catalog.',
      ),
      DESTINATION_UNAVAILABLE: text(
        'Có điểm đến của chuyến đi hiện không còn khả dụng.',
        'One or more trip destinations are currently unavailable.',
      ),
    };
    return map[code];
  };

  const activeDayIndex = ws.days.findIndex(d => rowId(d) === ws.dayId);
  const activeItemForSheet =
    activeSheet?.kind === 'stop'
      ? ws.items.find(i => rowId(i) === activeSheet.itemId) ?? null
      : null;
  const draggedItem = useMemo(
    () => (activeDragId ? ws.items.find(i => rowId(i) === activeDragId) ?? null : null),
    [activeDragId, ws.items],
  );

  const syncLabel = (() => {
    if (ws.sync === 'saving') return text('Đang lưu…', 'Saving…');
    if (ws.sync === 'editing') return text('Chưa lưu', 'Unsaved');
    if (ws.sync === 'failed') return text('Lỗi lưu', 'Save failed');
    if (ws.sync === 'conflict') return text('Xung đột', 'Conflict');
    return text('Đã lưu', 'Saved');
  })();

  if (ws.loading && !ws.trip) {
    return (
      <div data-ui-v2 className="flex w-full flex-col gap-4 px-4 py-6 lg:px-6">
        <Skeleton className="h-12 w-full rounded-[14px]" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr_420px]">
          <Skeleton className="h-64 rounded-[16px]" />
          <Skeleton className="h-96 rounded-[16px]" />
          <Skeleton className="h-96 rounded-[16px]" />
        </div>
      </div>
    );
  }

  if (ws.loadErrorKind !== 'none' || !ws.trip) {
    return (
      <div data-ui-v2 className="mx-auto flex w-full max-w-[820px] flex-col gap-4 px-4 py-12">
        {ws.loadErrorKind === 'not-found' ? (
          <EmptyState
            title={text('Không tìm thấy chuyến đi', 'Trip not found')}
            description={text(
              'Chuyến đi này có thể đã bị xóa hoặc đường dẫn không hợp lệ.',
              'This trip may have been deleted or the link is invalid.',
            )}
            action={
              <Button variant="primary" onClick={onBackToTrips}>
                <Icon name="arrowLeft" size={16} />
                <span>{text('Về danh sách chuyến đi', 'Back to trips')}</span>
              </Button>
            }
          />
        ) : (
          <ErrorState
            title={
              ws.loadErrorKind === 'forbidden'
                ? text('Bạn không có quyền xem chuyến đi này', 'Access denied')
                : text('Chưa tải được chuyến đi', 'Could not load trip')
            }
            message={ws.loadErrorMsg}
            onRetry={() => void ws.reloadWorkspace()}
          />
        )}
        <div className="flex justify-center">
          <Button variant="outline" onClick={onBackToTrips}>
            <Icon name="arrowLeft" size={16} />
            <span>{text('Chuyến đi', 'Trips')}</span>
          </Button>
        </div>
      </div>
    );
  }

  const trip = ws.trip;
  const cls = classifyTrip(trip, todayInVietnam());
  const sheetTitle =
    activeSheet?.kind === 'stop'
      ? text('Chỉnh sửa điểm dừng', 'Edit stop')
      : activeSheet?.kind === 'add-place'
        ? text('Thêm địa điểm', 'Add place')
        : activeSheet?.kind === 'settings'
          ? text('Cài đặt chuyến đi', 'Trip settings')
          : '';

  const tripDays = countInclusiveDays(String(trip.start_date ?? ''), String(trip.end_date ?? ''));
  const tripBudget = trip.budget == null ? null : Number(trip.budget);

  return (
    <div data-ui-v2 className="flex min-h-[calc(100dvh-64px)] w-full flex-col bg-[var(--color-background)] lg:h-[calc(100dvh-80px)] lg:min-h-[560px] lg:overflow-hidden">
      {/* Live region for keyboard/DnD reorder announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {ws.liveAnnouncement}
      </div>

      {/* Level 1 — Single-row compact Trip Header */}
      <div className="bg-[var(--color-surface)] px-3 py-2 sm:px-5 lg:px-6">
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="subtle"
              size="sm"
              className="shrink-0 px-2"
              onClick={onBackToTrips}
              aria-label={text('Quay lại danh sách chuyến đi', 'Back to trips list')}
            >
              <Icon name="arrowLeft" size={16} />
              <span className="hidden sm:inline">{text('Chuyến đi', 'Trips')}</span>
            </Button>
            <div className="flex min-w-0 items-center gap-3">
                <h1 className="m-0 truncate text-[16px] leading-[22px] font-bold text-[var(--color-heading)] sm:text-[20px] sm:leading-[28px]">
                  {String(trip.name ?? '')}
                </h1>
                <span className="hidden shrink-0 text-[14px] leading-[20px] tabular-nums text-[var(--color-text-secondary)] md:inline">
                  {formatDateRangeCompact(trip.start_date, trip.end_date, locale)}
                  {tripDays !== null && ` · ${text(`${tripDays} ngày`, `${tripDays} days`)}`}
                </span>
                <StatusBadge
                  status={BADGE_STATUS_MAP[cls.badgeKey] ?? 'INFO'}
                  label={locale === 'en' ? cls.labelEn : cls.labelVi}
                  className="hidden sm:inline-flex"
                />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              data-testid="trip-save-status"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[14px] leading-[20px] font-semibold',
                ws.sync === 'conflict' || ws.sync === 'failed'
                  ? 'bg-[var(--status-error-bg)] text-[var(--status-error-fg)]'
                  : ws.sync === 'editing' || ws.sync === 'saving'
                    ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
                    : 'text-[var(--status-success-fg)]',
              )}
            >
              {(ws.sync === 'idle' || ws.sync === 'saved') && <Icon name="check" size={15} />}
              {syncLabel}
            </span>

            {ws.sync === 'failed' && (
              <Button variant="outline" size="sm" onClick={ws.retryFailed}>
                {text('Thử lưu lại', 'Retry save')}
              </Button>
            )}
            {ws.sync === 'conflict' && (
              <Button variant="outline" size="sm" onClick={() => void ws.reloadConflict()}>
                {text('Tải phiên bản mới', 'Load latest')}
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="subtle"
                  size="icon"
                  aria-label={text('Tùy chọn chuyến đi', 'Trip options')}
                  data-testid="trip-options-menu"
                >
                  <Icon name="dotsThree" size={18} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setActiveSheet({ kind: 'settings' })}>
                  <Icon name="filter" size={16} />
                  <span>{text('Cài đặt chuyến đi', 'Trip settings')}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onSelect={() => setConfirmDeleteTrip(true)}
                >
                  <Icon name="trash" size={16} />
                  <span>{text('Xóa chuyến đi', 'Delete trip')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Inline sync / notice banners */}
      {(ws.error || ws.notice) && (
        <div className="flex w-full flex-col gap-1.5 bg-[var(--color-surface)] px-3 pt-2 sm:px-5 lg:px-6">
          {ws.error && (
            <p role="alert" className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-error-fg)]">
              {ws.error}
            </p>
          )}
          {ws.notice && (
            <p role="status" className="m-0 rounded-[12px] bg-[var(--status-warning-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-warning-fg)]">
              {ws.notice}
            </p>
          )}
        </div>
      )}

      {/* Level 2 — Trip Tabs: Lịch trình | Tổng quan */}
      <Tabs
        value={workspaceTab}
        onValueChange={v => setWorkspaceTab(v as 'itinerary' | 'overview')}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 sm:px-5 lg:px-6">
          <div className="flex w-full items-center justify-between gap-2">
            <TabsList className="border-b-0" aria-label={text('Chế độ xem chuyến đi', 'Trip views')}>
              <TabsTrigger value="itinerary" className="min-h-10 px-3 py-2" data-testid="trip-tab-itinerary">
                {text('Lịch trình', 'Itinerary')}
              </TabsTrigger>
              <TabsTrigger value="overview" className="min-h-10 px-3 py-2" data-testid="trip-tab-overview">
                {text('Tổng quan', 'Overview')}
              </TabsTrigger>
            </TabsList>

            {/* Mobile Lịch trình | Bản đồ toggle inside Itinerary tab */}
            {workspaceTab === 'itinerary' && (
              <div className="flex items-center gap-1 lg:hidden" role="group" aria-label={text('Chuyển góc nhìn', 'Switch view')}>
                <Button
                  variant={mobileView === 'itinerary' ? 'secondary' : 'subtle'}
                  size="sm"
                  className="min-h-8 px-2.5 text-[12px]"
                  onClick={() => setMobileView('itinerary')}
                >
                  {text('Lịch trình', 'List')}
                </Button>
                <Button
                  variant={mobileView === 'map' ? 'secondary' : 'subtle'}
                  size="sm"
                  className="min-h-8 px-2.5 text-[12px]"
                  onClick={() => setMobileView('map')}
                >
                  {text('Bản đồ', 'Map')}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Tab 1: Itinerary (3-col Desktop / 1-col Mobile) */}
        <TabsContent value="itinerary" className="mt-0 min-h-0 flex-1 pt-0">
          <div
            className={cn(
              'grid w-full grid-cols-1 gap-3 px-3 pb-24 pt-2 sm:px-5 lg:h-full lg:grid-rows-[minmax(0,1fr)] lg:gap-0 lg:p-0',
              mapExpanded
                ? 'lg:grid-cols-[200px_minmax(0,0.8fr)_minmax(0,1.4fr)]'
                : 'lg:grid-cols-[200px_minmax(0,1fr)_minmax(340px,33%)]',
            )}
          >
            {/* Level 3 — Day sidebar (Desktop) / compact pill strip (Mobile) */}
            <aside aria-label={text('Danh sách ngày', 'Trip days')} className="min-w-0 lg:overflow-y-auto lg:border-r lg:border-[var(--color-border)] lg:bg-[var(--color-surface)] lg:p-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible lg:pb-0">
                {ws.days.map((d, idx) => {
                  const id = rowId(d);
                  const active = id === ws.dayId;
                  const cached = ws.daySummaries[id];
                  const stopCount = active ? ws.items.length : cached?.status === 'loaded' ? cached.items.length : null;
                  const dateLabel = formatShortDayPillDate(d.date, locale);
                  return (
                    <Button
                      key={id}
                      variant={active ? 'secondary' : 'subtle'}
                      size="sm"
                      onClick={() => void ws.chooseDay(d)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'shrink-0 flex-col items-start gap-0 px-3 py-1.5 text-left lg:min-h-14 lg:w-full lg:justify-center',
                        active && 'border-transparent',
                      )}
                    >
                      <span>{text(`Ngày ${idx + 1}`, `Day ${idx + 1}`)}</span>
                      <span className={cn('text-[12px] leading-[18px] font-normal tabular-nums', !active && 'text-[var(--color-text-secondary)]')}>
                        {dateLabel}
                        {stopCount !== null && (
                          <span className="hidden lg:inline"> · {text(`${stopCount} điểm`, `${stopCount} stops`)}</span>
                        )}
                      </span>
                    </Button>
                  );
                })}
                <Button
                  variant="subtle"
                  size="sm"
                  className="shrink-0 text-[var(--color-link)] lg:mt-1 lg:w-full lg:justify-start"
                  disabled={ws.disabled || ws.daysStatus !== 'ready'}
                  onClick={() => {
                    setNewDayDate(ws.missingDates[0] ?? String(trip.start_date ?? ''));
                    setAddDayOpen(true);
                  }}
                >
                  <Icon name="plus" size={14} />
                  <span>{text('Ngày', 'Day')}</span>
                </Button>
              </div>
            </aside>

            {/* Level 4 — Stop Timeline (Center column) */}
            <section
              aria-label={text('Lịch trình trong ngày', 'Daily itinerary')}
              className={cn(
                'flex min-w-0 flex-col gap-3 lg:overflow-y-auto lg:px-6 lg:py-5',
                mobileView === 'map' && 'hidden lg:flex',
              )}
            >
              {ws.activeDay ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="m-0 text-[18px] leading-[26px] font-semibold text-[var(--color-heading)] sm:text-[20px] sm:leading-[28px]">
                      {formatDayEyebrowDate(ws.activeDay.date, locale)}
                      {' · '}
                      {text(`${ws.items.length} điểm`, `${ws.items.length} stops`)}
                    </h2>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="subtle"
                          size="sm"
                          className="min-h-8 px-2"
                          aria-label={text('Tùy chọn ngày', 'Day options')}
                        >
                          <Icon name="dotsThree" size={16} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            setEditDayDate(String(ws.activeDay?.date ?? ''));
                            setEditDayOpen(true);
                          }}
                        >
                          <Icon name="calendar" size={15} />
                          <span>{text('Đổi ngày tham quan', 'Change day date')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          destructive
                          onSelect={() => setConfirmDeleteDay(true)}
                        >
                          <Icon name="trash" size={15} />
                          <span>{text('Xóa ngày này', 'Delete this day')}</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {ws.items.length === 0 ? (
                    <EmptyState
                      title={text('Ngày này chưa có điểm dừng', 'No stops on this day')}
                      description={text(
                        'Nhấn “Thêm địa điểm” để chọn điểm từ Catalog.',
                        'Click “Add place” to add stops from Catalog.',
                      )}
                    />
                  ) : (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragStart={handleDragStart}
                      onDragCancel={handleDragCancel}
                      onDragEnd={handleDragEnd}
                    >
                      <SortableContext
                        items={ws.items.map(rowId)}
                        strategy={verticalListSortingStrategy}
                      >
                        <div className="flex flex-col gap-2">
                          {ws.items.map((item, idx) => {
                            const id = rowId(item);
                            const nextItem = ws.items[idx + 1];
                            const leg = nextItem
                              ? ws.legs.find(
                                  l =>
                                    String(l.from_item_id) === id &&
                                    String(l.to_item_id) === rowId(nextItem),
                                )
                              : undefined;
                            return (
                              <div key={id} className="flex flex-col gap-2">
                                <SortableStopRow
                                  item={item}
                                  index={idx}
                                  total={ws.items.length}
                                  selected={ws.selectedItemId === id}
                                  highlighted={ws.lastMovedItemId === id}
                                  disabled={ws.disabled}
                                  onSelect={() => ws.setSelectedItemId(id)}
                                  onEdit={() => setActiveSheet({ kind: 'stop', itemId: id })}
                                  onMove={handleMoveButton}
                                  registerBtnRef={registerBtnRef}
                                />
                                {nextItem && leg && (
                                  <div
                                    data-testid="travel-leg"
                                    data-leg-id={rowId(leg)}
                                    className="ml-8 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-[var(--color-border-control)] py-1 pl-3 text-[12px] text-[var(--color-text-secondary)]"
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <Icon name="route" size={13} />
                                      {leg.distance_m != null
                                        ? `${(Number(leg.distance_m) / 1000).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 })} km`
                                        : text('Chưa rõ khoảng cách', 'Distance pending')}
                                      {(!leg.geometry || Boolean(leg.fallback)) && (
                                        <span>({text('đường chim bay', 'straight-line')})</span>
                                      )}
                                      {leg.status === 'PENDING' && (
                                        <span>· {text('Đang tính…', 'Calculating…')}</span>
                                      )}
                                    </span>
                                    <Select
                                      value={String(leg.mode ?? 'DRIVE')}
                                      onValueChange={val => void ws.updateLegMode(rowId(leg), val)}
                                      disabled={ws.disabled}
                                    >
                                      <SelectTrigger
                                        className="min-h-9 w-auto border-transparent bg-transparent px-2 py-1 text-[13px] leading-[18px]"
                                        aria-label={text('Phương tiện di chuyển', 'Travel mode')}
                                      >
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="DRIVE">{text('Ô tô', 'Drive')}</SelectItem>
                                        <SelectItem value="WALK">{text('Đi bộ', 'Walk')}</SelectItem>
                                        <SelectItem value="BICYCLE">{text('Xe đạp', 'Bicycle')}</SelectItem>
                                        <SelectItem value="SELF_MANAGED">{text('Tự túc', 'Self-managed')}</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </SortableContext>

                      <DragOverlay dropAnimation={{ duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
                        {draggedItem ? (
                          <div className="z-[var(--z-popover)] scale-[1.02] cursor-grabbing rounded-[14px] border border-[var(--color-link)] bg-[var(--color-surface-elevated)] px-3 py-2.5 shadow-[var(--shadow-dropdown)]">
                            <strong className="text-[14px] font-semibold text-[var(--color-heading)]">
                              {placeName(draggedItem)}
                            </strong>
                          </div>
                        ) : null}
                      </DragOverlay>
                    </DndContext>
                  )}

                  {/* Exactly 1 [+ Thêm địa điểm] button: end of list on desktop, sticky bottom on mobile */}
                  <div className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-[var(--color-border)] bg-[var(--color-surface)] p-3 lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:pt-2">
                    <Button
                      variant="primary"
                      className="w-full lg:w-auto"
                      data-testid="trip-add-place-cta"
                      disabled={ws.disabled}
                      onClick={() => setActiveSheet({ kind: 'add-place' })}
                    >
                      <Icon name="plus" size={16} />
                      <span>{text('Thêm địa điểm', 'Add place')}</span>
                    </Button>
                  </div>
                </>
              ) : (
                <Card className="flex flex-col items-center gap-3 p-6 text-center">
                  <Icon name="calendar" size={32} className="text-[var(--color-text-secondary)]" />
                  <h2 className="m-0 text-[18px] font-bold text-[var(--color-heading)]">
                    {text('Chưa có ngày tham quan nào', 'No itinerary days yet')}
                  </h2>
                  <p className="m-0 max-w-[44ch] text-[14px] text-[var(--color-text-secondary)]">
                    {text(
                      'Tạo ngày đầu tiên hoặc mở tab Tổng quan để khởi tạo toàn bộ các ngày.',
                      'Create your first day or open Overview to initialize all trip days.',
                    )}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      variant="primary"
                      disabled={ws.disabled || ws.daysStatus !== 'ready'}
                      onClick={() => ws.createSingleDate(String(trip.start_date ?? ''), true)}
                    >
                      <Icon name="plus" size={16} />
                      <span>{text('Tạo ngày đầu tiên', 'Create first day')}</span>
                    </Button>
                    {ws.missingDates.length > 1 && (
                      <Button
                        variant="outline"
                        disabled={ws.disabled || ws.daysStatus !== 'ready'}
                        onClick={() => void ws.createMissingDays()}
                      >
                        {text(`Khởi tạo ${ws.missingDates.length} ngày`, `Initialize ${ws.missingDates.length} days`)}
                      </Button>
                    )}
                  </div>
                </Card>
              )}
            </section>

            {/* Right column: Sticky TripMap (Desktop) / Map tab (Mobile) */}
            <aside
              aria-label={text('Bản đồ lịch trình', 'Itinerary map')}
              className={cn(
                'h-[calc(100dvh-240px)] min-h-[380px] min-w-0 lg:h-full lg:min-h-0',
                mobileView === 'itinerary' && 'hidden lg:block',
              )}
            >
              <TripMap
                items={ws.items}
                legs={ws.legs}
                selected={ws.selectedItemId}
                onSelect={ws.setSelectedItemId}
                dayNumber={activeDayIndex >= 0 ? activeDayIndex + 1 : 1}
                visible={workspaceTab === 'itinerary' && (mobileView === 'map' || typeof window === 'undefined' || window.innerWidth >= 1024)}
                layoutKey={`${ws.dayId}-${mapExpanded}-${mobileView}`}
                expanded={mapExpanded}
                onToggleExpand={() => setMapExpanded(v => !v)}
              />
            </aside>
          </div>
        </TabsContent>

        {/* Tab 2: Overview (whole-trip budget, X-Trip-Warnings, days overview, destinations, transfers) */}
        <TabsContent value="overview" className="mt-0 min-h-0 flex-1 pt-0 lg:overflow-y-auto">
          <div className="st-container flex flex-col gap-5 py-6">
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <p className="m-0 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-secondary)]">
                  {text('Ngân sách cả chuyến', 'Total trip budget')}
                </p>
                <p className="m-0 mt-1 text-[24px] leading-[32px] font-bold tabular-nums text-[var(--color-heading)]">
                  {tripBudget !== null && Number.isFinite(tripBudget) && tripBudget > 0
                    ? formatCurrency(tripBudget, String(trip.currency ?? 'VND'))
                    : text('Chưa đặt ngân sách', 'No budget set')}
                </p>
              </div>
            </Card>

            {ws.tripWarnings.length > 0 && (
              <div
                data-testid="trip-warnings-banner"
                role="status"
                className="flex flex-col gap-1.5 rounded-[14px] border border-[var(--status-warning-fg)]/25 bg-[var(--status-warning-bg)] px-4 py-3 text-[13px] font-medium text-[var(--status-warning-fg)]"
              >
                {ws.tripWarnings.map(code => (
                  <p key={code} className="m-0 flex items-center gap-2">
                    <Icon name="warning" size={15} className="shrink-0" />
                    <span>{warningText(code)}</span>
                  </p>
                ))}
              </div>
            )}

            <TripOverviewPanel
              trip={trip}
              days={ws.days}
              daysStatus={ws.daysStatus}
              expectedDates={ws.expectedDates}
              missingDates={ws.missingDates}
              activeDayId={ws.dayId}
              activeDayItems={ws.items}
              daySummaries={ws.daySummaries}
              expanded={overviewExpanded}
              disabled={ws.disabled}
              batchState={ws.batchState}
              onToggleExpanded={() => setOverviewExpanded(v => !v)}
              onInitializeMissingDays={() => void ws.createMissingDays()}
              onCreateSingleDate={iso => ws.createSingleDate(iso, true)}
              onSelectDay={day => {
                void ws.chooseDay(day);
                setWorkspaceTab('itinerary');
              }}
              onRetryDaySummary={day => void ws.fetchSingleDaySummary(day, true)}
            />

            <TripDestinations
              travel={travel}
              trip={trip}
              busy={ws.disabled}
              onChanged={async () => {
                await ws.refreshTrip(tripId);
              }}
            />

            <IntercityTransfers
              travel={travel}
              trip={trip}
              disabled={ws.disabled}
              mutate={ws.mutate}
            />
          </div>
        </TabsContent>
      </Tabs>

      {/* Single Mutually Exclusive Right Sheet (swaps content in place) */}
      <Sheet open={Boolean(activeSheet)} onOpenChange={open => { if (!open) setActiveSheet(null); }}>
        <SheetContent side="right" closeLabel={text('Đóng ngăn', 'Close panel')} className="flex flex-col gap-4 overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{sheetTitle}</SheetTitle>
            <SheetDescription className="sr-only">{sheetTitle}</SheetDescription>
          </SheetHeader>

          {(ws.sync === 'failed' || ws.sync === 'conflict') && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2.5 text-[13px] font-medium text-[var(--status-error-fg)]"
            >
              <span>{ws.error || syncLabel}</span>
              <div className="flex flex-wrap gap-2">
                {ws.sync === 'failed' && (
                  <Button variant="outline" size="sm" onClick={ws.retryFailed}>
                    {text('Thử lưu lại', 'Retry save')}
                  </Button>
                )}
                {ws.sync === 'conflict' && (
                  <Button variant="outline" size="sm" onClick={() => void ws.reloadConflict()}>
                    {text('Tải phiên bản mới', 'Load latest')}
                  </Button>
                )}
              </div>
            </div>
          )}

          <div
            key={activeSheet ? `${activeSheet.kind}:${activeSheet.kind === 'stop' ? activeSheet.itemId : ''}` : 'empty'}
            className="animate-in fade-in-0 duration-150 motion-reduce:animate-none"
          >
            {activeSheet?.kind === 'stop' && activeItemForSheet && (
              <TripStopSheet
                item={activeItemForSheet}
                disabled={ws.disabled}
                onSaveItem={ws.updateItem}
                onMarkDirty={ws.markEditorDirty}
                onToggleLock={ws.toggleLock}
                onRefreshSnapshots={ws.refreshSnapshots}
                onRemoveItem={async itemId => {
                  await ws.removeItem(itemId);
                  setActiveSheet(null);
                }}
              />
            )}
            {activeSheet?.kind === 'add-place' && (
              <TripAddPlaceSheet
                travel={travel}
                categories={ws.categories}
                suggestedPlace={suggestedPlace}
                hasActiveDay={Boolean(ws.activeDay)}
                disabled={ws.disabled}
                onAddPlace={async place => {
                  await ws.addPlaceToActiveDay(place);
                  showToast(text('Đã thêm điểm dừng vào ngày.', 'Added stop to day.'), 'success');
                }}
                onCreateFirstDay={() => ws.createSingleDate(String(trip.start_date ?? ''), true)}
              />
            )}
            {activeSheet?.kind === 'settings' && (
              <TripSettingsSheet
                trip={trip}
                disabled={ws.disabled}
                onSaveSettings={async (body, nextState) => {
                  await ws.updateTripSettings(body, nextState);
                  setActiveSheet(null);
                }}
                onDeleteTrip={() => {
                  void ws.deleteTrip(() => {
                    showToast(text('Đã xóa chuyến đi.', 'Trip deleted.'), 'success');
                    onBackToTrips();
                  });
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Add Day Dialog */}
      <Dialog open={addDayOpen} onOpenChange={setAddDayOpen}>
        <DialogContent closeLabel={text('Đóng', 'Close')} className="max-w-[400px]">
          <DialogHeader>
            <DialogTitle>{text('Thêm ngày tham quan', 'Add itinerary day')}</DialogTitle>
            <DialogDescription>
              {text(
                `Chọn ngày trong khoảng ${formatDateRangeCompact(trip.start_date, trip.end_date, locale)}.`,
                `Pick a date within ${formatDateRangeCompact(trip.start_date, trip.end_date, locale)}.`,
              )}
            </DialogDescription>
          </DialogHeader>
          <FormField id="add-day-date" label={text('Ngày tham quan', 'Date')}>
            <Input
              id="add-day-date"
              type="date"
              min={String(trip.start_date ?? '')}
              max={String(trip.end_date ?? '')}
              value={newDayDate}
              onChange={e => setNewDayDate(e.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddDayOpen(false)}>
              {text('Hủy', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!newDayDate || ws.disabled}
              onClick={() => {
                ws.createSingleDate(newDayDate, true);
                setAddDayOpen(false);
              }}
            >
              {text('Thêm ngày', 'Add day')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Day Date Dialog */}
      <Dialog open={editDayOpen} onOpenChange={setEditDayOpen}>
        <DialogContent closeLabel={text('Đóng', 'Close')} className="max-w-[400px]">
          <DialogHeader>
            <DialogTitle>{text('Đổi ngày tham quan', 'Change day date')}</DialogTitle>
            <DialogDescription>
              {text('Chọn ngày mới trong khoảng thời gian chuyến đi.', 'Select a new date inside the trip range.')}
            </DialogDescription>
          </DialogHeader>
          <FormField id="edit-day-date" label={text('Ngày mới', 'New date')}>
            <Input
              id="edit-day-date"
              type="date"
              min={String(trip.start_date ?? '')}
              max={String(trip.end_date ?? '')}
              value={editDayDate}
              onChange={e => setEditDayDate(e.target.value)}
            />
          </FormField>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDayOpen(false)}>
              {text('Hủy', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!editDayDate || !ws.dayId || ws.disabled}
              onClick={() => {
                void ws.updateDayDate(ws.dayId, editDayDate);
                setEditDayOpen(false);
              }}
            >
              {text('Áp dụng', 'Apply')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Day Confirm */}
      <ConfirmDialog
        open={confirmDeleteDay}
        onOpenChange={setConfirmDeleteDay}
        destructive
        title={text('Xóa ngày tham quan này?', 'Delete this day?')}
        description={text('Toàn bộ điểm dừng trong ngày này sẽ bị gỡ.', 'All stops on this day will be removed.')}
        confirmLabel={text('Xóa ngày', 'Delete day')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          if (ws.dayId) void ws.deleteDay(ws.dayId);
          setConfirmDeleteDay(false);
        }}
      />

      {/* Delete Trip Confirm */}
      <ConfirmDialog
        open={confirmDeleteTrip}
        onOpenChange={setConfirmDeleteTrip}
        destructive
        title={text('Xóa vĩnh viễn chuyến đi?', 'Delete this trip permanently?')}
        description={text(
          `“${String(trip.name ?? '')}” cùng toàn bộ ngày và điểm dừng sẽ bị xóa.`,
          `“${String(trip.name ?? '')}” and all its days and stops will be removed.`,
        )}
        confirmLabel={text('Xóa chuyến đi', 'Delete trip')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          setConfirmDeleteTrip(false);
          void ws.deleteTrip(() => {
            showToast(text('Đã xóa chuyến đi.', 'Trip deleted.'), 'success');
            onBackToTrips();
          });
        }}
      />
    </div>
  );
}
