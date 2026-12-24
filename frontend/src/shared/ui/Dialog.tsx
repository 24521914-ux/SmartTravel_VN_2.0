import * as DialogPrimitive from '@radix-ui/react-dialog';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { Icon } from './Icon';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = forwardRef<
  ElementRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn(
        'fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay-bg)]',
        'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[180ms]',
        'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-[180ms] data-[state=closed]:fill-mode-forwards data-[state=closed]:pointer-events-none',
        className,
      )}
      {...props}
    />
  );
});

export const DialogContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { showClose?: boolean; closeLabel?: string }
>(function DialogContent({ className, children, showClose = true, closeLabel = 'Close', ...props }, ref) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          'fixed left-1/2 top-1/2 z-[var(--z-modal)] w-[calc(100vw-32px)] max-w-[540px] -translate-x-1/2 -translate-y-1/2',
          'max-h-[calc(100dvh-48px)] overflow-y-auto rounded-[24px] border border-[var(--color-border)]',
          'bg-[var(--color-surface-elevated)] p-6 text-[var(--color-text-primary)] shadow-[var(--shadow-modal)]',
          'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.96] data-[state=open]:slide-in-from-bottom-2 data-[state=open]:duration-[240ms] data-[state=open]:ease-[cubic-bezier(0.16,1,0.3,1)]',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.96] data-[state=closed]:slide-out-to-bottom-2 data-[state=closed]:duration-[180ms] data-[state=closed]:ease-[cubic-bezier(0.4,0,1,1)] data-[state=closed]:fill-mode-forwards data-[state=closed]:pointer-events-none',
          className,
        )}
        {...props}
      >
        {children}
        {showClose && (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className={cn(
              'press-glass absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full',
              'border-0 bg-transparent text-[var(--color-text-secondary)] cursor-pointer',
              'hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-primary)]',
              'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
            )}
            style={{ '--press-glass-radius': '9999px' } as React.CSSProperties}
          >
            <Icon name="x" size={20} />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 pr-10', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3', className)}
      {...props}
    />
  );
}

export const DialogTitle = forwardRef<
  ElementRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('m-0 text-[20px] leading-[28px] font-bold text-[var(--color-heading)]', className)}
      {...props}
    />
  );
});

export const DialogDescription = forwardRef<
  ElementRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('m-0 text-[16px] leading-[24px] text-[var(--color-text-secondary)]', className)}
      {...props}
    />
  );
});
