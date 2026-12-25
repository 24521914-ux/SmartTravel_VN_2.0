import { useEffect, useRef, useState, type FocusEvent } from 'react';
import type { Resource } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, FormField, Icon, Input, Textarea } from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { ConfirmDialog } from '../../shared/patterns/ConfirmDialog';
import { formatDateDayMonth, type ActivityType } from './tripDateUtils';
import { placeName, rowId, snapshot } from './TripMap';
import type { MutateOutcome } from './hooks/useTripWorkspace';

export interface TripStopSheetProps {
  item: Resource;
  days?: Resource[];
  currentDayId?: string;
  disabled: boolean;
  onSaveItem: (itemId: string, body: Resource) => Promise<MutateOutcome>;
  onMarkDirty: (itemId: string, isDirty: boolean) => void;
  onToggleLock: (item: Resource) => Promise<MutateOutcome>;
  onRefreshSnapshots: () => Promise<MutateOutcome>;
  onRemoveItem: (itemId: string) => Promise<MutateOutcome>;
  onMoveToDay?: (targetDayId: string) => void;
}

const normalizeTime = (raw: unknown): string => {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed.length >= 5 ? trimmed.slice(0, 5) : '';
};

const normalizeActivity = (raw: unknown): ActivityType => {
  const val = String(raw ?? 'VISIT').toUpperCase();
  if (val === 'BREAKFAST' || val === 'LUNCH' || val === 'DINNER' || val === 'CAFE' || val === 'STAY') {
    return val;
  }
  return 'VISIT';
};

