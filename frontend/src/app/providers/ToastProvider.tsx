import { createContext, useContext, useState, type ReactNode } from 'react';
import { Icon } from '../../shared/ui';

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
  closing?: boolean;
}

interface ToastContextType {
  toasts: Toast[];
  showToast: (message: string, type?: Toast['type']) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  function dismissWithAnimation(id: string) {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setToasts(prev => prev.filter(t => t.id !== id));
      return;
    }
    setToasts(prev => prev.map(t => (t.id === id ? { ...t, closing: true } : t)));
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 180);
  }

  function showToast(message: string, type: Toast['type'] = 'info') {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      dismissWithAnimation(id);
    }, 4000);
  }

  function removeToast(id: string) {
    dismissWithAnimation(id);
  }

  return (
    <ToastContext.Provider value={{ toasts, showToast, removeToast }}>
      {children}
      <div
        style={{
          position: 'fixed',
          bottom: '20px',
          right: '16px',
          maxWidth: 'calc(100vw - 32px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '10px',
          zIndex: 9999,
          pointerEvents: 'none'
        }}
      >
        {toasts.map(toast => {
          const bgColors = {
            success: '#157347',
            error: '#b91c1c',
            warning: '#b45309',
            info: '#072b3b'
          };
          const icons = {
            success: 'check',
            error: 'alert',
            warning: 'alert',
            info: 'compass'
          };
          return (
            <div
              key={toast.id}
              role="alert"
              style={{
                pointerEvents: 'auto',
                background: bgColors[toast.type],
                color: '#ffffff',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                padding: '12px 16px',
                borderRadius: 'var(--radius-button)',
                boxShadow: 'var(--shadow-lg)',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                fontSize: '0.9375rem',
                fontWeight: 500,
                maxWidth: 'min(380px, calc(100vw - 32px))',
                boxSizing: 'border-box',
                animation: toast.closing
                  ? 'toastSlideOut 180ms cubic-bezier(0.4, 0, 1, 1) forwards'
                  : 'slideUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards'
              }}
            >
              <Icon name={icons[toast.type]} size={18} />
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{toast.message}</span>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ffffff',
                  opacity: 0.8,
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                <Icon name="x" size={14} />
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
