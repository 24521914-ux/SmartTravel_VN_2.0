import type { Resource } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Card, Icon } from '../../shared/ui';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../shared/ui/Collapsible';
import { placeName, rowId } from './TripMap';
import { formatDateDayMonth, formatDurationShort, formatShortDayPillDate } from './tripDateUtils';
import { cn } from '../../shared/lib/cn';

export type DaySummaryStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface DaySummaryCacheEntry {
  status: DaySummaryStatus;
  items: Resource[];
  tripVersion: number;
  error?: string;
}

export interface BatchCreateState {
  runId: number;
  tripId: string;
  rangeKey: string;
  done: number;
  total: number;
  status: 'idle' | 'running' | 'error' | 'reconciling';
  message?: string;
}

interface TripOverviewPanelProps {
  trip: Resource;
  days: Resource[];
  daysStatus: 'loading' | 'error' | 'ready';
  expectedDates: string[];
  missingDates: string[];
  activeDayId: string;
  activeDayItems: Resource[];
  daySummaries: Record<string, DaySummaryCacheEntry>;
  expanded: boolean;
  disabled: boolean;
  batchState: BatchCreateState | null;
  onToggleExpanded: () => void;
  onInitializeMissingDays: () => void;
  onCreateSingleDate: (isoDate: string) => void;
  onSelectDay: (day: Resource) => void;
  onRetryDaySummary: (day: Resource) => void;
}

function summarizeDayItems(items: Resource[]) {
  let knownMinutes = 0;
  let unknownCount = 0;
  for (const item of items) {
    const raw = item.duration_minutes;
    const num = Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(num) || num < 0) {
      unknownCount += 1;
    } else {
      knownMinutes += num;
    }
  }
  return { count: items.length, knownMinutes, unknownCount };
}

