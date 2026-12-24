import { useEffect, useRef, useState, type FormEvent } from 'react';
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
import {
  MAX_TRIP_DAYS,
  addDaysIso,
  countInclusiveDays,
  formatDateRangeCompact,
  todayInVietnam,
  type TransportMode,
} from './tripDateUtils';
import { formatTripError } from './hooks/useTripWorkspace';
import type { TripCreatePayload } from './hooks/useTripList';
import type { TripSuggestionTemplate } from './TripSuggestionsSection';

export interface TripCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: Resource[];
  template?: TripSuggestionTemplate | null;
  onSubmit: (payload: TripCreatePayload) => Promise<void>;
  onSubmitTemplate?: (
    template: TripSuggestionTemplate,
    startDate: string,
    idempotencyKey: string,
  ) => Promise<void>;
}

const NONE_DEST = '__none__';

export function TripCreateDialog({
  open,
  onOpenChange,
  destinations,
  template = null,
  onSubmit,
  onSubmitTemplate,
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
  const idempotencyKeyRef = useRef('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!open) {
      inFlightRef.current = false;
      return;
    }
    // Generate one stable Idempotency-Key per dialog opening.
    idempotencyKeyRef.current = crypto.randomUUID();
    if (template) {
      const tomorrow = addDaysIso(todayInVietnam(), 1);
      setStartDate(tomorrow);
      setEndDate(addDaysIso(tomorrow, Math.max(0, template.days.length - 1)));
    } else {
      setName('');
      const start = todayInVietnam();
      setStartDate(start);
      setEndDate(addDaysIso(start, 2));
      setDestinationId(NONE_DEST);
      setDefaultTransportMode('MOTORBIKE');
      setBudgetText('');
    }
    setErrorMsg('');
    setSubmitting(false);
    inFlightRef.current = false;
  }, [open, template]);

  const dayCount = countInclusiveDays(startDate, endDate);

  async function handleTemplateSubmit(event: FormEvent) {
    event.preventDefault();
    if (!template || !onSubmitTemplate || inFlightRef.current) return;
    if (!startDate) {
      setErrorMsg(text('Vui lòng chọn ngày bắt đầu.', 'Please choose a start date.'));
      return;
    }
    inFlightRef.current = true;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await onSubmitTemplate(template, startDate, idempotencyKeyRef.current);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(formatTripError(err, locale));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlightRef.current) return;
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

    inFlightRef.current = true;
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
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  if (template) {
    const computedEnd = addDaysIso(startDate, Math.max(0, template.days.length - 1));
    const stopTotal = template.days.reduce((sum, day) => sum + day.stops.length, 0);
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          closeLabel={text('Đóng hộp thoại', 'Close dialog')}
          className="max-w-[440px]"
          data-testid="template-create-dialog"
        >
          <DialogHeader>
            <DialogTitle>{locale === 'en' ? template.titleEn : template.titleVi}</DialogTitle>
            <DialogDescription>
              {text(
                `Chọn ngày bắt đầu để tạo lịch trình ${template.days.length} ngày với ${stopTotal} địa điểm gợi ý (phương tiện mặc định: Xe máy).`,
                `Pick a start date to create a ${template.days.length}-day itinerary with ${stopTotal} suggested stops (default mode: Motorbike).`,
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={e => void handleTemplateSubmit(e)} className="mt-4 flex flex-col gap-4">
            <FormField id="template-start-date" label={text('Ngày bắt đầu', 'Start date')} required>
              <Input
                id="template-start-date"
                data-testid="template-start-date-input"
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                required
              />
            </FormField>

            <p className="m-0 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-link)]">
              <Icon name="calendar" size={14} />
              <span>
                {formatDateRangeCompact(startDate, computedEnd, locale)} ·{' '}
                {text(`${template.days.length} ngày`, `${template.days.length} days`)}
              </span>
            </p>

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
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={submitting}
                data-testid="template-create-submit"
              >
                {text('Tạo lịch trình', 'Create itinerary')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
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
            <Button type="submit" variant="primary" loading={submitting} disabled={submitting} data-testid="trip-create-submit">
              {text('Tạo chuyến đi', 'Create trip')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
