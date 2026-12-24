import { type ReactNode } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  action?: ReactNode;
  className?: string;
}

export function ErrorState({
  title,
  message,
  onRetry,
  retryLabel,
  action,
  className,
}: ErrorStateProps) {
  const { text } = useAppPreferences();
  const resolvedTitle = title ?? text('Chưa tải được dữ liệu', 'Could not load data');
  const resolvedMessage =
    message ??
    text(
      'Không thể kết nối với máy chủ hoặc dịch vụ đang bận. Vui lòng thử lại sau.',
      'Unable to reach the server or the service is busy. Please try again shortly.',
    );

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-[16px] border border-[var(--status-error-fg)]/30',
        'bg-[var(--status-error-bg)] px-6 py-8 text-center text-[var(--status-error-fg)]',
        className,
      )}
    >
      <Icon name="alert" size={28} />
      <h2 className="m-0 text-[20px] leading-[28px] font-semibold text-[var(--status-error-fg)]">
        {resolvedTitle}
      </h2>
      <p className="m-0 max-w-[52ch] text-[16px] leading-[24px] text-[var(--status-error-fg)]">
        {resolvedMessage}
      </p>
      {onRetry && (
        <Button variant="secondary" icon="refresh" onClick={onRetry} className="mt-1">
          {retryLabel ?? text('Thử lại', 'Retry')}
        </Button>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