export function TripOverviewPanel({
  trip,
  days,
  daysStatus,
  expectedDates,
  missingDates,
  activeDayId,
  activeDayItems,
  daySummaries,
  expanded,
  disabled,
  batchState,
  onToggleExpanded,
  onInitializeMissingDays,
  onCreateSingleDate,
  onSelectDay,
  onRetryDaySummary,
}: TripOverviewPanelProps) {
  const { locale, text } = useAppPreferences();
  const savedByDate = new Map<string, Resource>();
  for (const d of days) savedByDate.set(String(d.date), d);

  const timelineDates = Array.from(
    new Set([...expectedDates, ...days.map(d => String(d.date))]),
  ).sort((a, b) => a.localeCompare(b));

  const isBatchRunning = batchState?.status === 'running' || batchState?.status === 'reconciling';
  const hasMissing = daysStatus === 'ready' && missingDates.length > 0;
  const initLabel = isBatchRunning
    ? batchState?.status === 'reconciling'
      ? text('Đang đối soát ngày…', 'Reconciling days…')
      : text(`Đã tạo ${batchState.done}/${batchState.total} ngày…`, `Created ${batchState.done}/${batchState.total}…`)
    : days.length === 0
      ? text(`Khởi tạo đủ ${expectedDates.length} ngày`, `Initialize all ${expectedDates.length} days`)
      : text(`Tạo ${missingDates.length} ngày còn thiếu`, `Create ${missingDates.length} missing days`);

  const tripBudget = Number(trip.budget ?? 0);
  const budgetLabel =
    trip.budget == null || !Number.isFinite(tripBudget) || tripBudget === 0
      ? text('Chưa đặt ngân sách', 'No budget set')
      : `${tripBudget.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} ${String(trip.currency ?? 'VND')}`;

  return (
    <Card className="p-5">
      <Collapsible open={expanded} onOpenChange={onToggleExpanded}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CollapsibleTrigger asChild>
            <Button variant="subtle" size="sm" className="justify-start gap-2 px-2">
              <Icon
                name="chevronDown"
                size={16}
                className={cn('transition-transform duration-150', expanded && 'rotate-180')}
              />
              <span className="font-bold text-[var(--color-heading)]">
                {text('Tổng quan các ngày', 'Days overview')}
              </span>
              <span className="text-[13px] font-normal text-[var(--color-text-secondary)]">
                {daysStatus === 'loading'
                  ? text('Đang tải…', 'Loading…')
                  : daysStatus === 'error'
                    ? text('Chưa tải được ngày', 'Failed to load')
                    : text(
                        `${days.length}/${expectedDates.length || days.length} ngày`,
                        `${days.length}/${expectedDates.length || days.length} days`,
                      )}
                {' · '}
                {budgetLabel}
              </span>
            </Button>
          </CollapsibleTrigger>

          {hasMissing && (missingDates.length > 1 || days.length === 0 || isBatchRunning) && (
            <Button
              variant="secondary"
              size="sm"
              disabled={disabled || isBatchRunning}
              onClick={onInitializeMissingDays}
            >
              <Icon name="plus" size={14} />
              <span>{initLabel}</span>
            </Button>
          )}
        </div>

        {batchState?.message && (
          <p
            role={batchState.status === 'error' ? 'alert' : 'status'}
            className={cn(
              'm-0 mt-3 rounded-[12px] px-3 py-2 text-[13px] font-medium',
              batchState.status === 'error'
                ? 'bg-[var(--status-error-bg)] text-[var(--status-error-fg)]'
                : 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
            )}
          >
            {batchState.message}
          </p>
        )}

        <CollapsibleContent className="pt-4">
          {daysStatus === 'loading' && (
            <p role="status" className="m-0 text-[13px] text-[var(--color-text-secondary)]">
              {text('Đang tải danh sách ngày đã lưu…', 'Loading saved days…')}
            </p>
          )}
          {daysStatus === 'error' && (
            <p role="alert" className="m-0 text-[13px] text-[var(--status-error-fg)]">
              {text(
                'Chưa tải được danh sách ngày. Hãy thử lại trước khi khởi tạo ngày.',
                'Could not load days. Please retry before initializing.',
              )}
            </p>
          )}
          {daysStatus === 'ready' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {timelineDates.map((isoDate, idx) => {
                const saved = savedByDate.get(isoDate);
                if (!saved) {
                  return (
                    <article
                      key={`planned-${isoDate}`}
                      data-testid="overview-unsaved-day"
                      data-date={isoDate}
                      className="flex flex-col gap-2 rounded-[14px] border border-dashed border-[var(--color-border-control)] bg-[var(--color-surface-subtle)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-bold text-[var(--color-heading)]">
                            {text(`Ngày ${idx + 1}`, `Day ${idx + 1}`)} · {formatDateDayMonth(isoDate, locale)}
                          </div>
                          <div className="text-[12px] text-[var(--color-text-secondary)]">
                            {formatShortDayPillDate(isoDate, locale)}
                          </div>
                        </div>
                        <span className="rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-warning-fg)]">
                          {text('Chưa tạo', 'Unsaved')}
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={disabled || isBatchRunning}
                        onClick={() => onCreateSingleDate(isoDate)}
                      >
                        <Icon name="plus" size={14} />
                        <span>{text('Tạo ngày này', 'Create this day')}</span>
                      </Button>
                    </article>
                  );
                }

                const id = rowId(saved);
                const isActive = id === activeDayId;
                const cached = daySummaries[id];
                const status: DaySummaryStatus = isActive ? 'loaded' : cached?.status ?? 'idle';
                const dayItems = isActive ? activeDayItems : cached?.items ?? [];
                const summary = summarizeDayItems(dayItems);
                const knownLabel = formatDurationShort(summary.knownMinutes, locale);

                return (
                  <article
                    key={id}
                    data-testid="overview-saved-day"
                    data-day-id={id}
                    data-date={isoDate}
                    className={cn(
                      'flex flex-col gap-2 rounded-[14px] border p-3.5',
                      isActive
                        ? 'border-[var(--color-link)] bg-[var(--selection-bg)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[14px] font-bold text-[var(--color-heading)]">
                          {text(`Ngày ${idx + 1}`, `Day ${idx + 1}`)} · {formatDateDayMonth(isoDate, locale)}
                        </div>
                        <div className="text-[12px] text-[var(--color-text-secondary)]">
                          {formatShortDayPillDate(isoDate, locale)}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                          isActive
                            ? 'bg-[var(--color-link)] text-[var(--color-surface)]'
                            : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]',
                        )}
                      >
                        {isActive ? text('Đang xem', 'Active') : text('Đã lưu', 'Saved')}
                      </span>
                    </div>

                    {status === 'loading' && (
                      <p role="status" className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                        {text('Đang tải điểm dừng…', 'Loading stops…')}
                      </p>
                    )}
                    {status === 'error' && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] text-[var(--status-error-fg)]">
                          {text('Không tải được điểm dừng.', 'Could not load stops.')}
                        </span>
                        <Button variant="outline" size="sm" onClick={() => onRetryDaySummary(saved)}>
                          {text('Thử lại', 'Retry')}
                        </Button>
                      </div>
                    )}
                    {status === 'loaded' && (
                      <div className="flex flex-col gap-1 text-[13px] text-[var(--color-text-primary)]">
                        <span className="font-medium">
                          {text(`${summary.count} điểm dừng`, `${summary.count} stops`)}
                          {summary.count > 0 && knownLabel ? ` · ${knownLabel}` : ''}
                        </span>
                        {dayItems.length > 0 && (
                          <ul className="m-0 list-none p-0 text-[12px] text-[var(--color-text-secondary)]">
                            {dayItems.slice(0, 3).map(it => (
                              <li key={rowId(it)} className="truncate">
                                • {placeName(it)}
                              </li>
                            ))}
                            {dayItems.length > 3 && (
                              <li>+{dayItems.length - 3} {text('điểm nữa', 'more')}</li>
                            )}
                          </ul>
                        )}
                      </div>
                    )}

                    <Button variant="outline" size="sm" className="mt-auto" onClick={() => onSelectDay(saved)}>
                      {text('Mở ngày này', 'Open day')}
                    </Button>
                  </article>
                );
              })}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
