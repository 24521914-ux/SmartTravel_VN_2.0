import { useEffect, useState, type FormEvent } from 'react';
import type { Resource } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, FormField, Icon, Input } from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { ConfirmDialog } from '../../shared/patterns/ConfirmDialog';

export interface TripSettingsSheetProps {
  trip: Resource;
  disabled: boolean;
  onSaveSettings: (body: Resource, nextState?: string) => Promise<void>;
  onDeleteTrip: () => void;
}

export function TripSettingsSheet({
  trip,
  disabled,
  onSaveSettings,
  onDeleteTrip,
}: TripSettingsSheetProps) {
  const { text } = useAppPreferences();
  const [name, setName] = useState(String(trip.name ?? ''));
  const [startDate, setStartDate] = useState(String(trip.start_date ?? ''));
  const [endDate, setEndDate] = useState(String(trip.end_date ?? ''));
  const [budget, setBudget] = useState(trip.budget == null ? '' : String(trip.budget));
  const [state, setState] = useState(String(trip.state ?? 'DRAFT'));
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setName(String(trip.name ?? ''));
    setStartDate(String(trip.start_date ?? ''));
    setEndDate(String(trip.end_date ?? ''));
    setBudget(trip.budget == null ? '' : String(trip.budget));
    setState(String(trip.state ?? 'DRAFT'));
  }, [trip.trip_id, trip.version, trip.name, trip.start_date, trip.end_date, trip.budget, trip.state]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const cleanBudget = budget.replace(/[.,\s]/g, '');
    const parsedBudget = cleanBudget ? Number(cleanBudget) : null;
    const body: Resource = {
      name: trimmed,
      start_date: startDate,
      end_date: endDate,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      ...(parsedBudget !== null && Number.isFinite(parsedBudget) ? { budget: parsedBudget } : {}),
    };
    const nextState = state !== String(trip.state ?? 'DRAFT') ? state : undefined;
    void onSaveSettings(body, nextState);
  }

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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

        <Button type="submit" variant="primary" disabled={disabled}>
          {text('Áp dụng thay đổi', 'Apply changes')}
        </Button>
      </form>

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
    </div>
  );
}