export function TripStopSheet({
  item,
  days = [],
  currentDayId = '',
  disabled,
  onSaveItem,
  onMarkDirty,
  onToggleLock,
  onRefreshSnapshots,
  onRemoveItem,
  onMoveToDay,
}: TripStopSheetProps) {
  const { locale, text } = useAppPreferences();
  const itemId = rowId(item);
  const snap = snapshot(item);
  const locked = Boolean(item.locked);

  const [duration, setDuration] = useState(item.duration_minutes == null ? '' : String(item.duration_minutes));
  const [plannedStart, setPlannedStart] = useState(normalizeTime(item.planned_start));
  const [activityType, setActivityType] = useState<ActivityType>(normalizeActivity(item.activity_type));
  const [note, setNote] = useState(typeof item.note === 'string' ? item.note : '');
  const [durationError, setDurationError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const touched = useRef<Set<string>>(new Set());
  const prevItemIdRef = useRef(itemId);
  const lastServerDurRef = useRef(item.duration_minutes == null ? '' : String(item.duration_minutes));
  const lastServerPlannedRef = useRef(normalizeTime(item.planned_start));
  const lastServerActivityRef = useRef<ActivityType>(normalizeActivity(item.activity_type));
  const lastServerNoteRef = useRef(typeof item.note === 'string' ? item.note : '');

  const durationRef = useRef(duration);
  const plannedRef = useRef(plannedStart);
  const activityRef = useRef(activityType);
  const noteRef = useRef(note);
  durationRef.current = duration;
  plannedRef.current = plannedStart;
  activityRef.current = activityType;
  noteRef.current = note;

  useEffect(() => {
    const serverDur = item.duration_minutes == null ? '' : String(item.duration_minutes);
    const serverPlanned = normalizeTime(item.planned_start);
    const serverActivity = normalizeActivity(item.activity_type);
    const serverNote = typeof item.note === 'string' ? item.note : '';
    const switchedItem = prevItemIdRef.current !== itemId;
    prevItemIdRef.current = itemId;
    if (switchedItem) {
      setDuration(serverDur);
      setPlannedStart(serverPlanned);
      setActivityType(serverActivity);
      setNote(serverNote);
      setDurationError('');
      touched.current.clear();
      lastServerDurRef.current = serverDur;
      lastServerPlannedRef.current = serverPlanned;
      lastServerActivityRef.current = serverActivity;
      lastServerNoteRef.current = serverNote;
      return;
    }
    setDuration(curr => (curr === lastServerDurRef.current && !touched.current.has('duration') ? serverDur : curr));
    setPlannedStart(curr => (curr === lastServerPlannedRef.current && !touched.current.has('planned_start') ? serverPlanned : curr));
    setActivityType(curr => (curr === lastServerActivityRef.current && !touched.current.has('activity_type') ? serverActivity : curr));
    setNote(curr => (curr === lastServerNoteRef.current && !touched.current.has('note') ? serverNote : curr));
    lastServerDurRef.current = serverDur;
    lastServerPlannedRef.current = serverPlanned;
    lastServerActivityRef.current = serverActivity;
    lastServerNoteRef.current = serverNote;
  }, [itemId, item.duration_minutes, item.planned_start, item.activity_type, item.note]);

  function handleDurationChange(val: string) {
    setDuration(val);
    durationRef.current = val;
    setDurationError('');
    touched.current.add('duration');
    onMarkDirty(itemId, true);
  }

  function handlePlannedStartChange(val: string) {
    setPlannedStart(val);
    plannedRef.current = val;
    touched.current.add('planned_start');
    onMarkDirty(itemId, true);
  }

  function handleClearPlannedStart() {
    setPlannedStart('');
    plannedRef.current = '';
    touched.current.add('planned_start');
    onMarkDirty(itemId, true);
  }

  function handleActivityTypeChange(val: string) {
    const next = normalizeActivity(val);
    setActivityType(next);
    activityRef.current = next;
    touched.current.add('activity_type');
    onMarkDirty(itemId, true);
  }

  function handleNoteChange(val: string) {
    setNote(val);
    noteRef.current = val;
    touched.current.add('note');
    onMarkDirty(itemId, true);
  }

  function handleFieldBlur(event: FocusEvent<HTMLElement>) {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && event.currentTarget.closest('[data-stop-fields]')?.contains(nextTarget)) {
      return;
    }
    if (
      nextTarget &&
      event.currentTarget
        .closest('[role="dialog"]')
        ?.querySelector('[data-testid="stop-save-btn"]')
        ?.contains(nextTarget)
    ) {
      return;
    }
    void saveDraft();
  }

  async function saveDraft() {
    if (locked || disabled) return;
    const touchedDur = touched.current.has('duration');
    const touchedPlanned = touched.current.has('planned_start');
    const touchedActivity = touched.current.has('activity_type');
    const touchedNote = touched.current.has('note');
    if (!touchedDur && !touchedPlanned && !touchedActivity && !touchedNote) return;

    const sentDur = durationRef.current;
    const sentPlanned = plannedRef.current;
    const sentActivity = activityRef.current;
    const sentNote = noteRef.current;

    const body: Resource = {};
    if (touchedDur) {
      const trimmed = sentDur.trim();
      if (trimmed === '') {
        setDurationError(
          text(
            'Thời lượng phải là số nguyên từ 0 đến 1440 phút.',
            'Duration must be an integer between 0 and 1440 minutes.',
          ),
        );
        onMarkDirty(itemId, true);
        return;
      }
      const num = Number(trimmed);
      if (!Number.isInteger(num) || num < 0 || num > 1440) {
        setDurationError(
          text(
            'Thời lượng phải là số nguyên từ 0 đến 1440 phút.',
            'Duration must be an integer between 0 and 1440 minutes.',
          ),
        );
        onMarkDirty(itemId, true);
        return;
      }
      body.duration_minutes = num;
    }
    if (touchedPlanned) {
      const trimmedPlanned = sentPlanned.trim();
      body.planned_start = trimmedPlanned ? trimmedPlanned.slice(0, 5) : null;
    }
    if (touchedActivity) {
      body.activity_type = sentActivity;
    }
    if (touchedNote) {
      body.note = sentNote.trim();
    }
    if (Object.keys(body).length === 0) {
      touched.current.clear();
      return;
    }
    setDurationError('');
    const outcome = await onSaveItem(itemId, body);
    if (outcome.ok) {
      if (touchedDur && durationRef.current === sentDur) touched.current.delete('duration');
      if (touchedPlanned && plannedRef.current === sentPlanned) touched.current.delete('planned_start');
      if (touchedActivity && activityRef.current === sentActivity) touched.current.delete('activity_type');
      if (touchedNote && noteRef.current === sentNote) touched.current.delete('note');
      if (touched.current.size > 0) onMarkDirty(itemId, true);
    } else {
      onMarkDirty(itemId, true);
    }
  }

  const lat = snap.latitude != null ? Number(snap.latitude) : NaN;
  const lon = snap.longitude != null ? Number(snap.longitude) : NaN;
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="m-0 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
            {placeName(item)}
          </h3>
          {locked && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--status-warning-fg)]">
              <Icon name="lock" size={12} />
              {text('Đã khóa', 'Locked')}
            </span>
          )}
        </div>
        {typeof snap.address === 'string' && snap.address && (
          <p className="m-0 flex items-center gap-1.5 text-[13px] text-[var(--color-text-secondary)]">
            <Icon name="pin" size={14} className="shrink-0" />
            <span>{snap.address}</span>
          </p>
        )}
      </div>

      {days.length > 0 && currentDayId && onMoveToDay && (
        <FormField
          id={`stop-day-${itemId}`}
          label={text('Ngày', 'Day')}
          helperText={
            locked
              ? text(
                  'Mở khóa điểm dừng trước khi chuyển sang ngày khác',
                  'Unlock this stop before moving it to another day',
                )
              : undefined
          }
        >
          <Select
            value={currentDayId}
            disabled={locked || disabled || days.length <= 1}
            onValueChange={val => {
              if (val && val !== currentDayId) onMoveToDay(val);
            }}
          >
            <SelectTrigger id={`stop-day-${itemId}`} aria-label={text('Ngày', 'Day')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {days.map((d, idx) => {
                const did = rowId(d);
                return (
                  <SelectItem key={did} value={did}>
                    {text(
                      `Ngày ${idx + 1} · ${formatDateDayMonth(d.date, locale)}`,
                      `Day ${idx + 1} · ${formatDateDayMonth(d.date, locale)}`,
                    )}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </FormField>
      )}

      <div data-stop-fields className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField
          id={`stop-planned-start-${itemId}`}
          label={text('Giờ cố định (tùy chọn)', 'Planned start (optional)')}
        >
          <div className="flex items-center gap-1.5">
            <Input
              id={`stop-planned-start-${itemId}`}
              type="time"
              disabled={locked || disabled}
              value={plannedStart}
              onChange={e => handlePlannedStartChange(e.target.value)}
              onBlur={handleFieldBlur}
            />
            {plannedStart && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={locked || disabled}
                aria-label={text('Xóa giờ cố định', 'Clear planned start')}
                onClick={handleClearPlannedStart}
              >
                <Icon name="x" size={14} />
              </Button>
            )}
          </div>
        </FormField>

        <FormField
          id={`stop-activity-${itemId}`}
          label={text('Loại hoạt động', 'Activity type')}
        >
          <Select
            value={activityType}
            disabled={locked || disabled}
            onValueChange={handleActivityTypeChange}
          >
            <SelectTrigger id={`stop-activity-${itemId}`} aria-label={text('Loại hoạt động', 'Activity type')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="VISIT">{text('Tham quan', 'Visit')}</SelectItem>
              <SelectItem value="BREAKFAST">{text('Bữa sáng', 'Breakfast')}</SelectItem>
              <SelectItem value="LUNCH">{text('Bữa trưa', 'Lunch')}</SelectItem>
              <SelectItem value="DINNER">{text('Bữa tối', 'Dinner')}</SelectItem>
              <SelectItem value="CAFE">{text('Cà phê', 'Cafe')}</SelectItem>
              <SelectItem value="STAY">{text('Lưu trú', 'Stay')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </div>

      <FormField
        id={`stop-duration-${itemId}`}
        label={text('Thời lượng dự kiến (phút)', 'Planned duration (minutes)')}
        error={durationError}
      >
        <Input
          id={`stop-duration-${itemId}`}
          type="number"
          step={1}
          min={0}
          max={1440}
          disabled={locked || disabled}
          value={duration}
          onChange={e => handleDurationChange(e.target.value)}
          onBlur={handleFieldBlur}
          placeholder={text('Ví dụ: 90', 'e.g. 90')}
        />
      </FormField>

      <FormField
        id={`stop-note-${itemId}`}
        label={text('Ghi chú điểm dừng', 'Stop note')}
      >
        <Textarea
          id={`stop-note-${itemId}`}
          rows={4}
          disabled={locked || disabled}
          value={note}
          onChange={e => handleNoteChange(e.target.value)}
          onBlur={handleFieldBlur}
          placeholder={text('Lưu ý đặt vé, ăn uống, gửi xe…', 'Tickets, dining tips, parking…')}
        />
      </FormField>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button data-testid="stop-save-btn" variant="primary" size="sm" disabled={locked || disabled} onClick={() => void saveDraft()}>
          {text('Lưu thay đổi', 'Save changes')}
        </Button>
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => void onToggleLock(item)}>
          <Icon name={locked ? 'unlock' : 'lock'} size={15} />
          <span>{locked ? text('Mở khóa điểm dừng', 'Unlock stop') : text('Khóa điểm dừng', 'Lock stop')}</span>
        </Button>
      </div>

      <div className="h-px bg-[var(--color-border)]" />

      <div className="flex flex-col gap-2">
        <Button
          variant="outline"
          size="sm"
          className="justify-start"
          disabled={disabled}
          onClick={() => void onRefreshSnapshots()}
        >
          <Icon name="refresh" size={15} />
          <span>{text('Cập nhật thông tin địa điểm', 'Refresh place info')}</span>
        </Button>

        {hasCoords && (
          <Button variant="outline" size="sm" className="justify-start" asChild>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`}
              target="_blank"
              rel="noreferrer"
            >
              <Icon name="route" size={15} />
              <span>{text('Mở chỉ đường trên Google Maps', 'Open directions in Google Maps')}</span>
            </a>
          </Button>
        )}

        <Button
          variant="danger"
          size="sm"
          className="justify-start"
          disabled={locked || disabled}
          onClick={() => setConfirmRemove(true)}
        >
          <Icon name="trash" size={15} />
          <span>{text('Xóa điểm dừng khỏi ngày', 'Remove stop from day')}</span>
        </Button>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        destructive
        title={text('Xóa điểm dừng này?', 'Remove this stop?')}
        description={text(
          `“${placeName(item)}” sẽ được gỡ khỏi ngày hiện tại.`,
          `“${placeName(item)}” will be removed from this day.`,
        )}
        confirmLabel={text('Xóa điểm dừng', 'Remove stop')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          void onRemoveItem(itemId);
          setConfirmRemove(false);
        }}
      />
    </div>
  );
}
