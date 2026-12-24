import { type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  action?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, eyebrow, action, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 pb-6 border-b border-[var(--color-border)] sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow && (
          <p className="m-0 text-[12px] leading-[18px] font-semibold uppercase tracking-[0.06em] text-[var(--color-link)]">
            {eyebrow}
          </p>
        )}
        <h1 className="m-0 text-[28px] leading-[36px] md:text-[36px] md:leading-[46px] font-bold tracking-[-0.02em] text-[var(--color-heading)]">
          {title}
        </h1>
        {description && (
          <p className="m-0 max-w-[65ch] text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}
