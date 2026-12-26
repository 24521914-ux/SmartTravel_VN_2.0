import { useEffect, useState, type FormEvent } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, FormField, Icon, Input } from '../../shared/ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { ConfirmDialog } from '../../shared/patterns/ConfirmDialog';
import {
  MAX_TRIP_DAYS,
  countInclusiveDays,
  formatDateDayMonth,
  parseOutOfRangeDays,
  type OutOfRangeDayInfo,
  type TransportMode,
} from './tripDateUtils';
import { TripDestinations } from './TripDestinations';
import { IntercityTransfers } from './IntercityTransfers';
import { apiErrorCode, type MutateOutcome, type TripOperation } from './hooks/useTripWorkspace';

export interface TripSettingsSheetProps {
  travel: TravelClient;
  trip: Resource;
  disabled: boolean;
  onSaveSettings: (body: Resource, nextState?: string) => Promise<MutateOutcome>;
  onRefreshTrip: () => Promise<unknown>;
  mutate: (op: TripOperation) => Promise<MutateOutcome>;
  onDeleteTrip: () => void;
}

interface PendingShortenSave {
  body: Resource;
  nextState?: string;
  affectedDays: OutOfRangeDayInfo[];
}

export function TripSettingsSheet({
  travel,
  trip,
  disabled,
  onSaveSettings,
  onRefreshTrip,
  mutate,
  onDeleteTrip,
}: TripSettingsSheetProps) {
  const { locale, text } = useAppPreferences();
  const [name, setName] = useState(String(trip.name ?? ''));
  const [startDate, setStartDate] = useState(String(trip.start_date ?? ''));
  const [endDate, setEndDate] = useState(String(trip.end_date ?? ''));
  const [budget, setBudget] = useState(trip.budget == null ? '' : String(trip.budget));
  const [defaultTransportMode, setDefaultTransportMode] = useState<TransportMode>(
    (String(trip.default_transport_mode ?? 'DRIVE') as TransportMode),
  );
  const [state, setState] = useState(String(trip.state ?? 'DRAFT'));
  const [dateError, setDateError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingShorten, setPendingShorten] = useState<PendingShortenSave | null>(null);

  useEffect(() => {
    setName(String(trip.name ?? ''));
    setStartDate(String(trip.start_date ?? ''));
    setEndDate(String(trip.end_date ?? ''));
    setBudget(trip.budget == null ? '' : String(trip.budget));
    setDefaultTransportMode(String(trip.default_transport_mode ?? 'DRIVE') as TransportMode);
    setState(String(trip.state ?? 'DRAFT'));
    setDateError('');
  }, [trip.trip_id, trip.version, trip.name, trip.start_date, trip.end_date, trip.budget, trip.default_transport_mode, trip.state]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const days = countInclusiveDays(startDate, endDate);
    if (days === null) {
      setDateError(text('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.', 'End date must be on or after start date.'));
      return;
    }
    if (days > MAX_TRIP_DAYS) {
      setDateError(
        text(
          `Chuyến đi tối đa ${MAX_TRIP_DAYS} ngày (bạn đang chọn ${days} ngày).`,
          `Trips can span at most ${MAX_TRIP_DAYS} days (you selected ${days}).`,
        ),
      );
      return;
    }
    setDateError('');
    const cleanBudget = budget.replace(/[.,\s]/g, '');
    const parsedBudget = cleanBudget ? Number(cleanBudget) : null;
    const body: Resource = {
      name: trimmed,
      start_date: startDate,
      end_date: endDate,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      default_transport_mode: defaultTransportMode,
      ...(parsedBudget !== null && Number.isFinite(parsedBudget) ? { budget: parsedBudget } : {}),
    };
    const nextState = state !== String(trip.state ?? 'DRAFT') ? state : undefined;
    const outcome = await onSaveSettings(body, nextState);
    if (!outcome.ok && apiErrorCode(outcome.error) === 'DAYS_CONTAIN_ITEMS') {
      const affectedDays = parseOutOfRangeDays(outcome.error);
      setPendingShorten({ body, nextState, affectedDays });
    }
  }

  async function handleResolvePolicy(policy: 'MOVE_TO_LAST_DAY' | 'DELETE_ITEMS') {
    if (!pendingShorten) return;
    const current = pendingShorten;
    setPendingShorten(null);
    await onSaveSettings(
      { ...current.body, out_of_range_policy: policy },
      current.nextState,
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={e => void handleSubmit(e)} className="flex flex-col gap-4">
        <FormField id="trip-settings-name" label={text('Tên chuyến đi', 'Trip name')} required>
          <Input
            id="trip-settings-name"
            value={name}
            onChange={e => setName(e.target.value)}
            required
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField id="trip-settings-start" label={text('Ngày bắt đầu', 'Start date')} required>
            <Input
              id="trip-settings-start"
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              required
            />
          </FormField>
          <FormField id="trip-settings-end" label={text('Ngày kết thúc', 'End date')} required>
            <Input
              id="trip-settings-end"
              type="date"
              min={startDate}
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              required
            />
          </FormField>
        </div>

        <FormField
          id="trip-settings-budget"
          label={text('Ngân sách cả chuyến (VND)', 'Total trip budget (VND)')}
        >
          <Input
            id="trip-settings-budget"
            inputMode="numeric"
            value={budget}
            onChange={e => setBudget(e.target.value)}
            placeholder={text('Chưa đặt ngân sách', 'No budget set')}
          />
        </FormField>

        <FormField id="trip-settings-mode" label={text('Phương tiện mặc định', 'Default transport mode')}>
          <Select
            value={defaultTransportMode}
            onValueChange={val => setDefaultTransportMode(val as TransportMode)}
          >
            <SelectTrigger id="trip-settings-mode" aria-label={text('Phương tiện mặc định', 'Default transport mode')}>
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
        </FormField>

        <FormField id="trip-settings-state" label={text('Trạng thái chuyến đi', 'Trip status')}>
          <Select value={state} onValueChange={setState}>
            <SelectTrigger id="trip-settings-state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="DRAFT">{text('Nháp', 'Draft')}</SelectItem>
              <SelectItem value="PLANNED">{text('Đã lên kế hoạch', 'Planned')}</SelectItem>
              <SelectItem value="COMPLETED">{text('Hoàn tất', 'Completed')}</SelectItem>
              <SelectItem value="CANCELLED">{text('Đã hủy', 'Cancelled')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        {dateError && (
          <p role="alert" className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-error-fg)]">
            {dateError}
          </p>
        )}

        <Button type="submit" variant="primary" disabled={disabled}>
          {text('Áp dụng thay đổi', 'Apply changes')}
        </Button>
      </form>

      <div className="h-px bg-[var(--color-border)]" />

      <TripDestinations
        travel={travel}
        trip={trip}
        busy={disabled}
        compact
        onChanged={onRefreshTrip}
      />

      <div className="h-px bg-[var(--color-border)]" />

      <IntercityTransfers
        travel={travel}
        trip={trip}
        disabled={disabled}
        compact
        mutate={mutate}
      />

      <div className="h-px bg-[var(--color-border)]" />

      <div className="flex flex-col gap-2">
        <p className="m-0 text-[13px] font-semibold text-[var(--status-error-fg)]">
          {text('Vùng nguy hiểm', 'Danger zone')}
        </p>
        <Button
          variant="danger"
          size="sm"
          className="justify-start"
          disabled={disabled}
          onClick={() => setConfirmDelete(true)}
        >
          <Icon name="trash" size={15} />
          <span>{text('Xóa chuyến đi', 'Delete trip')}</span>
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        destructive
        title={text('Xóa vĩnh viễn chuyến đi?', 'Delete this trip permanently?')}
        description={text(
          `“${String(trip.name ?? '')}” cùng toàn bộ ngày và điểm dừng sẽ bị xóa.`,
          `“${String(trip.name ?? '')}” and all its days and stops will be removed.`,
        )}
        confirmLabel={text('Xóa chuyến đi', 'Delete trip')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          setConfirmDelete(false);
          onDeleteTrip();
        }}
      />

      <Dialog
        open={Boolean(pendingShorten)}
        onOpenChange={open => { if (!open) setPendingShorten(null); }}
      >
        <DialogContent
          closeLabel={text('Đóng', 'Close')}
          className="max-w-[460px]"
          data-testid="out-of-range-policy-dialog"
        >
          <DialogHeader>
            <DialogTitle>
              {text('Các ngày bị cắt đang có địa điểm', 'Shortened days contain stops')}
            </DialogTitle>
            <DialogDescription>
              {text(
                'Chọn cách xử lý các địa điểm nằm ngoài khoảng ngày mới trước khi lưu.',
                'Choose how to handle stops that fall outside the new date range before saving.',
              )}
            </DialogDescription>
          </DialogHeader>

          {pendingShorten && pendingShorten.affectedDays.length > 0 && (
            <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
              {pendingShorten.affectedDays.map(day => (
                <li
                  key={day.day_id}
                  className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-[13px]"
                >
                  <span className="font-medium text-[var(--color-heading)]">
                    {text(
                      `Ngày ${day.day_no || '?'} · ${formatDateDayMonth(day.local_date, locale)}`,
                      `Day ${day.day_no || '?'} · ${formatDateDayMonth(day.local_date, locale)}`,
                    )}
                  </span>
                  <span className="tabular-nums text-[var(--color-text-secondary)]">
                    {text(`${day.item_count} điểm`, `${day.item_count} stops`)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <DialogFooter className="mt-5 sm:flex-col sm:items-stretch sm:gap-2">
            <Button
              type="button"
              variant="primary"
              disabled={disabled}
              onClick={() => void handleResolvePolicy('MOVE_TO_LAST_DAY')}
            >
              {text('Chuyển sang ngày cuối', 'Move to last day')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={disabled}
              onClick={() => void handleResolvePolicy('DELETE_ITEMS')}
            >
              {text('Xóa các điểm bị cắt', 'Delete affected stops')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => setPendingShorten(null)}
            >
              {text('Hủy', 'Cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
