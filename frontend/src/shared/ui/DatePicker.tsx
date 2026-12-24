import { useState } from 'react';
import { DayPicker } from 'react-day-picker';
import { cn } from '../lib/cn';
import { Icon } from './Icon';
import { usePressGlass } from './usePressGlass';

export interface DatePickerProps {
  id?: string;
  value?: string;
  onChange?: (isoDate: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  locale?: 'vi' | 'en';
  className?: string;
  'aria-label'?: string;
}

function parseIso(raw?: string): Date | undefined {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const [y, m, d] = raw.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatIso(date: Date): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplay(iso: string, locale: 'vi' | 'en'): string {
  const parsed = parseIso(iso);
  if (!parsed) return iso;
  return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function DatePicker({
  id,
  value = '',
  onChange,
  min,
  max,
  placeholder,
  disabled = false,
  locale = 'vi',
  className,
  'aria-label': ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const { pressProps } = usePressGlass<HTMLButtonElement>({ disabled });
  const selected = parseIso(value);
  const minDate = parseIso(min);
  const maxDate = parseIso(max);

  return (
    <div className={cn('relative inline-flex w-full flex-col gap-1', className)}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-label={ariaLabel}
        style={{ '--press-glass-radius': '12px' } as React.CSSProperties}
        onClick={() => setOpen(curr => !curr)}
        {...pressProps}
        className={cn(
          'press-glass flex min-h-11 w-full items-center justify-between gap-2 rounded-[12px]',
          'border border-[var(--color-border-control)] bg-[var(--color-surface)] px-3 py-2',
          'text-[16px] leading-[24px] font-normal cursor-pointer text-left',
          'transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]',
          'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
          'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent',
          value ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-secondary)]',
        )}
      >
        <span className="truncate tabular-nums">
          {value ? formatDisplay(value, locale) : placeholder ?? (locale === 'vi' ? 'Chọn ngày' : 'Select date')}
        </span>
        <Icon name="calendar" size={18} className="shrink-0 text-[var(--color-text-secondary)]" />
      </button>

      {open && !disabled && (
        <div
          className={cn(
            'absolute left-0 top-full z-[var(--z-popover)] mt-2 rounded-[16px] border border-[var(--color-border)]',
            'bg-[var(--color-surface-elevated)] p-3 shadow-[var(--shadow-dropdown)]',
            'animate-in fade-in-0 zoom-in-[0.97] duration-[150ms]',
          )}
        >
          <DayPicker
            mode="single"
            selected={selected}
            defaultMonth={selected ?? minDate}
            disabled={[
              ...(minDate ? [{ before: minDate }] : []),
              ...(maxDate ? [{ after: maxDate }] : []),
            ]}
            onSelect={day => {
              if (day) onChange?.(formatIso(day));
              setOpen(false);
            }}
            classNames={{
              root: 'text-[14px] leading-[20px] text-[var(--color-text-primary)]',
              months: 'flex flex-col',
              month: 'flex flex-col gap-2',
              month_caption: 'flex items-center justify-between px-1 pb-1 font-semibold text-[var(--color-heading)]',
              nav: 'flex items-center gap-1',
              button_previous: 'inline-flex h-9 w-9 items-center justify-center rounded-full border-0 bg-transparent text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] cursor-pointer',
              button_next: 'inline-flex h-9 w-9 items-center justify-center rounded-full border-0 bg-transparent text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] cursor-pointer',
              month_grid: 'border-collapse',
              weekdays: 'flex',
              weekday: 'w-9 text-center text-[12px] font-semibold text-[var(--color-text-secondary)] py-1',
              week: 'flex mt-1',
              day: 'w-9 h-9 p-0 text-center',
              day_button: 'press-glass w-9 h-9 rounded-full border-0 bg-transparent text-[14px] text-[var(--color-text-primary)] cursor-pointer hover:bg-[var(--color-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] tabular-nums',
              selected: '[&>button]:bg-[var(--selection-bg)] [&>button]:text-[var(--selection-fg)] [&>button]:font-semibold',
              today: '[&>button]:border [&>button]:border-[var(--color-link)]',
              disabled: '[&>button]:text-[var(--disabled-fg)] [&>button]:cursor-not-allowed',
              outside: '[&>button]:text-[var(--color-text-secondary)] [&>button]:opacity-50',
            }}
          />
        </div>
      )}
    </div>
  );
}
