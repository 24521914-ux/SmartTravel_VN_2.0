import { useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';

export interface ShortIdProps {
  value: unknown;
  prefixHash?: boolean;
  showCopy?: boolean;
  className?: string;
}

export function formatShortId(value: unknown, prefixHash = true): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '—';
  const compact = raw.length > 10 ? raw.slice(0, 8) : raw;
  return prefixHash ? `#${compact}` : compact;
}

export function formatRelativeTime(isoValue: unknown, locale: 'vi' | 'en'): string {
  if (!isoValue) return '';
  const ts = Date.parse(String(isoValue));
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) {
    return locale === 'vi' ? 'Vừa xong' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return locale === 'vi' ? `${diffMin} phút trước` : `${diffMin}m ago`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return locale === 'vi' ? `${diffHour} giờ trước` : `${diffHour}h ago`;
  }
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) {
    return locale === 'vi' ? `${diffDay} ngày trước` : `${diffDay}d ago`;
  }
  return new Date(ts).toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US');
}

export function localizeModerationStatus(
  rawStatus: unknown,
  text: (vi: string, en: string) => string,
): string {
  const code = String(rawStatus ?? '').trim().toUpperCase();
  switch (code) {
    case 'OPEN':
      return text('CHỜ XỬ LÝ', 'OPEN');
    case 'PENDING':
    case 'PENDING_APPROVAL':
      return text('CHỜ DUYỆT', 'PENDING');
    case 'APPROVED':
      return text('ĐÃ DUYỆT', 'APPROVED');
    case 'PUBLISHED':
      return text('ĐÃ XUẤT BẢN', 'PUBLISHED');
    case 'HIDDEN':
      return text('ĐÃ ẨN', 'HIDDEN');
    case 'REJECTED':
      return text('TỪ CHỐI', 'REJECTED');
    case 'RESOLVED':
      return text('ĐÃ XỬ LÝ', 'RESOLVED');
    case 'DISMISSED':
      return text('ĐÃ BỎ QUA', 'DISMISSED');
    case 'ACTIVE':
      return text('HOẠT ĐỘNG', 'ACTIVE');
    case 'DISABLED':
      return text('ĐÃ KHÓA', 'DISABLED');
    case 'APPLYING':
      return text('ĐANG ÁP DỤNG', 'APPLYING');
    case 'APPLIED':
      return text('ĐÃ ÁP DỤNG', 'APPLIED');
    case 'WITHDRAWN':
      return text('ĐÃ RÚT', 'WITHDRAWN');
    case 'DRAFT':
      return text('BẢN NHÁP', 'DRAFT');
    case 'NONE':
      return text('CHƯA ĐĂNG KÝ', 'NONE');
    default:
      return code || text('CHỜ DUYỆT', 'PENDING');
  }
}

export function ShortId({
  value,
  prefixHash = true,
  showCopy = true,
  className = '',
}: ShortIdProps) {
  const { text } = useAppPreferences();
  const [copied, setCopied] = useState(false);
  const raw = String(value ?? '').trim();
  if (!raw) return <span>—</span>;
  const shortText = formatShortId(raw, prefixHash);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  return (
    <span
      className={`short-id-chip inline-flex items-center gap-1 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-[7px] py-[2px] align-middle text-[12px] leading-[16px] ${className}`.trim()}
      title={raw}
    >
      <code className="short-id-code whitespace-nowrap font-mono text-[12px] font-semibold text-[var(--color-text-secondary)] tabular-nums">
        {shortText}
      </code>
      {showCopy && (
        <button
          type="button"
          className={`short-id-copy-btn inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent p-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px] ${
            copied
              ? 'is-copied text-[var(--status-success-fg)]'
              : 'text-[var(--color-text-secondary)] hover:bg-[var(--selection-bg)] hover:text-[var(--color-link)]'
          }`.trim()}
          onClick={() => void handleCopy()}
          aria-label={
            copied
              ? text('Đã sao chép mã định danh', 'Copied ID')
              : `${text('Sao chép mã', 'Copy ID')} ${shortText}`
          }
          title={
            copied
              ? text('Đã sao chép!', 'Copied!')
              : `${text('Sao chép mã đầy đủ:', 'Copy full ID:')} ${raw}`
          }
        >
          {copied ? (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" stroke="currentColor" strokeWidth="1.4" />
              <path d="M10.5 5.5V3.8C10.5 3.08 9.92 2.5 9.2 2.5H3.8C3.08 2.5 2.5 3.08 2.5 3.8V9.2C2.5 9.92 3.08 10.5 3.8 10.5H5.5" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          )}
        </button>
      )}
    </span>
  );
}
