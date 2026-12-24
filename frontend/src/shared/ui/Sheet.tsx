import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { Icon } from './Icon';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetPortal = DialogPrimitive.Portal;

export const SheetOverlay = forwardRef<
  ElementRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function SheetOverlay({ className, ...props }, ref) {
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

const sheetContentVariants = cva(
  [
    'fixed z-[var(--z-modal)] flex flex-col overflow-y-auto bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)]',
    'border-[var(--color-border)] p-6 shadow-[var(--shadow-modal)]',
    'data-[state=open]:animate-in data-[state=open]:duration-[240ms] data-[state=open]:ease-[cubic-bezier(0.16,1,0.3,1)]',
    'data-[state=closed]:animate-out data-[state=closed]:duration-[180ms] data-[state=closed]:ease-[cubic-bezier(0.4,0,1,1)] data-[state=closed]:fill-mode-forwards data-[state=closed]:pointer-events-none',
  ].join(' '),
  {
    variants: {
      side: {
        right:
          'inset-y-0 right-0 h-full w-[min(440px,100vw)] border-l data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right',
        left:
          'inset-y-0 left-0 h-full w-[min(360px,100vw)] border-r data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left',
        bottom:
          'inset-x-0 bottom-0 max-h-[85dvh] w-full rounded-t-[24px] border-t data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom',
      },
    },
    defaultVariants: {
      side: 'right',
    },
  },
);

export interface SheetContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
    VariantProps<typeof sheetContentVariants> {
  closeLabel?: string;
  showClose?: boolean;
}

export const SheetContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(function SheetContent(
  { side = 'right', className, children, closeLabel = 'Close', showClose = true, ...props },
  ref,
) {
  return (
    <SheetPortal>
      <SheetOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(sheetContentVariants({ side }), className)}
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
    </SheetPortal>
  );
});

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 pr-10 mb-4', className)} {...props} />;
}

export function SheetFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('mt-auto pt-4 flex flex-col-reverse gap-2 border-t border-[var(--color-border)] sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export const SheetTitle = forwardRef<
  ElementRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function SheetTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('m-0 text-[20px] leading-[28px] font-bold text-[var(--color-heading)]', className)}
      {...props}
    />
  );
});

export const SheetDescription = forwardRef<
  ElementRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function SheetDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]', className)}
      {...props}
    />
  );
});
