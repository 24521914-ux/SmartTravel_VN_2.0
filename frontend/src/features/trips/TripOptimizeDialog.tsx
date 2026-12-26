import { useEffect, useState } from 'react';
import type { TravelClient } from '../../shared/api';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Badge, Button, Icon } from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import { formatDurationShort } from './tripDateUtils';

export interface OptimizeSummary {
  total_distance_m: number | null;
  total_duration_seconds: number | null;
  total_wait_minutes: number;
  warning_count: number;
}

export interface OptimizeDayResult {
  improved: boolean;
  algorithm: 'EXACT' | 'HEURISTIC';
  before: OptimizeSummary;
  after: OptimizeSummary;
  proposed_item_ids: string[];
  credits_used: number;
}

export interface TripOptimizeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  travel: TravelClient;
  tripId: string;
  dayId: string;
  itemNameById: Map<string, string>;
  disabled?: boolean;
  onApplyOrder: (proposedItemIds: string[]) => Promise<boolean>;
}

function formatKm(meters: number | null, locale: 'vi' | 'en'): string {
  if (meters === null || !Number.isFinite(meters)) return '—';
  return `${(meters / 1000).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 })} km`;
}

function formatTravelDuration(seconds: number | null, locale: 'vi' | 'en'): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  return formatDurationShort(Math.round(seconds / 60), locale) ?? '0p';
}

