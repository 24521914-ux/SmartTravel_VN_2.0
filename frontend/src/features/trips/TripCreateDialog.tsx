import { useEffect, useState, type FormEvent } from 'react';
import type { Resource } from '../../shared/api';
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
import { MAX_TRIP_DAYS, countInclusiveDays, todayInVietnam, addDaysIso, type TransportMode } from './tripDateUtils';
import { formatTripError } from './hooks/useTripWorkspace';
import type { TemplateDraft, TripCreatePayload } from './hooks/useTripList';

export interface TripCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: Resource[];
  initialDraft?: TemplateDraft | null;
  onSubmit: (payload: TripCreatePayload) => Promise<void>;
}

const NONE_DEST = '__none__';

export function TripCreateDialog({
  open,
  onOpenChange,
  destinations,
  initialDraft,
  onSubmit,
}: TripCreateDialogProps) {
  const { locale, text } = useAppPreferences();
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(todayInVietnam());
  const [endDate, setEndDate] = useState(addDaysIso(todayInVietnam(), 2));
  const [budgetText, setBudgetText] = useState('');
  const [defaultTransportMode, setDefaultTransportMode] = useState<TransportMode>('MOTORBIKE');
  const [destinationId, setDestinationId] = useState<string>(NONE_DEST);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialDraft) {
      setName(initialDraft.name);
      setStartDate(initialDraft.start_date);
      setEndDate(initialDraft.end_date);
      setDestinationId(initialDraft.initialDestination || NONE_DEST);
    } else {
      setName('');
      const start = todayInVietnam();
      setStartDate(start);
      setEndDate(addDaysIso(start, 2));
      setDestinationId(NONE_DEST);
    }
    setDefaultTransportMode('MOTORBIKE');
    setBudgetText('');
    setErrorMsg('');
  }, [open, initialDraft]);

  const dayCount = countInclusiveDays(startDate, endDate);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMsg(text('Vui lòng nhập tên chuyến đi.', 'Please enter a trip name.'));
      return;
    }
    if (!startDate || !endDate || dayCount === null) {
      setErrorMsg(text('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.', 'End date must be on or after start date.'));
      return;
    }
    if (dayCount > MAX_TRIP_DAYS) {
      setErrorMsg(
        text(
          `Chuyến đi tối đa ${MAX_TRIP_DAYS} ngày (bạn đang chọn ${dayCount} ngày).`,
          `Trips can span at most ${MAX_TRIP_DAYS} days (you selected ${dayCount}).`,
        ),
      );
      return;
    }
    const cleanBudget = budgetText.replace(/[.,\s]/g, '');
    const parsedBudget = cleanBudget ? Number(cleanBudget) : null;
    if (parsedBudget !== null && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      setErrorMsg(text('Ngân sách không hợp lệ.', 'Invalid budget amount.'));
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      await onSubmit({
        name: trimmed,
        start_date: startDate,
        end_date: endDate,
        budget: parsedBudget,
        currency: 'VND',
        default_transport_mode: defaultTransportMode,
        initialDestination: destinationId !== NONE_DEST ? destinationId : undefined,
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(formatTripError(err, locale));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')} className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{text('Tạo chuyến đi mới', 'Create new trip')}</DialogTitle>
          <DialogDescription>
            {text(
              'Đặt tên và khoảng ngày để bắt đầu lập lịch trình. Tiền tệ cố định là VND.',
              'Pick a name and date range to start planning. Currency is fixed to VND.',
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={e => void handleSubmit(e)} className="mt-4 flex flex-col gap-4">
          <FormField id="trip-create-name" label={text('Tên chuyến đi', 'Trip name')} required>
            <Input
              id="trip-create-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={text('Ví dụ: Đà Nẵng – Hội An 3 ngày', 'e.g. 3 Days in Da Nang & Hoi An')}
              autoFocus
              required
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="trip-create-start" label={text('Ngày bắt đầu', 'Start date')} required>
              <Input
                id="trip-create-start"
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                required
              />
            </FormField>
            <FormField id="trip-create-end" label={text('Ngày kết thúc', 'End date')} required>
              <Input
                id="trip-create-end"
                type="date"
                min={startDate}
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                required
              />
            </FormField>
          </div>

          {dayCount !== null && (
            <p
              className={`m-0 inline-flex items-center gap-1.5 text-[13px] font-medium ${
                dayCount > MAX_TRIP_DAYS
                  ? 'text-[var(--status-error-fg)]'
                  : 'text-[var(--color-link)]'
              }`}
            >
              <Icon name="calendar" size={14} />
              <span>
                {dayCount > MAX_TRIP_DAYS
                  ? text(
                      `Tổng thời lượng: ${dayCount} ngày (tối đa ${MAX_TRIP_DAYS} ngày)`,
                      `Total duration: ${dayCount} days (max ${MAX_TRIP_DAYS})`,
                    )
                  : text(`Tổng thời lượng: ${dayCount} ngày`, `Total duration: ${dayCount} days`)}
              </span>
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              id="trip-create-budget"
              label={text('Ngân sách cả chuyến (VND)', 'Total budget (VND)')}
            >
              <Input
                id="trip-create-budget"
                inputMode="numeric"
                value={budgetText}
                onChange={e => setBudgetText(e.target.value)}
                placeholder={text('Tùy chọn, vd 5000000', 'Optional, e.g. 5000000')}
              />
            </FormField>

            <FormField
              id="trip-create-dest"
              label={text('Điểm đến ban đầu (tùy chọn)', 'Initial destination (optional)')}
            >
              <Select value={destinationId} onValueChange={setDestinationId}>
                <SelectTrigger id="trip-create-dest" aria-label={text('Điểm đến ban đầu', 'Initial destination')}>
                  <SelectValue placeholder={text('Chọn điểm đến', 'Select destination')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_DEST}>{text('Chưa chọn', 'None')}</SelectItem>
                  {destinations.map(dest => {
                    const id = String(dest.destination_id ?? dest.id ?? '');
                    if (!id) return null;
                    return (
                      <SelectItem key={id} value={id}>
                        {String(dest.name_vi ?? dest.name ?? id)}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <FormField
            id="trip-create-mode"
            label={text('Phương tiện mặc định', 'Default transport mode')}
          >
            <Select
              value={defaultTransportMode}
              onValueChange={val => setDefaultTransportMode(val as TransportMode)}
            >
              <SelectTrigger id="trip-create-mode" aria-label={text('Phương tiện mặc định', 'Default transport mode')}>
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

          {errorMsg && (
            <p
              role="alert"
              className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-error-fg)]"
            >
              {errorMsg}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              {text('Hủy', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={submitting} data-testid="trip-create-submit">
              {text('Tạo chuyến đi', 'Create trip')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
