import { type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] leading-[18px] font-semibold whitespace-nowrap',
  {
    variants: {
      variant: {
        primary: 'bg-[var(--selection-bg)] text-[var(--selection-fg)]',
        secondary: 'bg-[var(--selection-bg)] text-[var(--selection-fg)]',
        info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
        accent: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
        success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
        warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
        danger: 'bg-[var(--status-error-bg)] text-[var(--status-error-fg)]',
        neutral: 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] border border-[var(--color-border)]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps extends VariantProps<typeof badgeVariants> {
  children: ReactNode;
  className?: string;
}

export function Badge({ variant = 'neutral', children, className }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)}>{children}</span>;
}
