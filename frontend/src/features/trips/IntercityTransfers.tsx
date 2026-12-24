import { useEffect, useState, type FormEvent } from 'react';
import type { Resource, TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Card, FormField, Icon } from '../../shared/ui';
import { ConfirmDialog } from '../../shared/patterns/ConfirmDialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { cn } from '../../shared/lib/cn';
import { placeName, rowId } from './TripMap';
import { formatTripError, type MutateOutcome, type TripOperation } from './hooks/useTripWorkspace';

interface IntercityTransfersProps {
  travel: TravelClient;
  trip: Resource;
  disabled: boolean;
  compact?: boolean;
  mutate: (op: TripOperation) => Promise<MutateOutcome>;
}

export function IntercityTransfers({ travel, trip, disabled, compact = false, mutate }: IntercityTransfersProps) {
  const { locale, text } = useAppPreferences();
  const [items, setItems] = useState<Resource[]>([]);
  const [transfers, setTransfers] = useState<Resource[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Resource | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [mode, setMode] = useState('DRIVE');
  const [pendingDelete, setPendingDelete] = useState<Resource | null>(null);

  const tripId = rowId(trip);
  const base = `/trips/${tripId}/transfers`;

  useEffect(() => {
    let active = true;
    void Promise.all([
      travel.readAll('trip', base),
      travel.readAll('trip', `/trips/${tripId}/days`).then(async data => {
        const endpoints: Resource[] = [];
        const concurrency = Math.min(3, data.items.length || 1);
        let idx = 0;
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            while (idx < data.items.length) {
              const d = data.items[idx++];
              const page = await travel.readAll('trip', `/trips/${tripId}/days/${rowId(d)}/items`);
              endpoints.push(...page.items);
            }
          }),
        );
        return endpoints;
      }),
    ])
      .then(([rows, endpoints]) => {
        if (!active) return;
        setTransfers(rows.items);
        setItems(endpoints);
        setError('');
      })
      .catch(cause => {
        if (active) setError(formatTripError(cause, locale));
      });
    return () => { active = false; };
  }, [travel, tripId, trip.version, base, locale]);

  useEffect(() => {
    setFromId(String(editing?.from_item_id ?? ''));
    setToId(String(editing?.to_item_id ?? ''));
    setMode(String(editing?.mode ?? 'DRIVE'));
  }, [editing]);

  const modeLabel = (val: string) => {
    const map: Record<string, string> = {
      DRIVE: text('Ô tô', 'Drive'),
      WALK: text('Đi bộ', 'Walk'),
      BICYCLE: text('Xe đạp', 'Bicycle'),
      TRANSIT: text('Công cộng', 'Transit'),
    };
    return map[val] ?? val;
  };

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fromId || !toId) {
      setError(text('Chọn đủ điểm đi và điểm đến.', 'Select both origin and destination.'));
      return;
    }
    if (fromId === toId) {
      setError(text('Chọn hai điểm khác nhau.', 'Select two different stops.'));
      return;
    }
    setError('');
    void mutate({
      tripId,
      path: `${base}${editing ? `/${String(editing.transfer_id)}` : ''}`,
      method: editing ? 'PATCH' : 'POST',
      body: { from_item_id: fromId, to_item_id: toId, mode },
      after: () => setEditing(null),
    });
  }

  const content = (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className={cn('m-0 flex items-center gap-2 font-bold text-[var(--color-heading)]', compact ? 'text-[14px] leading-[20px]' : 'text-[16px]')}>
            <Icon name="route" size={16} className="text-[var(--color-link)]" />
            <span>{text('Chặng di chuyển riêng / liên tỉnh', 'Custom & intercity transfers')}</span>
          </h3>
          <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
            {text(
              'Các chặng liền nhau trong ngày được tính tự động ở Lịch trình.',
              'Consecutive legs within a day are managed automatically on the itinerary.',
            )}
          </p>
        </div>

        {error && (
          <p role="alert" className="m-0 rounded-[12px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] text-[var(--status-error-fg)]">
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className={cn('grid grid-cols-1 gap-3', compact ? 'sm:grid-cols-2' : 'sm:grid-cols-3 sm:items-end')}>
          <FormField id="tp-transfer-from" label={text('Điểm đi', 'From')}>
            <Select value={fromId} onValueChange={setFromId}>
              <SelectTrigger id="tp-transfer-from">
                <SelectValue placeholder={text('Chọn điểm', 'Choose stop')} />
              </SelectTrigger>
              <SelectContent>
                {items.map(it => (
                  <SelectItem key={rowId(it)} value={rowId(it)}>{placeName(it)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id="tp-transfer-to" label={text('Điểm đến', 'To')}>
            <Select value={toId} onValueChange={setToId}>
              <SelectTrigger id="tp-transfer-to">
                <SelectValue placeholder={text('Chọn điểm', 'Choose stop')} />
              </SelectTrigger>
              <SelectContent>
                {items.map(it => (
                  <SelectItem key={rowId(it)} value={rowId(it)}>{placeName(it)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id="tp-transfer-mode" label={text('Phương tiện', 'Mode')} className={compact ? 'sm:col-span-2' : undefined}>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger id="tp-transfer-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="DRIVE">{text('Ô tô', 'Drive')}</SelectItem>
                <SelectItem value="WALK">{text('Đi bộ', 'Walk')}</SelectItem>
                <SelectItem value="BICYCLE">{text('Xe đạp', 'Bicycle')}</SelectItem>
                <SelectItem value="TRANSIT">{text('Công cộng', 'Transit')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          <div className={cn('flex flex-wrap gap-2', compact ? 'sm:col-span-2' : 'sm:col-span-3')}>
            <Button type="submit" variant="secondary" size="sm" disabled={disabled || items.length < 2}>
              {editing ? text('Cập nhật chặng', 'Update transfer') : text('Thêm chặng riêng', 'Add transfer')}
            </Button>
            {editing && (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                {text('Hủy chỉnh sửa', 'Cancel')}
              </Button>
            )}
          </div>
        </form>

        {transfers.length > 0 && (
          <div className="flex flex-col gap-2">
            {transfers.map(row => (
              <div
                key={String(row.transfer_id)}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-[13px]"
              >
                <span className="min-w-0 break-words text-[var(--color-text-primary)]">
                  {placeName(items.find(i => rowId(i) === String(row.from_item_id)) ?? {})}
                  {' → '}
                  {placeName(items.find(i => rowId(i) === String(row.to_item_id)) ?? {})}
                  {' · '}
                  {modeLabel(String(row.mode ?? 'DRIVE'))}
                  {' · '}
                  {row.distance_m == null
                    ? text('Chưa có khoảng cách', 'Distance unknown')
                    : `${Number(row.distance_m).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} m`}
                  {row.fallback ? text(' (đường chim bay)', ' (straight-line)') : ''}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={disabled} onClick={() => setEditing(row)}>
                    {text('Sửa', 'Edit')}
                  </Button>
                  <Button variant="subtle" size="sm" disabled={disabled} onClick={() => setPendingDelete(row)}>
                    {text('Xóa', 'Delete')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={open => { if (!open) setPendingDelete(null); }}
        destructive
        title={text('Xóa chặng di chuyển riêng?', 'Delete custom transfer?')}
        description={text('Thao tác này sẽ gỡ chặng khỏi chuyến đi.', 'This will remove the transfer from your trip.')}
        confirmLabel={text('Xóa', 'Delete')}
        cancelLabel={text('Hủy', 'Cancel')}
        onConfirm={() => {
          if (!pendingDelete) return;
          void mutate({
            tripId,
            path: `${base}/${String(pendingDelete.transfer_id)}`,
            method: 'DELETE',
          });
          setPendingDelete(null);
        }}
      />
      </div>
  );

  return compact ? content : <Card className="p-5">{content}</Card>;
}
