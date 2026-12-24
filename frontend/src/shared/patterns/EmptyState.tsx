import { type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Icon } from '../ui/Icon';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: string;
  action?: ReactNode;
  variant?: 'default' | 'compact' | 'subtle';
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon = 'compass',
  action,
  variant = 'default',
  className,
}: EmptyStateProps) {
  if (variant === 'compact' || variant === 'subtle') {
    return (
      <div
        role="region"
        aria-label={title}
        className={cn(
          'flex flex-col gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:flex-row sm:items-center',
          className,
        )}
      >
        <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-subtle)] text-[var(--color-link)]">
          <Icon name={icon} size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[16px] leading-[24px] font-semibold text-[var(--color-heading)]">
            {title}
          </h3>
          {description && (
            <p className="m-0 mt-0.5 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
              {description}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={title}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-[16px] border border-dashed border-[var(--color-border-control)]',
        'bg-[var(--color-surface)] px-6 py-10 text-center',
        className,
      )}
    >
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-surface-subtle)] text-[var(--color-link)]">
        <Icon name={icon} size={24} />
      </div>
      <h2 className="m-0 text-[20px] leading-[28px] font-semibold text-[var(--color-heading)]">
        {title}
      </h2>
      {description && (
        <p className="m-0 max-w-[48ch] text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
