import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, helperText, id, className, ...props },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;

  const inputEl = (
    <input
      ref={ref}
      id={inputId}
      className={cn(
        'flex w-full min-h-11 rounded-[12px] border border-[var(--color-border-control)] bg-[var(--color-surface)]',
        'px-3 py-2 text-[16px] leading-[24px] font-normal text-[var(--color-text-primary)]',
        'placeholder:text-[var(--color-text-secondary)]',
        'transition-colors duration-150',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent',
        'read-only:bg-[var(--color-surface-subtle)]',
        error && 'border-[var(--status-error-fg)]',
        className,
      )}
      aria-invalid={error ? true : props['aria-invalid']}
      aria-describedby={error ? errorId : helperText ? helperId : props['aria-describedby']}
      {...props}
    />
  );

  if (!label && !error && !helperText) {
    return inputEl;
  }

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="text-[14px] leading-[20px] font-semibold text-[var(--color-text-primary)]"
        >
          {label}
        </label>
      )}
      {inputEl}
      {error && (
        <span id={errorId} role="alert" className="text-[12px] leading-[18px] text-[var(--status-error-fg)]">
          {error}
        </span>
      )}
      {!error && helperText && (
        <span id={helperId} className="text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
          {helperText}
        </span>
      )}
    </div>
  );
});
