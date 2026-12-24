import type { ReactNode } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Badge, Button } from '../ui';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../ui/Sheet';

export interface FilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  appliedCount?: number;
  resultCount?: number;
  onReset?: () => void;
  applyDisabled?: boolean;
  applyLabel?: string;
  resetLabel?: string;
  className?: string;
  children: ReactNode;
}

export function FilterSheet({
  open,
  onOpenChange,
  title,
  description,
  appliedCount = 0,
  resultCount,
  onReset,
  applyDisabled = false,
  applyLabel,
  resetLabel,
  className,
  children,
}: FilterSheetProps) {
  const { text } = useAppPreferences();

  const resolvedApplyLabel =
    applyLabel ??
    (typeof resultCount === 'number'
      ? text(`Xem ${resultCount} địa điểm`, `Show ${resultCount} places`)
      : text('Áp dụng bộ lọc', 'Apply filters'));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        closeLabel={text('Đóng bộ lọc', 'Close filters')}
        className={cn('flex h-full w-[min(460px,100vw)] flex-col gap-0 p-0', className)}
        data-ui-v2
      >
        <SheetHeader className="mb-0 border-b border-[var(--color-border)] px-6 py-5 pr-14">
          <div className="flex items-center gap-2">
            <SheetTitle>{title}</SheetTitle>
            {appliedCount > 0 && (
              <Badge variant="primary" className="tabular-nums">
                {appliedCount}
              </Badge>
            )}
          </div>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        <SheetFooter className="mt-0 border-t border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-6 py-4">
          {onReset && (
            <Button type="button" variant="outline" size="md" onClick={onReset}>
              {resetLabel ?? text('Đặt lại bộ lọc', 'Reset filters')}
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={applyDisabled}
            onClick={() => onOpenChange(false)}
          >
            {resolvedApplyLabel}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
