import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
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
import { Button, Icon, Input, Skeleton } from '../../shared/ui';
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
  DropdownMenuLabel,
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
import { ConfirmDialog, EmptyState, ErrorState, StatusBadge } from '../../shared/patterns';
import { cn } from '../../shared/lib/cn';
import {
  MAX_TRIP_DAYS,
  classifyTrip,
  countInclusiveDays,
  formatDateDayMonth,
  formatDateRangeCompact,
  formatDayEyebrowDate,
  formatDurationShort,
  todayInVietnam,
  type ActivityType,
  type DayScheduleItem,
  type ScheduleWarning,
  type TripWarningCode,
} from './tripDateUtils';
import {
  apiErrorCode,
  formatTripError,
  useTripWorkspace,
} from './hooks/useTripWorkspace';
import { TripMap, placeName, rowId, snapshot } from './TripMap';
import { placeImageCandidates } from '../places/media';
import { TripStopSheet } from './TripStopSheet';
import { TripAddPlaceSheet } from './TripAddPlaceSheet';
import { TripOptimizeDialog } from './TripOptimizeDialog';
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

interface DroppableDayTabProps {
  day: Resource;
  index: number;
  active: boolean;
  stopCount: number | null;
  warningCount?: number;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  registerTabRef: (dayId: string, el: HTMLButtonElement | null) => void;
}

function DroppableDayTab({
  day,
  index,
  active,
  stopCount,
  warningCount = 0,
  onSelect,
  onKeyDown,
  registerTabRef,
}: DroppableDayTabProps) {
  const { locale, text } = useAppPreferences();
  const id = rowId(day);
  const { setNodeRef, isOver } = useDroppable({ id: `day:${id}` });
  const dateLabel = formatDateDayMonth(day.date, locale);
  const dayTitle = text(`Ngày ${index + 1} · ${dateLabel}`, `Day ${index + 1} · ${dateLabel}`);

  const combinedRef = useCallback(
    (el: HTMLButtonElement | null) => {
      setNodeRef(el);
      registerTabRef(id, el);
    },
    [id, setNodeRef, registerTabRef],
  );

  return (
    <Button
      ref={combinedRef}
      role="tab"
      id={`trip-day-tab-${id}`}
      aria-selected={active}
      aria-controls="trip-day-panel"
      tabIndex={active ? 0 : -1}
      data-day-id={id}
      data-droppable-over={isOver ? 'true' : undefined}
      variant={active ? 'secondary' : 'subtle'}
      size="sm"
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        'shrink-0 flex-col items-start gap-0.5 px-3 py-1.5 text-left transition-shadow lg:min-h-14 lg:w-full lg:justify-center',
        active && 'border-transparent',
        isOver && 'border-[var(--color-link)] bg-[var(--selection-bg)] ring-2 ring-[var(--color-link)]',
      )}
    >
      <span className="flex w-full items-center justify-between gap-1.5">
        <span className="whitespace-nowrap">{dayTitle}</span>
        <span
          data-slot="day-warning-badge"
          data-day-warning-slot={id}
          className="inline-flex shrink-0 empty:hidden"
        >
          {warningCount > 0 && (
            <span
              data-testid="day-warning-badge"
              aria-label={text(`${warningCount} cảnh báo lịch trình`, `${warningCount} schedule warnings`)}
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--status-warning-bg)] px-1.5 text-[11px] leading-[18px] font-bold tabular-nums text-[var(--status-warning-fg)]"
            >
              {warningCount}
            </span>
          )}
        </span>
      </span>
      {stopCount !== null && (
        <span
          className={cn(
            'hidden text-[12px] leading-[18px] font-normal tabular-nums lg:inline',
            !active && 'text-[var(--color-text-secondary)]',
          )}
        >
          {text(`${stopCount} điểm`, `${stopCount} stops`)}
        </span>
      )}
    </Button>
  );
}

const ACTIVITY_LABELS: Record<ActivityType, { vi: string; en: string }> = {
  VISIT: { vi: 'Tham quan', en: 'Visit' },
  BREAKFAST: { vi: 'Bữa sáng', en: 'Breakfast' },
  LUNCH: { vi: 'Bữa trưa', en: 'Lunch' },
  DINNER: { vi: 'Bữa tối', en: 'Dinner' },
  CAFE: { vi: 'Cà phê', en: 'Cafe' },
  STAY: { vi: 'Lưu trú', en: 'Stay' },
};

function formatScheduleWarning(w: ScheduleWarning, locale: 'vi' | 'en'): string {
  if (w.code === 'CLOSED_ON_DAY') {
    return locale === 'en' ? 'Closed on this day' : 'Đóng cửa trong ngày này';
  }
  if (w.code === 'CLOSED_AT_TIME') {
    return locale === 'en' ? 'Outside opening hours' : 'Ngoài giờ mở cửa';
  }
  if (w.code === 'OUTSIDE_MEAL_WINDOW') {
    return locale === 'en' ? 'Outside recommended meal window' : 'Ngoài khung giờ ăn gợi ý';
  }
  if (w.code === 'ARRIVE_LATE') {
    const travelMin = w.travel_minutes ?? 0;
    const availMin = w.available_minutes ?? 0;
    return locale === 'en'
      ? `Arrives late (travel ${travelMin}m vs ${availMin}m gap)`
      : `Có thể đến trễ (di chuyển ${travelMin}p, chỉ có ${availMin}p)`;
  }
  return w.message;
}

