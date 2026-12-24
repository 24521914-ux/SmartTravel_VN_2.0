import { useRef } from 'react';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { Icon } from './Icon';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface FileUploadProps {
  id: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  helperText?: string;
  buttonLabel: string;
  changeLabel?: string;
  emptyLabel: string;
  removeLabel?: string;
  files?: File[];
  onFilesChange: (files: File[]) => void;
  onClear?: () => void;
  className?: string;
}

export function FileUpload({
  id,
  accept,
  multiple = false,
  disabled = false,
  required = false,
  error,
  helperText,
  buttonLabel,
  changeLabel,
  emptyLabel,
  removeLabel = 'Xóa',
  files = [],
  onFilesChange,
  onClear,
  className,
}: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files ? Array.from(event.target.files) : [];
    if (picked.length === 0) return;
    onFilesChange(picked);
    if (multiple && inputRef.current) {
      inputRef.current.value = '';
    }
  }

  function handleClear() {
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    if (onClear) {
      onClear();
    } else {
      onFilesChange([]);
    }
  }

  return (
    <div className={cn('flex flex-col gap-2 w-full', className)}>
      <div
        className={cn(
          'flex flex-col gap-3 rounded-[12px] border border-dashed p-4 transition-colors duration-150 sm:flex-row sm:items-center sm:justify-between',
          error
            ? 'border-[var(--status-error-fg)] bg-[var(--status-error-bg)]'
            : 'border-[var(--color-border-control)] bg-[var(--color-surface-subtle)]',
          disabled && 'opacity-60',
        )}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          required={required && files.length === 0}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : helperText ? helperId : undefined}
          className="sr-only"
          onChange={handleChange}
        />

        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-link)]"
          >
            <Icon name={files.length > 0 ? 'fileText' : 'uploadSimple'} size={18} />
          </span>
          <div className="min-w-0">
            {files.length === 0 ? (
              <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                {emptyLabel}
              </p>
            ) : multiple ? (
              <p className="m-0 text-[14px] leading-[20px] font-medium text-[var(--color-text-primary)] tabular-nums">
                {files.length} tệp đã chọn
              </p>
            ) : (
              <div className="min-w-0">
                <p className="m-0 truncate text-[14px] leading-[20px] font-semibold text-[var(--color-text-primary)]">
                  {files[0].name}
                </p>
                <p className="m-0 text-[12px] leading-[18px] text-[var(--color-text-secondary)] tabular-nums">
                  {formatBytes(files[0].size)}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon="uploadSimple"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {files.length > 0 && !multiple ? (changeLabel ?? buttonLabel) : buttonLabel}
          </Button>
          {files.length > 0 && !multiple && (
            <Button
              type="button"
              variant="subtle"
              size="sm"
              icon="trash"
              disabled={disabled}
              onClick={handleClear}
              aria-label={removeLabel}
            >
              {removeLabel}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p id={errorId} role="alert" className="m-0 text-[12px] leading-[18px] text-[var(--status-error-fg)]">
          {error}
        </p>
      )}
      {!error && helperText && (
        <p id={helperId} className="m-0 text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
          {helperText}
        </p>
      )}
    </div>
  );
}
