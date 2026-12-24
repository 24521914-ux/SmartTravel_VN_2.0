import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, type Resource, type TravelClient } from '../../shared/api';
import { Badge, Button, FormField, Icon, Input, Label } from '../../shared/ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useAuth } from '../../app/providers/AuthProvider';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import { placeIdOf, placeImageCandidates } from '../places/media';

export interface AddToTripModalProps {
  place: Resource | null;
  travel: TravelClient;
  recommendationRequestId?: string | null;
  onClose: () => void;
  onNavigateToAccount: () => void;
  onOpenTrip: () => void;
}

type ModalStage =
  | 'guest'
  | 'loading-trips'
  | 'selecting'
  | 'confirming'
  | 'saving'
  | 'success'
  | 'error'
  | 'conflict';

const rowId = (row: Resource) => String(row.item_id ?? row.place_id ?? row.trip_id ?? row.day_id ?? row.id ?? '');
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const formatDateLabel = (value: unknown) => {
  const raw = String(value ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.split('-').reverse().join('/') : raw;
};

export function AddToTripModal({
  place,
  travel,
  recommendationRequestId = null,
  onClose,
  onNavigateToAccount,
  onOpenTrip,
}: AddToTripModalProps) {
  const { isAuthenticated } = useAuth();
  const { locale, text } = useAppPreferences();
  const { showToast } = useToast();

  const placeId = place ? placeIdOf(place) : '';
  const placeName = place
    ? String(locale === 'en' ? place.name_en ?? place.name ?? '' : place.name_vi ?? place.name ?? '')
    : '';
  const placeAddress = place && typeof place.address === 'string' ? place.address : '';
  const placePhotos = place ? placeImageCandidates(place) : [];
  const placePhotoKey = placePhotos.join('|');

  const [stage, setStage] = useState<ModalStage>('selecting');
  const [trips, setTrips] = useState<Resource[]>([]);
  const [selectedTripId, setSelectedTripId] = useState('');
  const [days, setDays] = useState<Resource[]>([]);
  const [selectedDayId, setSelectedDayId] = useState('');
  const [dayItems, setDayItems] = useState<Resource[]>([]);
  const [loadingDays, setLoadingDays] = useState(false);

  const [durationMinutes, setDurationMinutes] = useState('120');
  const [note, setNote] = useState('');
  const [showCreateTrip, setShowCreateTrip] = useState(false);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [newDayDate, setNewDayDate] = useState(todayIso());
  const [creatingDay, setCreatingDay] = useState(false);

  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [photoIndex, setPhotoIndex] = useState(0);

  const selectedTrip = trips.find(t => rowId(t) === selectedTripId) ?? null;
  const selectedDay = days.find(d => rowId(d) === selectedDayId) ?? null;
  const selectedDayIndex = days.findIndex(d => rowId(d) === selectedDayId);
  const alreadyInDay = Boolean(placeId && dayItems.some(item => String(item.place_id) === placeId));

  async function loadDaysForTrip(tripId: string) {
    if (!tripId) {
      setDays([]);
      setSelectedDayId('');
      setDayItems([]);
      return;
    }
    setLoadingDays(true);
    try {
      const data = await travel.readAll('trip', `/trips/${encodeURIComponent(tripId)}/days`);
      setDays(data.items);
      const firstDayId = data.items[0] ? rowId(data.items[0]) : '';
      setSelectedDayId(firstDayId);
      if (firstDayId) {
        const itemsRes = await travel.readAll(
          'trip',
          `/trips/${encodeURIComponent(tripId)}/days/${encodeURIComponent(firstDayId)}/items`,
        );
        setDayItems(itemsRes.items);
      } else {
        setDayItems([]);
      }
    } catch (cause) {
      setErrorMessage((cause as Error).message || text('Chưa tải được danh sách ngày của chuyến đi.', 'Unable to load trip days.'));
    } finally {
      setLoadingDays(false);
    }
  }

  async function loadUserTrips() {
    setStage('loading-trips');
    setErrorMessage('');
    try {
      const data = await travel.readAll('trip', '/me/trips');
      setTrips(data.items);
      let rememberedTripId = '';
      try {
        const stored = JSON.parse(sessionStorage.getItem('smarttravel-planner-selection') ?? '{}') as { tripId?: string };
        rememberedTripId = stored.tripId ?? '';
      } catch {
        // Ignore storage errors
      }
      const initialTrip = data.items.find(t => rowId(t) === rememberedTripId) ?? data.items[0];
      if (initialTrip) {
        const initialId = rowId(initialTrip);
        setSelectedTripId(initialId);
        setNewDayDate(String(initialTrip.start_date ?? todayIso()));
        await loadDaysForTrip(initialId);
      } else {
        setSelectedTripId('');
        setDays([]);
        setSelectedDayId('');
        setShowCreateTrip(true);
      }
      setStage('selecting');
    } catch (cause) {
      setErrorMessage(
        cause instanceof ApiError && cause.status === 401
          ? text('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'Your session expired. Please sign in again.')
          : text('Không tải được danh sách chuyến đi. Hãy thử lại.', 'Unable to load your trips. Please try again.'),
      );
      setStage('error');
    }
  }

  useEffect(() => {
    setPhotoIndex(0);
  }, [placeId, placePhotoKey]);

  useEffect(() => {
    if (!place) return;
    setPhotoIndex(0);
    setDurationMinutes('120');
    setNote(text(`Ghé thăm ${placeName}`, `Visit ${placeName}`));
    setShowCreateTrip(false);
    setErrorMessage('');
    setIdempotencyKey('');

    if (!isAuthenticated) {
      setStage('guest');
      return;
    }
    void loadUserTrips();
  }, [placeId, isAuthenticated]);

  async function handleSelectTrip(tripId: string) {
    setSelectedTripId(tripId);
    const chosen = trips.find(t => rowId(t) === tripId);
    if (chosen?.start_date) setNewDayDate(String(chosen.start_date));
    await loadDaysForTrip(tripId);
  }

  async function handleSelectDay(dayId: string) {
    setSelectedDayId(dayId);
    if (!selectedTripId || !dayId) {
      setDayItems([]);
      return;
    }
    try {
      const itemsRes = await travel.readAll(
        'trip',
        `/trips/${encodeURIComponent(selectedTripId)}/days/${encodeURIComponent(dayId)}/items`,
      );
      setDayItems(itemsRes.items);
    } catch {
      setDayItems([]);
    }
  }

  async function handleQuickCreateTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const startDate = String(form.get('start_date') ?? todayIso());
    const endDate = String(form.get('end_date') ?? startDate);
    if (!name || endDate < startDate) {
      setErrorMessage(text('Vui lòng nhập tên chuyến đi và khoảng ngày hợp lệ.', 'Please enter a valid trip name and date range.'));
      return;
    }
    setCreatingTrip(true);
    setErrorMessage('');
    try {
      const created = await travel.mutate<Resource>('trip', '/me/trips', {
        name,
        start_date: startDate,
        end_date: endDate,
        budget: 0,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
      });
      const createdId = rowId(created);
      setTrips(prev => [created, ...prev.filter(t => rowId(t) !== createdId)]);
      setSelectedTripId(createdId);
      setNewDayDate(startDate);
      setShowCreateTrip(false);
      await loadDaysForTrip(createdId);
      showToast(text('Đã tạo chuyến đi mới.', 'Created new trip.'), 'success');
    } catch (cause) {
      setErrorMessage((cause as Error).message || text('Không thể tạo chuyến đi mới.', 'Could not create trip.'));
    } finally {
      setCreatingTrip(false);
    }
  }

  async function handleQuickAddDay() {
    if (!selectedTrip || !newDayDate) return;
    setCreatingDay(true);
    setErrorMessage('');
    try {
      const createdDay = await travel.mutate<Resource>(
        'trip',
        `/trips/${encodeURIComponent(selectedTripId)}/days`,
        { date: newDayDate },
        'POST',
        Number(selectedTrip.version),
      );
      const refreshedTrip = await travel.read<Resource>('trip', `/trips/${encodeURIComponent(selectedTripId)}`);
      setTrips(prev => prev.map(t => (rowId(t) === selectedTripId ? refreshedTrip : t)));
      await loadDaysForTrip(selectedTripId);
      const createdDayId = rowId(createdDay);
      if (createdDayId) setSelectedDayId(createdDayId);
    } catch (cause) {
      setErrorMessage((cause as Error).message || text('Không thể thêm ngày vào chuyến đi.', 'Could not add day to trip.'));
    } finally {
      setCreatingDay(false);
    }
  }

  function proceedToConfirm(event: FormEvent) {
    event.preventDefault();
    const durationNum = Number(durationMinutes);
    if (!selectedTripId || !selectedDayId || !Number.isInteger(durationNum) || durationNum < 0 || !note.trim()) {
      setErrorMessage(
        text(
          'Vui lòng chọn chuyến đi, ngày, thời lượng hợp lệ và ghi chú.',
          'Please choose a trip, day, valid duration, and note.',
        ),
      );
      return;
    }
    setErrorMessage('');
    setIdempotencyKey(crypto.randomUUID());
    setStage('confirming');
  }

  async function savePlaceToTrip(overrideVersion?: number) {
    if (!selectedTrip || !selectedDayId || !placeId) return;
    const key = idempotencyKey || crypto.randomUUID();
    if (!idempotencyKey) setIdempotencyKey(key);
    setStage('saving');
    setErrorMessage('');
    try {
      const version = overrideVersion ?? Number(selectedTrip.version);
      await travel.mutate<Resource>(
        'trip',
        `/trips/${encodeURIComponent(selectedTripId)}/days/${encodeURIComponent(selectedDayId)}/items`,
        {
          place_id: placeId,
          locked: false,
          recommendation_request_id: recommendationRequestId,
          duration_minutes: Number(durationMinutes),
          note: note.trim(),
        },
        'POST',
        version,
        key,
      );
      try {
        sessionStorage.setItem(
          'smarttravel-planner-selection',
          JSON.stringify({ tripId: selectedTripId, dayId: selectedDayId }),
        );
      } catch {
        // Ignore storage unavailable
      }
      setStage('success');
      showToast(text(`Đã thêm "${placeName}" vào chuyến đi.`, `Added "${placeName}" to your trip.`), 'success');
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 409 || cause.status === 412)) {
        setErrorMessage(
          text(
            'Chuyến đi vừa được cập nhật ở nơi khác nên phiên bản đã thay đổi.',
            'This trip was updated elsewhere and its version changed.',
          ),
        );
        setStage('conflict');
        return;
      }
      if (cause instanceof ApiError && cause.status === 401) {
        setErrorMessage(text('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'Session expired. Please sign in again.'));
        setStage('error');
        return;
      }
      setErrorMessage(
        cause instanceof ApiError
          ? cause.message
          : text('Không thể lưu vào chuyến đi do lỗi kết nối. Bạn có thể bấm Thử lại.', 'Could not save to trip due to connection error. Please retry.'),
      );
      setStage('error');
    }
  }

  async function handleRefreshAndRetry() {
    if (!selectedTripId) {
      await loadUserTrips();
      return;
    }
    setStage('saving');
    try {
      const latestTrip = await travel.read<Resource>('trip', `/trips/${encodeURIComponent(selectedTripId)}`);
      setTrips(prev => prev.map(t => (rowId(t) === selectedTripId ? latestTrip : t)));
      setIdempotencyKey(crypto.randomUUID());
      await savePlaceToTrip(Number(latestTrip.version));
    } catch (cause) {
      setErrorMessage((cause as Error).message || text('Không thể tải lại phiên bản chuyến đi.', 'Failed to reload trip version.'));
      setStage('error');
    }
  }

  const stepIndex =
    stage === 'selecting' || stage === 'loading-trips'
      ? 1
      : stage === 'confirming' || stage === 'saving'
        ? 2
        : stage === 'success'
          ? 3
          : 2;

  return (
    <Dialog
      open={Boolean(place)}
      onOpenChange={open => {
        if (!open && stage !== 'saving') onClose();
      }}
    >
      <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')} className="max-w-[560px]" data-ui-v2>
        <DialogHeader>
          <DialogTitle>{text('Thêm vào chuyến đi', 'Add to trip')}</DialogTitle>
          <DialogDescription className="sr-only">
            {text('Chọn chuyến đi và ngày để thêm địa điểm này.', 'Choose a trip and day to add this place.')}
          </DialogDescription>
        </DialogHeader>

        {place && (
          <div className="flex flex-col gap-4">
            {stage !== 'guest' && (
              <ol
                className="m-0 flex list-none items-center gap-3 p-0 text-[13px] font-medium"
                aria-label={text('Tiến trình thêm vào chuyến đi', 'Add to trip progress')}
              >
                <li className="flex items-center gap-1.5">
                  <Badge variant={stepIndex >= 1 ? 'primary' : 'neutral'}>1</Badge>
                  <span>{text('Chọn chuyến', 'Select')}</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <Badge variant={stepIndex >= 2 ? 'primary' : 'neutral'}>2</Badge>
                  <span>{text('Xác nhận', 'Confirm')}</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <Badge variant={stage === 'success' ? 'success' : 'neutral'}>3</Badge>
                  <span>{text('Hoàn tất', 'Done')}</span>
                </li>
              </ol>
            )}

            <div className="flex items-center gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
              {placePhotos[photoIndex] ? (
                <img
                  key={`${placeId}-${photoIndex}`}
                  src={placePhotos[photoIndex]}
                  alt={placeName}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 rounded-[10px] object-cover"
                  onError={() => setPhotoIndex(curr => curr + 1)}
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-surface)] text-[var(--color-text-secondary)]"
                >
                  <Icon name="pin" size={20} />
                </div>
              )}
              <div className="flex min-w-0 flex-col">
                <strong className="truncate text-[15px] font-semibold text-[var(--color-heading)]">{placeName}</strong>
                {placeAddress && (
                  <span className="truncate text-[13px] text-[var(--color-text-secondary)]">{placeAddress}</span>
                )}
              </div>
            </div>

            {stage === 'guest' && (
              <div className="flex flex-col gap-4">
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {text(
                    'Hãy đăng nhập để lưu địa điểm này vào lịch trình chuyến đi của bạn. Bộ lọc gợi ý hiện tại vẫn sẽ được giữ nguyên khi bạn quay lại.',
                    'Sign in to save this place into your personal trip itinerary.',
                  )}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={onClose}>{text('Ở lại trang gợi ý', 'Stay here')}</Button>
                  <Button
                    variant="primary"
                    icon="user"
                    onClick={() => {
                      onClose();
                      onNavigateToAccount();
                    }}
                  >
                    {text('Đăng nhập ngay', 'Sign in')}
                  </Button>
                </div>
              </div>
            )}

            {stage === 'loading-trips' && (
              <div className="flex flex-col items-center gap-2 py-6 text-[14px] text-[var(--color-text-secondary)]" role="status">
                <Icon name="refresh" size={22} className="animate-spin" />
                <p className="m-0">{text('Đang tải danh sách chuyến đi của bạn…', 'Loading your trips…')}</p>
              </div>
            )}

            {stage === 'selecting' && (
              <div className="flex flex-col gap-4">
                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-[12px] border border-[var(--color-border)] bg-[var(--status-error-bg)] px-3.5 py-2.5 text-[14px] text-[var(--status-error-fg)]"
                  >
                    {errorMessage}
                  </div>
                )}

                {trips.length > 0 && !showCreateTrip ? (
                  <form onSubmit={proceedToConfirm} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="rec-trip-select">{text('Chọn chuyến đi', 'Choose a trip')}</Label>
                        <Button variant="link" size="sm" onClick={() => setShowCreateTrip(true)} className="h-auto min-h-0 px-0">
                          + {text('Tạo chuyến đi mới', 'Create new trip')}
                        </Button>
                      </div>
                      <Select value={selectedTripId} onValueChange={val => void handleSelectTrip(val)}>
                        <SelectTrigger id="rec-trip-select" className="h-11 w-full">
                          <SelectValue placeholder={text('Chọn chuyến đi', 'Choose a trip')} />
                        </SelectTrigger>
                        <SelectContent>
                          {trips.map(t => (
                            <SelectItem key={rowId(t)} value={rowId(t)}>
                              {`${String(t.name)} (${formatDateLabel(t.start_date)} – ${formatDateLabel(t.end_date)})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {loadingDays ? (
                      <p className="m-0 text-[13px] text-[var(--color-text-secondary)]" role="status">
                        {text('Đang tải các ngày trong chuyến đi…', 'Loading trip days…')}
                      </p>
                    ) : days.length > 0 ? (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="rec-day-select">{text('Chọn ngày tham quan', 'Choose trip day')}</Label>
                        <Select value={selectedDayId} onValueChange={val => void handleSelectDay(val)}>
                          <SelectTrigger id="rec-day-select" className="h-11 w-full">
                            <SelectValue placeholder={text('Chọn ngày tham quan', 'Choose trip day')} />
                          </SelectTrigger>
                          <SelectContent>
                            {days.map((d, idx) => (
                              <SelectItem key={rowId(d)} value={rowId(d)}>
                                {`${text(`Ngày ${idx + 1}`, `Day ${idx + 1}`)} · ${formatDateLabel(d.date)}`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                        <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                          {text('Chuyến đi này chưa có ngày tham quan. Thêm một ngày để tiếp tục:', 'This trip has no days yet. Add a day to continue:')}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Input
                            type="date"
                            aria-label={text('Ngày tham quan', 'Day date')}
                            value={newDayDate}
                            onChange={e => setNewDayDate(e.target.value)}
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            disabled={creatingDay || !newDayDate}
                            onClick={() => void handleQuickAddDay()}
                          >
                            {creatingDay ? text('Đang thêm…', 'Adding…') : text('+ Thêm ngày', '+ Add day')}
                          </Button>
                        </div>
                      </div>
                    )}

                    {alreadyInDay && (
                      <p
                        role="status"
                        className="m-0 flex items-center gap-2 rounded-[10px] bg-[var(--status-warning-bg)] px-3 py-2 text-[13px] text-[var(--status-warning-fg)]"
                      >
                        <Icon name="alert" size={16} className="shrink-0" />
                        <span>
                          {text(
                            'Địa điểm này đã có trong ngày bạn chọn. Bạn vẫn có thể thêm lại nếu muốn.',
                            'This place is already in the selected day.',
                          )}
                        </span>
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
                      <FormField id="add-trip-duration" label={text('Thời lượng (phút)', 'Duration (min)')}>
                        <Input
                          id="add-trip-duration"
                          type="number"
                          min={0}
                          step={15}
                          value={durationMinutes}
                          onChange={e => setDurationMinutes(e.target.value)}
                          required
                        />
                      </FormField>
                      <FormField id="add-trip-note" label={text('Ghi chú cho điểm dừng', 'Visit note')}>
                        <Input
                          id="add-trip-note"
                          type="text"
                          maxLength={1024}
                          value={note}
                          onChange={e => setNote(e.target.value)}
                          required
                        />
                      </FormField>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <Button type="button" variant="outline" onClick={onClose}>
                        {text('Hủy', 'Cancel')}
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        icon="arrow"
                        disabled={!selectedTripId || !selectedDayId || loadingDays}
                      >
                        {text('Tiếp tục xác nhận', 'Review & Confirm')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={e => void handleQuickCreateTrip(e)} className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-[15px] text-[var(--color-heading)]">
                        {text('Tạo nhanh chuyến đi mới', 'Quick create a trip')}
                      </strong>
                      {trips.length > 0 && (
                        <Button variant="link" size="sm" onClick={() => setShowCreateTrip(false)} className="h-auto min-h-0 px-0">
                          {text('Chọn chuyến đi có sẵn', 'Choose existing trip')}
                        </Button>
                      )}
                    </div>
                    <FormField id="quick-trip-name" label={text('Tên chuyến đi', 'Trip name')}>
                      <Input
                        id="quick-trip-name"
                        name="name"
                        required
                        maxLength={200}
                        placeholder={text('Ví dụ: Cuối tuần khám phá Đà Nẵng', 'e.g. Weekend in Da Nang')}
                      />
                    </FormField>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FormField id="quick-trip-start" label={text('Ngày bắt đầu', 'Start date')}>
                        <Input id="quick-trip-start" name="start_date" type="date" required defaultValue={todayIso()} />
                      </FormField>
                      <FormField id="quick-trip-end" label={text('Ngày kết thúc', 'End date')}>
                        <Input id="quick-trip-end" name="end_date" type="date" required defaultValue={todayIso()} />
                      </FormField>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <Button type="button" variant="outline" onClick={onClose}>
                        {text('Hủy', 'Cancel')}
                      </Button>
                      <Button type="submit" variant="primary" disabled={creatingTrip}>
                        {creatingTrip ? text('Đang tạo…', 'Creating…') : text('Tạo chuyến đi', 'Create trip')}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {stage === 'confirming' && selectedTrip && selectedDay && (
              <div className="flex flex-col gap-4">
                <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
                  <p className="m-0 mb-3 text-[14px] font-medium text-[var(--color-heading)]">
                    {text('Xác nhận thêm địa điểm vào lịch trình:', 'Confirm adding this place to your itinerary:')}
                  </p>
                  <dl className="m-0 grid grid-cols-[120px_minmax(0,1fr)] gap-y-2 text-[14px]">
                    <dt className="text-[var(--color-text-secondary)]">{text('Chuyến đi', 'Trip')}</dt>
                    <dd className="m-0 font-semibold text-[var(--color-heading)]">{String(selectedTrip.name)}</dd>
                    <dt className="text-[var(--color-text-secondary)]">{text('Ngày', 'Day')}</dt>
                    <dd className="m-0 font-medium text-[var(--color-text-primary)]">
                      {text(`Ngày ${selectedDayIndex + 1}`, `Day ${selectedDayIndex + 1}`)} · {formatDateLabel(selectedDay.date)}
                    </dd>
                    <dt className="text-[var(--color-text-secondary)]">{text('Thời lượng', 'Duration')}</dt>
                    <dd className="m-0 tabular-nums">{durationMinutes} {text('phút', 'min')}</dd>
                    <dt className="text-[var(--color-text-secondary)]">{text('Ghi chú', 'Note')}</dt>
                    <dd className="m-0">{note}</dd>
                  </dl>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" icon="arrowLeft" onClick={() => setStage('selecting')}>
                    {text('Chỉnh lại', 'Back')}
                  </Button>
                  <Button variant="primary" icon="check" onClick={() => void savePlaceToTrip()}>
                    {text('Xác nhận lưu', 'Confirm & Save')}
                  </Button>
                </div>
              </div>
            )}

            {stage === 'saving' && (
              <div className="flex flex-col items-center gap-2 py-6 text-center" role="status">
                <Icon name="refresh" size={26} className="animate-spin text-[var(--color-link)]" />
                <strong className="text-[15px] text-[var(--color-heading)]">
                  {text('Đang lưu vào chuyến đi…', 'Saving to your trip…')}
                </strong>
                <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                  {text('Vui lòng đợi trong giây lát, không đóng hộp thoại này.', 'Please wait a moment while we update your itinerary.')}
                </p>
              </div>
            )}

            {stage === 'success' && (
              <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
                <Icon name="checkCircle" size={36} className="text-[var(--status-success-fg)]" />
                <strong className="text-[16px] text-[var(--color-heading)]">
                  {text('Đã lưu thành công!', 'Saved to trip!')}
                </strong>
                <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">
                  {text(`“${placeName}” đã được thêm vào chuyến đi của bạn.`, `“${placeName}” has been added to your itinerary.`)}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <Button variant="outline" onClick={onClose}>
                    {text('Tiếp tục xem gợi ý', 'Keep browsing')}
                  </Button>
                  <Button
                    variant="primary"
                    icon="route"
                    onClick={() => {
                      onClose();
                      onOpenTrip();
                    }}
                  >
                    {text('Mở chuyến đi', 'Open trip')}
                  </Button>
                </div>
              </div>
            )}

            {(stage === 'error' || stage === 'conflict') && (
              <div className="flex flex-col items-center gap-3 py-4 text-center" role="alert">
                <Icon name="alert" size={32} className="text-[var(--status-error-fg)]" />
                <strong className="text-[15px] text-[var(--color-heading)]">
                  {stage === 'conflict'
                    ? text('Chuyến đi vừa có thay đổi mới', 'Trip version conflict')
                    : text('Lưu chưa thành công', 'Could not save to trip')}
                </strong>
                <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">{errorMessage}</p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <Button variant="outline" onClick={() => setStage('selecting')}>
                    {text('Chọn lại', 'Change selection')}
                  </Button>
                  {stage === 'conflict' ? (
                    <Button variant="primary" icon="refresh" onClick={() => void handleRefreshAndRetry()}>
                      {text('Cập nhật & Thử lại', 'Refresh & Retry')}
                    </Button>
                  ) : selectedTrip && selectedDayId ? (
                    <Button variant="primary" icon="refresh" onClick={() => void savePlaceToTrip()}>
                      {text('Thử lại', 'Retry')}
                    </Button>
                  ) : (
                    <Button variant="primary" icon="refresh" onClick={() => void loadUserTrips()}>
                      {text('Thử lại', 'Retry')}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