export function TripOptimizeDialog({
  open,
  onOpenChange,
  travel,
  tripId,
  dayId,
  itemNameById,
  disabled = false,
  onApplyOrder,
}: TripOptimizeDialogProps) {
  const { locale, text } = useAppPreferences();
  const [keepFirst, setKeepFirst] = useState(false);
  const [keepLast, setKeepLast] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<OptimizeDayResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setErrorMsg('');
    setLoading(false);
    setApplying(false);
  }, [open, dayId]);

  async function handleOptimize() {
    if (!tripId || !dayId || loading || applying) return;
    setLoading(true);
    setErrorMsg('');
    setResult(null);
    try {
      const response = await travel.mutate<OptimizeDayResult>(
        'trip',
        `/trips/${tripId}/days/${dayId}/optimize`,
        { keep_first: keepFirst, keep_last: keepLast },
        'POST',
      );
      setResult(response);
    } catch {
      setErrorMsg(
        text(
          'Chưa tối ưu được lúc này, lịch trình của bạn vẫn được giữ nguyên.',
          'Could not optimize right now. Your itinerary has been kept unchanged.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleApply() {
    if (!result || !result.improved || applying) return;
    setApplying(true);
    try {
      const ok = await onApplyOrder(result.proposed_item_ids);
      if (ok) onOpenChange(false);
    } finally {
      setApplying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={text('Đóng hộp thoại', 'Close dialog')}
        className="max-w-[560px]"
        data-testid="trip-optimize-dialog"
      >
        <DialogHeader>
          <DialogTitle>{text('Tối ưu lộ trình trong ngày', 'Optimize daily route')}</DialogTitle>
          <DialogDescription>
            {text(
              'Hệ thống chỉ đề xuất thứ tự mới. Lịch trình của bạn chỉ thay đổi khi bạn nhấn “Áp dụng”. Điểm đã khóa luôn giữ nguyên vị trí.',
              'This only proposes a new order. Your itinerary changes only when you click “Apply”. Locked stops always stay pinned.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-medium text-[var(--color-text-primary)]">
              <Checkbox
                id="optimize-keep-first"
                checked={keepFirst}
                disabled={loading || applying}
                onCheckedChange={checked => setKeepFirst(checked === true)}
              />
              <span>{text('Giữ điểm đầu', 'Keep first stop')}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-[14px] font-medium text-[var(--color-text-primary)]">
              <Checkbox
                id="optimize-keep-last"
                checked={keepLast}
                disabled={loading || applying}
                onCheckedChange={checked => setKeepLast(checked === true)}
              />
              <span>{text('Giữ điểm cuối', 'Keep last stop')}</span>
            </label>
          </div>

          {!result && (
            <Button
              type="button"
              variant="primary"
              loading={loading}
              disabled={disabled || loading || applying}
              data-testid="optimize-run-btn"
              onClick={() => void handleOptimize()}
            >
              <Icon name="sparkle" size={16} />
              <span>{text('Tìm đề xuất tối ưu', 'Find optimal order')}</span>
            </Button>
          )}

          {errorMsg && (
            <p
              role="alert"
              data-testid="optimize-error"
              className="m-0 flex items-start gap-2 rounded-[12px] bg-[var(--status-error-bg)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--status-error-fg)]"
            >
              <Icon name="warning" size={16} className="mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </p>
          )}

          {result && (
            <div className="flex flex-col gap-3" data-testid="optimize-comparison">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[14px] text-[var(--color-heading)]">
                  {text('So sánh trước và sau', 'Before vs after')}
                </strong>
                {result.algorithm === 'HEURISTIC' && (
                  <span data-testid="optimize-heuristic-badge" className="inline-flex">
                    <Badge variant="info">
                      {text('Đề xuất tốt', 'Good proposal')}
                    </Badge>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                  <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
                    {text('Hiện tại', 'Current')}
                  </span>
                  <span className="text-[15px] font-bold tabular-nums text-[var(--color-heading)]">
                    {formatKm(result.before.total_distance_m, locale)}
                  </span>
                  <span className="text-[13px] tabular-nums text-[var(--color-text-primary)]">
                    {text('Di chuyển:', 'Travel:')} {formatTravelDuration(result.before.total_duration_seconds, locale)}
                  </span>
                  <span className="text-[13px] tabular-nums text-[var(--color-text-secondary)]">
                    {text('Cảnh báo:', 'Warnings:')} {result.before.warning_count}
                  </span>
                </div>

                <div
                  className={
                    result.improved
                      ? 'flex flex-col gap-1.5 rounded-[14px] border border-[var(--color-link)] bg-[var(--selection-bg)] p-3'
                      : 'flex flex-col gap-1.5 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-3'
                  }
                >
                  <span className="text-[12px] font-semibold text-[var(--color-link)]">
                    {text('Đề xuất mới', 'Proposed')}
                  </span>
                  <span className="text-[15px] font-bold tabular-nums text-[var(--color-heading)]">
                    {formatKm(result.after.total_distance_m, locale)}
                  </span>
                  <span className="text-[13px] tabular-nums text-[var(--color-text-primary)]">
                    {text('Di chuyển:', 'Travel:')} {formatTravelDuration(result.after.total_duration_seconds, locale)}
                  </span>
                  <span className="text-[13px] tabular-nums text-[var(--color-text-secondary)]">
                    {text('Cảnh báo:', 'Warnings:')} {result.after.warning_count}
                  </span>
                </div>
              </div>

              {!result.improved ? (
                <p
                  role="status"
                  data-testid="optimize-no-improvement"
                  className="m-0 rounded-[12px] bg-[var(--status-info-bg)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--status-info-fg)]"
                >
                  {text(
                    'Lịch trình hiện tại đã tối ưu theo điều kiện đã chọn.',
                    'Your current order is already optimal for the selected constraints.',
                  )}
                </p>
              ) : (
                <ol className="m-0 flex max-h-[200px] list-none flex-col gap-1.5 overflow-y-auto rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                  {result.proposed_item_ids.map((id, index) => (
                    <li key={id} className="flex items-center gap-2 text-[13px] text-[var(--color-text-primary)]">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand-navy)] text-[11px] font-bold tabular-nums text-[var(--footer-fg)] dark:bg-[var(--color-link)] dark:text-[var(--brand-navy)]">
                        {index + 1}
                      </span>
                      <span className="truncate">{itemNameById.get(id) ?? id}</span>
                    </li>
                  ))}
                </ol>
              )}

              <Button
                type="button"
                variant="subtle"
                size="sm"
                loading={loading}
                disabled={disabled || loading || applying}
                className="self-start"
                onClick={() => void handleOptimize()}
              >
                <Icon name="refresh" size={14} />
                <span>{text('Tính lại theo tùy chọn', 'Re-run with options')}</span>
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="mt-4">
          <Button
            type="button"
            variant="outline"
            disabled={applying}
            data-testid="optimize-keep-btn"
            onClick={() => onOpenChange(false)}
          >
            {text('Giữ như cũ', 'Keep as is')}
          </Button>
          {result?.improved && (
            <Button
              type="button"
              variant="primary"
              loading={applying}
              disabled={disabled || applying}
              data-testid="optimize-apply-btn"
              onClick={() => void handleApply()}
            >
              {text('Áp dụng', 'Apply')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