interface SortableStopProps {
  item: Resource;
  index: number;
  total: number;
  selected: boolean;
  highlighted: boolean;
  disabled: boolean;
  scheduleItem?: DayScheduleItem;
  onSelect: () => void;
  onEdit: () => void;
  onApplySuggestedStart: (time: string) => void;
  onMove: (from: number, to: number, dir: 'up' | 'down') => void;
  onOpenMoveDialog: () => void;
  onLockedMoveAttempt: () => void;
  registerBtnRef: (itemId: string, dir: 'up' | 'down', el: HTMLButtonElement | null) => void;
}

const SortableStopRow = forwardRef<HTMLDivElement, SortableStopProps>(function SortableStopRow(
  {
    item,
    index,
    total,
    selected,
    highlighted,
    disabled,
    scheduleItem,
    onSelect,
    onEdit,
    onApplySuggestedStart,
    onMove,
    onOpenMoveDialog,
    onLockedMoveAttempt,
    registerBtnRef,
  },
  _ref,
) {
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
        'flex items-center gap-1.5 rounded-[16px] border px-2 py-2.5 sm:gap-3 sm:px-3 transition-colors duration-500 motion-reduce:transition-none',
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
          'h-8 min-h-8 w-6 shrink-0 rounded-[8px] px-0 text-[var(--color-text-secondary)] sm:h-9 sm:min-h-9 sm:w-7',
          locked || disabled ? 'cursor-not-allowed opacity-40' : 'cursor-grab active:cursor-grabbing',
        )}
        {...attributes}
        {...listeners}
      >
        <Icon name="dotsSixVertical" size={16} />
      </Button>

      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--brand-navy)] text-[12px] font-bold tabular-nums text-[var(--footer-fg)] sm:h-7 sm:w-7 sm:text-[13px] dark:bg-[var(--color-link)] dark:text-[var(--brand-navy)]">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {scheduleItem && (
            <span
              data-testid="stop-schedule-time"
              className={cn(
                'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] leading-[16px] font-semibold tabular-nums',
                scheduleItem.time_unknown || !scheduleItem.estimated_arrival
                  ? 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
                  : 'bg-[var(--selection-bg)] text-[var(--color-link)]',
              )}
            >
              {scheduleItem.time_unknown || !scheduleItem.estimated_arrival
                ? text('Chưa tính được giờ', 'Time unavailable')
                : scheduleItem.estimated_end
                  ? `${scheduleItem.estimated_arrival}–${scheduleItem.estimated_end}`
                  : scheduleItem.estimated_arrival}
            </span>
          )}
          <strong className="truncate text-[14px] leading-[20px] font-semibold text-[var(--color-heading)]">
            {name}
          </strong>
          {(() => {
            const act = String(item.activity_type ?? 'VISIT').toUpperCase() as ActivityType;
            if (act === 'VISIT' || !ACTIVITY_LABELS[act]) return null;
            return (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2 py-0.5 text-[11px] leading-[15px] font-medium text-[var(--color-text-secondary)]">
                {locale === 'en' ? ACTIVITY_LABELS[act].en : ACTIVITY_LABELS[act].vi}
              </span>
            );
          })()}
          {locked && (
            <span aria-label={text('Đã khóa', 'Locked')} className="inline-flex shrink-0">
              <Icon name="lock" size={13} className="text-[var(--status-warning-fg)]" />
            </span>
          )}
        </div>
        {address && (
          <span className="truncate text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
            {address}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-text-secondary)] empty:hidden">
          {durationLabel && (
            <span className="inline-flex items-center gap-1 xl:hidden">
              <Icon name="clock" size={12} />
              {durationLabel}
            </span>
          )}
          {typeof item.note === 'string' && item.note.trim() && (
            <span className="max-w-[200px] truncate">{item.note}</span>
          )}
        </div>
        {scheduleItem && scheduleItem.notes.includes('HOURS_UNKNOWN') && (
          <span
            data-testid="stop-hours-unknown-note"
            className="text-[11px] leading-[16px] text-[var(--color-text-secondary)]"
          >
            {text('Chưa rõ giờ mở cửa', 'Opening hours unknown')}
          </span>
        )}
        {scheduleItem && scheduleItem.warnings.length > 0 && (
          <div className="mt-1 flex flex-col gap-1">
            {scheduleItem.warnings.map((w, wi) => (
              <div
                key={`${w.code}-${wi}`}
                data-testid={`stop-warning-${w.code}`}
                className="flex flex-wrap items-center gap-1.5 rounded-[10px] bg-[var(--status-warning-bg)] px-2 py-1 text-[12px] leading-[16px] text-[var(--status-warning-fg)]"
                onClick={e => e.stopPropagation()}
              >
                <Icon name="warning" size={13} className="shrink-0" />
                <span>{formatScheduleWarning(w, locale)}</span>
                {w.suggested_start && !locked && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    data-testid="stop-warning-apply-fix"
                    className="min-h-7 px-2 py-0.5 text-[11px]"
                    onClick={e => {
                      e.stopPropagation();
                      onApplySuggestedStart(w.suggested_start!);
                    }}
                  >
                    {text(`Đổi sang ${w.suggested_start}`, `Switch to ${w.suggested_start}`)}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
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
          className="min-h-8 w-8 p-0 sm:min-h-9 sm:w-9"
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
          className="min-h-8 w-8 p-0 sm:min-h-9 sm:w-9"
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
          className="min-h-8 w-8 p-0 sm:min-h-9 sm:w-9"
          aria-label={text(`Chi tiết ${name}`, `Edit ${name}`)}
          onClick={e => {
            e.stopPropagation();
            onSelect();
            onEdit();
          }}
        >
          <Icon name="edit" size={14} />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="subtle"
              size="sm"
              className="min-h-8 w-8 p-0 sm:min-h-9 sm:w-9"
              aria-label={text(`Tùy chọn điểm dừng ${name}`, `Stop options for ${name}`)}
              onClick={e => e.stopPropagation()}
            >
              <Icon name="dotsThree" size={15} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={e => e.stopPropagation()}>
            <DropdownMenuItem
              disabled={disabled}
              onSelect={() => {
                if (locked) onLockedMoveAttempt();
                else onOpenMoveDialog();
              }}
            >
              <Icon name={locked ? 'lock' : 'calendar'} size={15} />
              <span>{text('Chuyển sang ngày…', 'Move to day…')}</span>
            </DropdownMenuItem>
            {locked && (
              <DropdownMenuLabel className="text-[12px] font-normal text-[var(--status-warning-fg)]">
                {text(
                  'Mở khóa điểm dừng trước khi chuyển sang ngày khác',
                  'Unlock this stop before moving it to another day',
                )}
              </DropdownMenuLabel>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});

export function TripWorkspacePage({
  travel,
  tripId,
  initialDayId,
  suggestedPlace,
  onBackToTrips,
  onDayUrlSync,
}: TripWorkspacePageProps) {
  const { locale, text } = useAppPreferences();
  const { showToast } = useToast();

  const ws = useTripWorkspace(travel, tripId, initialDayId, locale, onDayUrlSync);
  const [mobileView, setMobileView] = useState<'itinerary' | 'map'>('itinerary');
  const [mapExpanded, setMapExpanded] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [draggedItemSnapshot, setDraggedItemSnapshot] = useState<Resource | null>(null);
  const [moveDialogItem, setMoveDialogItem] = useState<Resource | null>(null);
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [confirmClearDay, setConfirmClearDay] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);
  const [dayStartDraft, setDayStartDraft] = useState('08:00');
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
  );

  useEffect(() => {
    const raw = ws.activeDay?.start_time;
    const normalized =
      typeof raw === 'string' && raw.trim().length >= 5 ? raw.trim().slice(0, 5) : '08:00';
    setDayStartDraft(normalized);
  }, [ws.dayId, ws.activeDay?.start_time]);

  const scheduleByItemId = useMemo(() => {
    const map = new Map<string, DayScheduleItem>();
    for (const entry of ws.schedule?.items ?? []) {
      map.set(entry.item_id, entry);
    }
    return map;
  }, [ws.schedule]);

  const itemNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of ws.items) {
      map.set(rowId(item), placeName(item));
    }
    return map;
  }, [ws.items]);

  const moveBtnRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const dayTabRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const pendingFocusRef = useRef<{ itemId: string; dir: 'up' | 'down' } | null>(null);
  const dragSourceDayIdRef = useRef('');
  const hoverDayTimerRef = useRef<number | null>(null);
  const hoverDayIdRef = useRef<string | null>(null);
  const daysRef = useRef<Resource[]>(ws.days);
  const dayIdRef = useRef<string>(ws.dayId);

  useEffect(() => {
    daysRef.current = ws.days;
    dayIdRef.current = ws.dayId;
  }, [ws.days, ws.dayId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const clearHoverDayTimer = useCallback(() => {
    if (hoverDayTimerRef.current !== null) {
      window.clearTimeout(hoverDayTimerRef.current);
      hoverDayTimerRef.current = null;
    }
    hoverDayIdRef.current = null;
  }, []);

  useEffect(() => () => clearHoverDayTimer(), [clearHoverDayTimer]);

  const registerBtnRef = useCallback(
    (id: string, dir: 'up' | 'down', el: HTMLButtonElement | null) => {
      moveBtnRefs.current.set(`${id}:${dir}`, el);
    },
    [],
  );

  const registerTabRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    dayTabRefs.current.set(id, el);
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

  const collisionDetection: CollisionDetection = useCallback(args => {
    const pointerHits = pointerWithin(args);
    const dayHits = pointerHits.filter(hit => String(hit.id).startsWith('day:'));
    if (dayHits.length > 0) return dayHits;
    return closestCenter(args);
  }, []);

  const moveItemWithFeedback = useCallback(
    async (
      itemId: string,
      targetDayId: string,
      position?: number,
      explicitSourceDayId?: string,
    ) => {
      const outcome = await ws.moveItemToDay(itemId, targetDayId, position, explicitSourceDayId);
      if (!outcome.ok) {
        if (apiErrorCode(outcome.error) === 'ITEM_LOCKED') {
          showToast(formatTripError(outcome.error, locale), 'warning');
        }
        return outcome;
      }
      const targetIdx = ws.days.findIndex(d => rowId(d) === targetDayId);
      const dayNum = targetIdx >= 0 ? targetIdx + 1 : 1;
      const movedLabel = text(`Đã chuyển sang Ngày ${dayNum}`, `Moved to Day ${dayNum}`);
      ws.flashMoved(itemId, movedLabel);
      const undoSourceDayId = outcome.sourceDayId ?? explicitSourceDayId;
      const undoPosition =
        outcome.sourceIndex !== undefined && outcome.sourceIndex >= 0
          ? outcome.sourceIndex
          : undefined;
      showToast(
        movedLabel,
        'success',
        undoSourceDayId
          ? {
              action: {
                label: text('Hoàn tác', 'Undo'),
                onClick: () => {
                  void ws.moveItemToDay(itemId, undoSourceDayId, undoPosition, targetDayId);
                },
              },
            }
          : undefined,
      );
      return outcome;
    },
    [ws, locale, text, showToast],
  );

  const handleLockedMoveAttempt = useCallback(() => {
    const msg = text(
      'Mở khóa điểm dừng trước khi chuyển sang ngày khác',
      'Unlock this stop before moving it to another day',
    );
    ws.setNotice(msg);
    showToast(msg, 'warning');
  }, [ws, text, showToast]);

  function handleMoveButton(from: number, to: number, dir: 'up' | 'down') {
    const moved = ws.items[from];
    if (!moved) return;
    const movedId = rowId(moved);
    pendingFocusRef.current = { itemId: movedId, dir };
    ws.reorder(from, to);
  }

  function handleDragStart(event: DragStartEvent) {
    clearHoverDayTimer();
    const id = String(event.active.id);
    setActiveDragId(id);
    dragSourceDayIdRef.current = ws.dayId;
    setDraggedItemSnapshot(ws.items.find(i => rowId(i) === id) ?? null);
  }

  function handleDragOver(event: DragOverEvent) {
    const overId = event.over ? String(event.over.id) : '';
    if (overId.startsWith('day:')) {
      const targetDayId = overId.slice(4);
      if (targetDayId && targetDayId !== dayIdRef.current) {
        if (hoverDayIdRef.current !== targetDayId) {
          clearHoverDayTimer();
          hoverDayIdRef.current = targetDayId;
          hoverDayTimerRef.current = window.setTimeout(() => {
            hoverDayTimerRef.current = null;
            hoverDayIdRef.current = null;
            const targetDay = daysRef.current.find(d => rowId(d) === targetDayId);
            if (targetDay && dayIdRef.current !== targetDayId) {
              void ws.chooseDay(targetDay);
            }
          }, 600);
        }
        return;
      }
    }
    clearHoverDayTimer();
  }

  function handleDragCancel(_event: DragCancelEvent) {
    clearHoverDayTimer();
    setActiveDragId(null);
    setDraggedItemSnapshot(null);
    dragSourceDayIdRef.current = '';
  }

  function handleDragEnd(event: DragEndEvent) {
    clearHoverDayTimer();
    const sourceDayId = dragSourceDayIdRef.current || ws.dayId;
    setActiveDragId(null);
    setDraggedItemSnapshot(null);
    dragSourceDayIdRef.current = '';
    const { active, over } = event;
    if (!over) return;
    const itemId = String(active.id);
    const overId = String(over.id);

    if (overId.startsWith('day:')) {
      const targetDayId = overId.slice(4);
      if (targetDayId && targetDayId !== sourceDayId) {
        void moveItemWithFeedback(itemId, targetDayId, undefined, sourceDayId);
      }
      return;
    }

    if (ws.dayId !== sourceDayId) {
      const toIndex = ws.items.findIndex(i => rowId(i) === overId);
      void moveItemWithFeedback(
        itemId,
        ws.dayId,
        toIndex >= 0 ? toIndex : undefined,
        sourceDayId,
      );
      return;
    }

    if (active.id === over.id) return;
    const from = ws.items.findIndex(i => rowId(i) === itemId);
    const to = ws.items.findIndex(i => rowId(i) === overId);
    if (from >= 0 && to >= 0) ws.reorder(from, to);
  }

  function handleDayTabKeyDown(index: number, event: KeyboardEvent<HTMLButtonElement>) {
    const count = ws.days.length;
    if (count === 0) return;
    let nextIdx = -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIdx = (index + 1) % count;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIdx = (index - 1 + count) % count;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = count - 1;
    if (nextIdx < 0) return;
    event.preventDefault();
    const targetDay = ws.days[nextIdx];
    const targetId = rowId(targetDay);
    dayTabRefs.current.get(targetId)?.focus();
    void ws.chooseDay(targetDay);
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
    () =>
      draggedItemSnapshot ??
      (activeDragId ? ws.items.find(i => rowId(i) === activeDragId) ?? null : null),
    [draggedItemSnapshot, activeDragId, ws.items],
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
  const tripState = String(trip.state ?? 'DRAFT').toUpperCase();
  const isTerminalTrip = tripState === 'COMPLETED' || tripState === 'CANCELLED';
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

  return (
    <div
      data-ui-v2
      className="flex min-h-[calc(100dvh-64px)] w-full flex-col bg-[var(--color-background)] lg:h-[calc(100dvh-80px)] lg:min-h-[560px] lg:overflow-hidden"
    >
      {/* Live region for keyboard/DnD reorder & cross-day move announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {ws.liveAnnouncement}
      </div>

      {/* Level 1 — Single-row compact Trip Header */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 sm:px-5 lg:px-6">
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
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <h1 className="m-0 truncate text-[16px] leading-[22px] font-bold text-[var(--color-heading)] sm:text-[20px] sm:leading-[28px]">
                {String(trip.name ?? '')}
              </h1>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 min-h-8 gap-1.5 px-2.5"
                data-testid="trip-settings-button"
                aria-label={text('Cài đặt', 'Settings')}
                onClick={() => setActiveSheet({ kind: 'settings' })}
              >
                <Icon name="settings" size={15} />
                <span className="hidden sm:inline">{text('Cài đặt', 'Settings')}</span>
              </Button>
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
                  <Icon name="settings" size={16} />
                  <span>{text('Cài đặt chuyến đi', 'Trip settings')}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => setConfirmDeleteTrip(true)}>
                  <Icon name="trash" size={16} />
                  <span>{text('Xóa chuyến đi', 'Delete trip')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Mobile Lịch trình | Bản đồ toggle */}
      <div className="flex items-center justify-end border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 sm:px-5 lg:hidden">
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label={text('Chuyển góc nhìn', 'Switch view')}
        >
          <Button
            variant={mobileView === 'itinerary' ? 'secondary' : 'subtle'}
            size="sm"
            className="min-h-8 px-2.5 text-[12px]"
            aria-pressed={mobileView === 'itinerary'}
            onClick={() => setMobileView('itinerary')}
          >
            {text('Lịch trình', 'List')}
          </Button>
          <Button
            variant={mobileView === 'map' ? 'secondary' : 'subtle'}
            size="sm"
            className="min-h-8 px-2.5 text-[12px]"
            aria-pressed={mobileView === 'map'}
            onClick={() => setMobileView('map')}
          >
            {text('Bản đồ', 'Map')}
          </Button>
        </div>
      </div>

      {/* Inline sync / notice banners */}
      {(ws.error || ws.notice) && (
        <div className="flex w-full flex-col gap-1.5 bg-[var(--color-surface)] px-3 pt-2 sm:px-5 lg:px-6">
          {ws.error && (
            <p
              role="alert"
              className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-error-fg)]"
            >
              {ws.error}
            </p>
          )}
          {ws.notice && (
            <p
              role="status"
              className="m-0 rounded-[12px] bg-[var(--status-warning-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-warning-fg)]"
            >
              {ws.notice}
            </p>
          )}
        </div>
      )}

      {/* Main 3-column Itinerary Workspace wrapped with persistent DndContext */}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragCancel={handleDragCancel}
        onDragEnd={handleDragEnd}
      >
        <div
          className={cn(
            'grid min-h-0 flex-1 w-full grid-cols-1 gap-3 px-3 pb-24 pt-2 sm:px-5 lg:h-full lg:grid-rows-[minmax(0,1fr)] lg:gap-0 lg:p-0',
            mapExpanded
              ? 'lg:grid-cols-[200px_minmax(0,0.8fr)_minmax(0,1.4fr)]'
              : 'lg:grid-cols-[200px_minmax(0,1fr)_minmax(340px,33%)]',
          )}
        >
          {/* Level 2 — Day sidebar (Desktop) / scrollable tab strip (Mobile) */}
          <aside
            aria-label={text('Danh sách ngày', 'Trip days')}
            className="min-w-0 lg:overflow-y-auto lg:border-r lg:border-[var(--color-border)] lg:bg-[var(--color-surface)] lg:p-3"
          >
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:items-stretch lg:gap-1 lg:overflow-visible lg:pb-0">
              <div
                role="tablist"
                aria-label={text('Danh sách ngày', 'Trip days')}
                aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
                className="flex items-center gap-1.5 lg:flex-col lg:items-stretch lg:gap-1"
              >
                {ws.days.map((d, idx) => {
                  const id = rowId(d);
                  const active = id === ws.dayId;
                  const cached = ws.daySummaries[id];
                  const stopCount = active
                    ? ws.items.length
                    : cached?.status === 'loaded'
                      ? cached.items.length
                      : null;
                  return (
                    <DroppableDayTab
                      key={id}
                      day={d}
                      index={idx}
                      active={active}
                      stopCount={stopCount}
                      warningCount={ws.dayWarningCounts[id] ?? 0}
                      onSelect={() => void ws.chooseDay(d)}
                      onKeyDown={e => handleDayTabKeyDown(idx, e)}
                      registerTabRef={registerTabRef}
                    />
                  );
                })}
              </div>

              {!isTerminalTrip && (
                <Button
                  variant="subtle"
                  size="sm"
                  data-testid="trip-extend-day-cta"
                  className="shrink-0 whitespace-nowrap text-[var(--color-link)] lg:mt-1 lg:w-full lg:justify-start"
                  disabled={ws.disabled || ws.daysStatus !== 'ready' || ws.days.length >= MAX_TRIP_DAYS}
                  onClick={() => void ws.extendTripOneDay()}
                >
                  <Icon name="plus" size={14} />
                  <span>{text('Thêm 1 ngày', 'Add 1 day')}</span>
                </Button>
              )}
            </div>
          </aside>

          {/* Level 3 — Stop Timeline (Center column) */}
          <section
            id="trip-day-panel"
            role="tabpanel"
            aria-labelledby={ws.dayId ? `trip-day-tab-${ws.dayId}` : undefined}
            aria-label={text('Lịch trình trong ngày', 'Daily itinerary')}
            className={cn(
              'flex min-w-0 flex-col gap-3 lg:overflow-y-auto lg:px-6 lg:py-5',
              mobileView === 'map' && 'hidden lg:flex',
            )}
          >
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

            {ws.activeDay ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="m-0 text-[18px] leading-[26px] font-semibold text-[var(--color-heading)] sm:text-[20px] sm:leading-[28px]">
                      {formatDayEyebrowDate(ws.activeDay.date, locale)}
                      {' · '}
                      {text(`${ws.items.length} điểm`, `${ws.items.length} stops`)}
                    </h2>
                    {(() => {
                      const totalDist = ws.legs.reduce((sum, l) => sum + (l.distance_m != null ? Number(l.distance_m) : 0), 0);
                      const hasDist = ws.legs.some(l => l.distance_m != null) && totalDist > 0;
                      const knownDurLegs = ws.legs.filter(l => l.duration_seconds != null);
                      const totalDurMin = knownDurLegs.length > 0
                        ? Math.round(knownDurLegs.reduce((sum, l) => sum + Number(l.duration_seconds), 0) / 60)
                        : null;
                      const durText = totalDurMin !== null ? formatDurationShort(totalDurMin, locale) : null;
                      const partial = knownDurLegs.length > 0 && ws.legs.some(l => l.duration_seconds == null && l.mode !== 'SELF_MANAGED');
                      if (!hasDist && !durText) return null;
                      return (
                        <span
                          data-testid="day-travel-totals"
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-subtle)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--color-text-secondary)]"
                        >
                          <Icon name="route" size={12} />
                          {hasDist ? `${(totalDist / 1000).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 })} km` : ''}
                          {hasDist && durText ? ' · ' : ''}
                          {durText ? `${partial ? '~' : ''}${durText}` : ''}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-col items-end gap-0.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="trip-optimize-btn"
                        disabled={ws.disabled || ws.items.length < 2 || ws.items.length > 20}
                        title={
                          ws.items.length > 20
                            ? text('Tối đa 20 điểm dừng mỗi ngày để tối ưu.', 'Maximum 20 stops per day to optimize.')
                            : ws.items.length < 2
                              ? text('Cần ít nhất 2 điểm dừng để tối ưu.', 'Add at least 2 stops to optimize.')
                              : undefined
                        }
                        className="min-h-8 gap-1.5 px-2.5 text-[12px]"
                        onClick={() => setOptimizeOpen(true)}
                      >
                        <Icon name="sparkle" size={14} />
                        <span>{text('Tối ưu lộ trình', 'Optimize route')}</span>
                      </Button>
                      {ws.items.length > 20 && (
                        <span
                          data-testid="trip-optimize-hint"
                          className="text-[11px] leading-[14px] text-[var(--color-text-secondary)]"
                        >
                          {text('Tối đa 20 điểm/ngày để tối ưu', 'Max 20 stops/day to optimize')}
                        </span>
                      )}
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--color-text-secondary)]">
                      <Icon name="clock" size={14} />
                      <span className="hidden sm:inline">{text('Bắt đầu', 'Start')}</span>
                      <Input
                        type="time"
                        value={dayStartDraft}
                        aria-label={text('Giờ bắt đầu ngày', 'Day start time')}
                        data-testid="day-start-time-input"
                        disabled={ws.disabled}
                        className="h-8 min-h-8 w-[108px] px-2 text-[12px] tabular-nums"
                        onChange={e => setDayStartDraft(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        onBlur={() => {
                          const current = typeof ws.activeDay?.start_time === 'string'
                            ? ws.activeDay.start_time.slice(0, 5)
                            : '08:00';
                          if (/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(dayStartDraft) && dayStartDraft !== current) {
                            void ws.updateDayStartTime(ws.dayId, dayStartDraft);
                          } else {
                            setDayStartDraft(current);
                          }
                        }}
                      />
                    </label>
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
                          destructive
                          disabled={ws.disabled || ws.items.length === 0}
                          onSelect={() => setConfirmClearDay(true)}
                        >
                          <Icon name="trash" size={15} />
                          <span>{text('Xóa hết địa điểm trong ngày', 'Clear all stops in day')}</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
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
                              scheduleItem={scheduleByItemId.get(id)}
                              onSelect={() => ws.setSelectedItemId(id)}
                              onEdit={() => setActiveSheet({ kind: 'stop', itemId: id })}
                              onApplySuggestedStart={nextStart => {
                                void ws.updateItem(id, { planned_start: nextStart });
                              }}
                              onMove={handleMoveButton}
                              onOpenMoveDialog={() => setMoveDialogItem(item)}
                              onLockedMoveAttempt={handleLockedMoveAttempt}
                              registerBtnRef={registerBtnRef}
                            />
                            {nextItem && leg && (
                              <div
                                data-testid="travel-leg"
                                data-leg-id={rowId(leg)}
                                className="ml-8 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-[var(--color-border-control)] py-1 pl-3 text-[12px] text-[var(--color-text-secondary)]"
                              >
                                <span className="inline-flex flex-wrap items-center gap-1.5">
                                  <Icon
                                    name={
                                      leg.mode === 'MOTORBIKE'
                                        ? 'motorbike'
                                        : leg.mode === 'DRIVE'
                                          ? 'car'
                                          : leg.mode === 'BICYCLE'
                                            ? 'bicycle'
                                            : leg.mode === 'WALK'
                                              ? 'walk'
                                              : 'route'
                                    }
                                    size={13}
                                  />
                                  {leg.mode === 'SELF_MANAGED' ? (
                                    <span>{text('Tự túc di chuyển', 'Self-managed')}</span>
                                  ) : (
                                    <>
                                      {leg.distance_m != null
                                        ? `${(Number(leg.distance_m) / 1000).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 })} km`
                                        : text('Chưa rõ khoảng cách', 'Distance pending')}
                                      {leg.duration_seconds != null && (
                                        <span className="tabular-nums">
                                          · {formatDurationShort(Math.round(Number(leg.duration_seconds) / 60), locale)}
                                        </span>
                                      )}
                                      {leg.status !== 'PENDING' && (Boolean(leg.fallback) || !leg.geometry) && (
                                        <span>({text('đường chim bay', 'straight-line')})</span>
                                      )}
                                      {leg.status === 'PENDING' && (
                                        <span>· {text('Đang tính…', 'Calculating…')}</span>
                                      )}
                                    </>
                                  )}
                                </span>
                                <Select
                                  value={String(leg.mode ?? 'MOTORBIKE')}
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
                                    <SelectItem value="MOTORBIKE">{text('Xe máy', 'Motorbike')}</SelectItem>
                                    <SelectItem value="DRIVE">{text('Ô tô', 'Car')}</SelectItem>
                                    <SelectItem value="BICYCLE">{text('Xe đạp', 'Bicycle')}</SelectItem>
                                    <SelectItem value="WALK">{text('Đi bộ', 'Walk')}</SelectItem>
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
            ) : ws.daysStatus === 'error' ? (
              <ErrorState
                title={text('Chưa tải được danh sách ngày', 'Could not load trip days')}
                message={ws.error}
                onRetry={() => void ws.reloadDaysOnly()}
              />
            ) : (
              <EmptyState
                title={text('Đang chuẩn bị các ngày trong chuyến đi', 'Preparing trip days')}
                description={text(
                  'Vui lòng thử tải lại nếu danh sách ngày chưa hiển thị.',
                  'Please reload if days do not appear.',
                )}
                action={
                  <Button variant="outline" onClick={() => void ws.reloadDaysOnly()}>
                    {text('Tải lại ngày', 'Reload days')}
                  </Button>
                }
              />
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
              visible={mobileView === 'map' || isDesktop}
              layoutKey={`${ws.dayId}-${mapExpanded}-${mobileView}`}
              expanded={mapExpanded}
              onToggleExpand={() => setMapExpanded(v => !v)}
            />
          </aside>
        </div>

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

      {/* Single Mutually Exclusive Right Sheet (swaps content in place) */}
      <Sheet open={Boolean(activeSheet)} onOpenChange={open => { if (!open) setActiveSheet(null); }}>
        <SheetContent
          side="right"
          closeLabel={text('Đóng ngăn', 'Close panel')}
          className="flex flex-col gap-4 overflow-y-auto"
        >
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
                days={ws.days}
                currentDayId={ws.dayId}
                disabled={ws.disabled}
                onSaveItem={ws.updateItem}
                onMarkDirty={ws.markEditorDirty}
                onToggleLock={ws.toggleLock}
                onRefreshSnapshots={ws.refreshSnapshots}
                onMoveToDay={targetDayId => {
                  const id = rowId(activeItemForSheet);
                  void moveItemWithFeedback(id, targetDayId, undefined, ws.dayId).then(outcome => {
                    if (outcome.ok) setActiveSheet(null);
                  });
                }}
                onRemoveItem={async itemId => {
                  const outcome = await ws.removeItem(itemId);
                  if (outcome.ok) setActiveSheet(null);
                  return outcome;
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
                onAddPlace={async (place, suggestedActivityType) => {
                  const outcome = await ws.addPlaceToActiveDay(place, suggestedActivityType);
                  if (outcome.ok) {
                    showToast(text('Đã thêm điểm dừng vào ngày.', 'Added stop to day.'), 'success');
                  }
                }}
              />
            )}
            {activeSheet?.kind === 'settings' && (
              <TripSettingsSheet
                travel={travel}
                trip={trip}
                disabled={ws.disabled}
                onSaveSettings={async (body, nextState) => {
                  const outcome = await ws.updateTripSettings(body, nextState);
                  if (outcome.ok) setActiveSheet(null);
                  return outcome;
                }}
                onRefreshTrip={() => ws.refreshTrip(tripId)}
                mutate={ws.mutate}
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

      {/* Move Stop to Day Dialog (triggered from SortableStopRow dropdown) */}
      <Dialog
        open={Boolean(moveDialogItem)}
        onOpenChange={open => { if (!open) setMoveDialogItem(null); }}
      >
        <DialogContent
          closeLabel={text('Đóng', 'Close')}
          className="max-w-[420px]"
          data-testid="move-stop-dialog"
        >
          <DialogHeader>
            <DialogTitle>{text('Chuyển sang ngày…', 'Move to day…')}</DialogTitle>
            <DialogDescription>
              {moveDialogItem
                ? text(
                    `Chọn ngày muốn chuyển “${placeName(moveDialogItem)}” tới.`,
                    `Pick the day to move “${placeName(moveDialogItem)}” into.`,
                  )
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 flex flex-col gap-2">
            {ws.days.map((d, idx) => {
              const targetId = rowId(d);
              const isCurrent = targetId === ws.dayId;
              const cached = ws.daySummaries[targetId];
              const stopCount = isCurrent
                ? ws.items.length
                : cached?.status === 'loaded'
                  ? cached.items.length
                  : null;
              return (
                <Button
                  key={targetId}
                  variant={isCurrent ? 'secondary' : 'outline'}
                  size="sm"
                  className="w-full justify-between"
                  disabled={ws.disabled || isCurrent}
                  onClick={() => {
                    if (!moveDialogItem) return;
                    const itemId = rowId(moveDialogItem);
                    setMoveDialogItem(null);
                    void moveItemWithFeedback(itemId, targetId, undefined, ws.dayId);
                  }}
                >
                  <span>
                    {text(
                      `Ngày ${idx + 1} · ${formatDateDayMonth(d.date, locale)}`,
                      `Day ${idx + 1} · ${formatDateDayMonth(d.date, locale)}`,
                    )}
                  </span>
                  <span className="text-[12px] font-normal text-[var(--color-text-secondary)]">
                    {isCurrent
                      ? text('Hiện tại', 'Current')
                      : stopCount !== null
                        ? text(`${stopCount} điểm`, `${stopCount} stops`)
                        : ''}
                  </span>
                </Button>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveDialogItem(null)}>
              {text('Hủy', 'Cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TripOptimizeDialog
        open={optimizeOpen}
        onOpenChange={setOptimizeOpen}
        travel={travel}
        tripId={tripId}
        dayId={ws.dayId}
        itemNameById={itemNameById}
        disabled={ws.disabled}
        onApplyOrder={async proposedIds => {
          const previousIds = ws.items.map(rowId);
          const outcome = await ws.applyOrder(proposedIds);
          if (!outcome.ok) return false;
          showToast(
            text('Đã áp dụng lộ trình tối ưu.', 'Applied optimized route.'),
            'success',
            {
              action: {
                label: text('Hoàn tác', 'Undo'),
                onClick: () => {
                  void ws.applyOrder(previousIds);
                },
              },
            },
          );
          return true;
        }}
      />

      {/* Clear All Stops in Day Confirm */}
      <ConfirmDialog
        open={confirmClearDay}
        onOpenChange={setConfirmClearDay}
        destructive
        title={text('Xóa hết địa điểm trong ngày?', 'Clear all stops in this day?')}
        description={text(
          'Tất cả điểm dừng của ngày này sẽ bị gỡ. Ngày tham quan vẫn được giữ lại.',
          'All stops in this day will be removed. The day itself will remain.',
        )}
        confirmLabel={text('Xóa hết địa điểm', 'Clear all stops')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          setConfirmClearDay(false);
          if (!ws.dayId) return;
          void ws.clearDayItems(ws.dayId).then(outcome => {
            if (outcome.ok) {
              showToast(
                text('Đã xóa hết địa điểm trong ngày.', 'Cleared all stops in this day.'),
                'success',
              );
            } else if (apiErrorCode(outcome.error) === 'ITEM_LOCKED') {
              showToast(
                text(
                  'Ngày này có địa điểm đang khóa. Vui lòng mở khóa trước khi xóa hết địa điểm.',
                  'This day contains locked stops. Unlock them before clearing all stops.',
                ),
                'warning',
              );
            }
          });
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
