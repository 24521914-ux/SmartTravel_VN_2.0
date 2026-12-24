import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'flex w-full min-h-[96px] rounded-[12px] border border-[var(--color-border-control)] bg-[var(--color-surface)]',
        'px-3 py-2.5 text-[16px] leading-[24px] font-normal text-[var(--color-text-primary)]',
        'placeholder:text-[var(--color-text-secondary)] resize-y',
        'transition-colors duration-150',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent',
        'read-only:bg-[var(--color-surface-subtle)]',
        props['aria-invalid'] && 'border-[var(--status-error-fg)]',
        className,
      )}
      {...props}
    />
  );
});
