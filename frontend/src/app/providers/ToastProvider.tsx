import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../shared/lib/cn';
import { Icon } from '../../shared/ui/Icon';
import { useAppPreferences } from './AppPreferences';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  durationMs?: number;
}

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
  action?: ToastAction;
  closing?: boolean;
}

interface ToastContextType {
  toasts: Toast[];
  showToast: (message: string, type?: Toast['type'], options?: ToastOptions) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

const TOAST_STYLES: Record<Toast['type'], { classes: string; icon: string }> = {
  success: {
    classes: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-fg)]/25',
    icon: 'checkCircle',
  },
  error: {
    classes: 'bg-[var(--status-error-bg)] text-[var(--status-error-fg)] border-[var(--status-error-fg)]/25',
    icon: 'xCircle',
  },
  warning: {
    classes: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-fg)]/25',
    icon: 'warning',
  },
  info: {
    classes: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-fg)]/25',
    icon: 'info',
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const { text } = useAppPreferences();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  function clearTimer(id: string) {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }

  function dismissWithAnimation(id: string) {
    clearTimer(id);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setToasts(prev => prev.filter(t => t.id !== id));
      return;
    }
    setToasts(prev => prev.map(t => (t.id === id ? { ...t, closing: true } : t)));
    window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 180);
  }

  function showToast(message: string, type: Toast['type'] = 'info', options?: ToastOptions) {
    const id = Math.random().toString(36).substring(2, 9);
    const duration = options?.durationMs ?? (options?.action ? 6000 : 4000);
    setToasts(prev => [...prev, { id, type, message, action: options?.action }]);
    const timer = window.setTimeout(() => {
      dismissWithAnimation(id);
    }, duration);
    timersRef.current.set(id, timer);
  }

  function removeToast(id: string) {
    dismissWithAnimation(id);
  }

  return (
    <ToastContext.Provider value={{ toasts, showToast, removeToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 right-4 z-[var(--z-toast)] flex max-w-[calc(100vw-32px)] flex-col items-end gap-2.5"
      >
        {toasts.map(toast => {
          const style = TOAST_STYLES[toast.type];
          return (
            <div
              key={toast.id}
              role={toast.type === 'error' ? 'alert' : 'status'}
              className={cn(
                'pointer-events-auto flex w-full max-w-[min(420px,calc(100vw-32px))] items-center gap-2.5',
                'rounded-[12px] border px-4 py-3 text-[14px] leading-[20px] font-medium shadow-[var(--shadow-dropdown)]',
                style.classes,
                toast.closing ? 'st-toast-exit' : 'st-toast-enter',
              )}
            >
              <Icon name={style.icon} size={20} className="shrink-0" />
              <span className="min-w-0 flex-1 break-words">{toast.message}</span>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    removeToast(toast.id);
                  }}
                  className="shrink-0 cursor-pointer rounded-[8px] border border-current/30 bg-transparent px-2.5 py-1 text-[13px] font-semibold text-current hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
                >
                  {toast.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label={text('Đóng thông báo', 'Dismiss notification')}
                onClick={() => removeToast(toast.id)}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-current opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}
