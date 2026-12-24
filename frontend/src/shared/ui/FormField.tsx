import { type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Label } from './Label';

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  unit?: string;
  helperText?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  required = false,
  unit,
  helperText,
  error,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5 w-full', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="inline-flex items-center gap-1">
          <Label htmlFor={id}>{label}</Label>
          {required && (
            <span aria-hidden="true" className="text-[14px] leading-[20px] font-semibold text-[var(--status-error-fg)]">
              *
            </span>
          )}
        </span>
        {unit && (
          <span className="text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
            {unit}
          </span>
        )}
      </div>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="m-0 text-[12px] leading-[18px] text-[var(--status-error-fg)]">
          {error}
        </p>
      )}
      {!error && helperText && (
        <p id={`${id}-helper`} className="m-0 text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
          {helperText}
        </p>
      )}
    </div>
  );
}
