import { useEffect, useRef, useState } from 'react';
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
import { formatDateDayMonth } from './tripDateUtils';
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
  const [note, setNote] = useState(typeof item.note === 'string' ? item.note : '');
  const [durationError, setDurationError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const touched = useRef<Set<string>>(new Set());
  const prevItemIdRef = useRef(itemId);
  const lastServerDurRef = useRef(item.duration_minutes == null ? '' : String(item.duration_minutes));
  const lastServerNoteRef = useRef(typeof item.note === 'string' ? item.note : '');

  useEffect(() => {
    const serverDur = item.duration_minutes == null ? '' : String(item.duration_minutes);
    const serverNote = typeof item.note === 'string' ? item.note : '';
    const switchedItem = prevItemIdRef.current !== itemId;
    prevItemIdRef.current = itemId;
    if (switchedItem) {
      setDuration(serverDur);
      setNote(serverNote);
      setDurationError('');
      touched.current.clear();
      lastServerDurRef.current = serverDur;
      lastServerNoteRef.current = serverNote;
      return;
    }
    setDuration(curr => (curr === lastServerDurRef.current && !touched.current.has('duration') ? serverDur : curr));
    setNote(curr => (curr === lastServerNoteRef.current && !touched.current.has('note') ? serverNote : curr));
    lastServerDurRef.current = serverDur;
    lastServerNoteRef.current = serverNote;
  }, [itemId, item.duration_minutes, item.note]);

  function handleDurationChange(val: string) {
    setDuration(val);
    setDurationError('');
    touched.current.add('duration');
    onMarkDirty(itemId, true);
  }

  function handleNoteChange(val: string) {
    setNote(val);
    touched.current.add('note');
    onMarkDirty(itemId, true);
  }

  function saveDraft() {
    if (locked || disabled) return;
    const touchedDur = touched.current.has('duration');
    const touchedNote = touched.current.has('note');
    if (!touchedDur && !touchedNote) return;

    const body: Resource = {};
    if (touchedDur) {
      const trimmed = duration.trim();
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
    if (touchedNote) {
      const trimmedNote = note.trim();
      if (trimmedNote) {
        body.note = trimmedNote;
      }
    }
    if (Object.keys(body).length === 0) {
      touched.current.clear();
      return;
    }
    setDurationError('');
    touched.current.clear();
    void onSaveItem(itemId, body);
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
          onBlur={saveDraft}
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
          onBlur={saveDraft}
          placeholder={text('Lưu ý đặt vé, ăn uống, gửi xe…', 'Tickets, dining tips, parking…')}
        />
      </FormField>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" disabled={locked || disabled} onClick={saveDraft}>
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
