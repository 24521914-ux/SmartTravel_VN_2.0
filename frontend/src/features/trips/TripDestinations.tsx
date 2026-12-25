import { useEffect, useState, type FormEvent } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import { Button, Card, FormField, Icon, Input } from '../../shared/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';

import { cn } from '../../shared/lib/cn';

interface Props {
  travel: TravelClient;
  trip: Resource;
  busy: boolean;
  compact?: boolean;
  onChanged: () => Promise<unknown>;
}

const idOf = (row: Resource) => String(row.segment_id ?? row.destination_id ?? row.trip_id ?? row.id ?? '');

export function TripDestinations({ travel, trip, busy, compact = false, onChanged }: Props) {
  const { text } = useAppPreferences();
  const { showToast } = useToast();
  const [segments, setSegments] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [selectedDest, setSelectedDest] = useState('');
  const [startDate, setStartDate] = useState(String(trip.start_date ?? ''));
  const [endDate, setEndDate] = useState(String(trip.end_date ?? ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const tripId = idOf(trip);

  async function load() {
    setError('');
    try {
      const [rows, available] = await Promise.all([
        travel.readAll('trip', `/trips/${tripId}/destinations`),
        travel.readAll('catalog', '/destinations'),
      ]);
      setSegments(rows.items);
      setDestinations(available.items);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    void load();
  }, [travel, tripId, trip.version]);

  useEffect(() => {
    setSelectedDest(String(editing?.destination_id ?? ''));
    setStartDate(String(editing?.start_date ?? trip.start_date ?? ''));
    setEndDate(String(editing?.end_date ?? trip.end_date ?? ''));
  }, [editing, trip.start_date, trip.end_date]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selectedDest) {
      setError(text('Vui lòng chọn điểm đến.', 'Please select a destination.'));
      return;
    }
    setSaving(true);
    try {
      await travel.mutate(
        'trip',
        `/trips/${tripId}/destinations${editing ? `/${idOf(editing)}` : ''}`,
        { destination_id: selectedDest, start_date: startDate, end_date: endDate },
        editing ? 'PATCH' : 'POST',
        Number(trip.version),
      );
      setEditing(null);
      await onChanged();
      await load();
      showToast(text('Đã lưu chặng điểm đến.', 'Destination segment saved.'), 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function openEdit(segment: Resource) {
    setSaving(true);
    try {
      setEditing(await travel.read('trip', `/trips/${tripId}/destinations/${idOf(segment)}`));
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(segment: Resource) {
    setSaving(true);
    try {
      await travel.mutate(
        'trip',
        `/trips/${tripId}/destinations/${idOf(segment)}`,
        undefined,
        'DELETE',
        Number(trip.version),
      );
      if (editing && idOf(editing) === idOf(segment)) setEditing(null);
      await onChanged();
      await load();
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const content = (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Icon name="pin" size={16} className="text-[var(--color-link)]" />
          <h3 className={cn('m-0 font-bold text-[var(--color-heading)]', compact ? 'text-[14px] leading-[20px]' : 'text-[16px] leading-[24px]')}>
            {text('Chặng điểm đến', 'Destination segments')}
          </h3>
        </div>

        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] text-[var(--status-error-fg)]">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              {text('Thử lại', 'Retry')}
            </Button>
          </div>
        )}

        <form onSubmit={e => void save(e)} className={cn('grid grid-cols-1 gap-3', compact ? 'sm:grid-cols-2' : 'sm:grid-cols-4 sm:items-end')}>
          <FormField id="tp-segment-dest" label={text('Điểm đến', 'Destination')} className="sm:col-span-2">
            <Select value={selectedDest} onValueChange={setSelectedDest}>
              <SelectTrigger id="tp-segment-dest" aria-label={text('Điểm đến của chặng', 'Segment destination')}>
                <SelectValue placeholder={text('Chọn điểm đến', 'Choose destination')} />
              </SelectTrigger>
              <SelectContent>
                {destinations.map(row => {
                  const id = idOf(row);
                  if (!id) return null;
                  return (
                    <SelectItem key={id} value={id}>
                      {String(row.name_vi ?? row.name ?? id)}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id="tp-segment-start" label={text('Từ ngày', 'Start')}>
            <Input
              id="tp-segment-start"
              type="date"
              min={String(trip.start_date ?? '')}
              max={String(trip.end_date ?? '')}
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              required
            />
          </FormField>

          <FormField id="tp-segment-end" label={text('Đến ngày', 'End')}>
            <Input
              id="tp-segment-end"
              type="date"
              min={String(trip.start_date ?? '')}
              max={String(trip.end_date ?? '')}
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              required
            />
          </FormField>

          <div className={cn('flex flex-wrap gap-2', compact ? 'sm:col-span-2' : 'sm:col-span-4')}>
            <Button type="submit" variant="secondary" size="sm" disabled={busy || saving}>
              {editing
                ? text('Lưu chặng điểm đến', 'Save segment')
                : text('Thêm chặng điểm đến', 'Add segment')}
            </Button>
            {editing && (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                {text('Hủy sửa', 'Cancel')}
              </Button>
            )}
          </div>
        </form>

        {segments.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
            {text('Chưa có chặng điểm đến nào.', 'No destination segments yet.')}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {segments.map(row => {
              const matched = destinations.find(d => idOf(d) === String(row.destination_id));
              const destName = String(matched?.name_vi ?? matched?.name ?? row.destination_id);
              return (
                <div
                  key={idOf(row)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2"
                >
                  <span className="min-w-0 break-words text-[13px] text-[var(--color-text-primary)]">
                    <strong>{destName}</strong> · {String(row.start_date)} – {String(row.end_date)}
                  </span>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={busy || saving} onClick={() => void openEdit(row)}>
                      {text('Sửa', 'Edit')}
                    </Button>
                    <Button variant="subtle" size="sm" disabled={busy || saving} onClick={() => void remove(row)}>
                      {text('Xóa', 'Delete')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
  );

  return compact ? content : <Card className="p-5">{content}</Card>;
}
