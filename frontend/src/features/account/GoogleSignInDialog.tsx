import { useEffect, useRef, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Icon } from '../../shared/ui';
import { GoogleLogo } from '../../shared/ui/BrandLogos';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import { getGoogleClientId, getLocalhostEquivalentUrl, renderGoogleSignInButton } from './socialAuth';

interface GoogleSignInDialogProps {
  open: boolean;
  busy: boolean;
  error: string;
  clientIdOverride?: string;
  onClose: () => void;
  onCredential: (idToken: string) => void;
}

export function GoogleSignInDialog({
  open,
  busy,
  error,
  clientIdOverride,
  onClose,
  onCredential,
}: GoogleSignInDialogProps) {
  const { text, locale, theme } = useAppPreferences();
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const credentialHandlerRef = useRef(onCredential);
  credentialHandlerRef.current = onCredential;

  const [sdkState, setSdkState] = useState<'loading' | 'ready' | 'missing-config' | 'error'>('loading');
  const [sdkError, setSdkError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const clientId = clientIdOverride !== undefined ? clientIdOverride : getGoogleClientId();
  const localhostUrl = getLocalhostEquivalentUrl();

  useEffect(() => {
    if (!open) return;
    if (!clientId) {
      setSdkState('missing-config');
      setSdkError('');
      return;
    }
    let cancelled = false;
    setSdkState('loading');
    setSdkError('');

    const container = buttonContainerRef.current;
    if (!container) return;

    renderGoogleSignInButton({
      clientId,
      container,
      onCredential: token => credentialHandlerRef.current(token),
      theme: theme === 'dark' ? 'filled_black' : 'outline',
      text: 'signin_with',
      width: 312,
      locale,
    })
      .then(() => {
        if (!cancelled) setSdkState('ready');
      })
      .catch(err => {
        if (!cancelled) {
          setSdkState('error');
          setSdkError(
            err instanceof Error
              ? err.message
              : text('Không tải được thư viện Google Sign-In.', 'Unable to load Google Sign-In library.'),
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, clientId, locale, theme, retryCount, text]);

  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen && !busy) onClose(); }}>
      <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')} className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <GoogleLogo size={20} />
            <span>{text('Đăng nhập bằng Google', 'Sign in with Google')}</span>
          </DialogTitle>
          <DialogDescription>
            {text(
              'Bấm nút Google chính thức bên dưới để mở cửa sổ bảo mật tại accounts.google.com — bạn có thể chọn tài khoản sẵn có hoặc nhập email và mật khẩu Google mới.',
              'Click the official Google button below to open the secure accounts.google.com popup where you can pick an account or enter a new Google email and password.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          {localhostUrl && (
            <div
              role="note"
              className="flex flex-col gap-1 rounded-[12px] border border-[var(--color-border)] bg-[var(--status-info-bg)] p-3 text-[13px] leading-[18px] text-[var(--status-info-fg)]"
            >
              <span>
                {text(
                  'Bạn đang mở bằng 127.0.0.1. Nếu Google báo lỗi nguồn gốc (origin_mismatch), hãy mở bằng localhost:',
                  'You are using 127.0.0.1. If Google reports an origin mismatch, switch to localhost:',
                )}
              </span>
              <a href={localhostUrl} className="font-semibold underline underline-offset-2">
                {localhostUrl}
              </a>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] p-3 text-[14px] leading-[20px] text-[var(--status-error-fg)]"
            >
              <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex min-h-[88px] flex-col items-center justify-center gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
            {sdkState === 'missing-config' ? (
              <p className="m-0 text-center text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                {text(
                  'Chưa cấu hình VITE_GOOGLE_CLIENT_ID trong file frontend/.env.',
                  'VITE_GOOGLE_CLIENT_ID is not configured in frontend/.env.',
                )}
              </p>
            ) : (
              <>
                <div
                  ref={buttonContainerRef}
                  className={busy ? 'pointer-events-none flex justify-center opacity-60' : 'flex justify-center'}
                />
                {sdkState === 'loading' && (
                  <p className="m-0 text-center text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {text('Đang tải nút đăng nhập chính thức của Google…', 'Loading official Google Sign-In button…')}
                  </p>
                )}
                {busy && (
                  <p className="m-0 text-center text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {text('Đang xác thực tài khoản Google với SmartTravel…', 'Verifying your Google account with SmartTravel…')}
                  </p>
                )}
                {sdkState === 'error' && (
                  <div className="flex flex-col items-center gap-2 text-center">
                    <p className="m-0 text-[13px] leading-[18px] text-[var(--status-error-fg)]">{sdkError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRetryCount(c => c + 1)}
                    >
                      {text('Thử tải lại', 'Retry')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          <p className="m-0 text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
            {text(
              'SmartTravel không bao giờ yêu cầu hay lưu mật khẩu Google của bạn. Quá trình xác thực diễn ra trực tiếp với Google.',
              'SmartTravel never asks for or stores your Google password. Authentication happens directly with Google.',
            )}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
