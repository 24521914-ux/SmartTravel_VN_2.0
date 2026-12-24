import * as TabsPrimitive from '@radix-ui/react-tabs';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../lib/cn';
import { usePressGlass } from './usePressGlass';

export const Tabs = TabsPrimitive.Root;

export const TabsList = forwardRef<
  ElementRef<typeof TabsPrimitive.List>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(function TabsList({ className, ...props }, ref) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        'inline-flex max-w-full items-center gap-1 overflow-x-auto border-b border-[var(--color-border)] p-[6px] pb-0',
        className,
      )}
      {...props}
    />
  );
});

export const TabsTrigger = forwardRef<
  ElementRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(function TabsTrigger(
  { className, disabled, style, onPointerDown, onPointerUp, onPointerLeave, onPointerCancel, onKeyDown, onKeyUp, onBlur, ...props },
  ref,
) {
  const { pressProps } = usePressGlass<HTMLButtonElement>({ disabled: Boolean(disabled) });

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      disabled={disabled}
      data-pressed={pressProps['data-pressed']}
      style={{ '--press-glass-radius': '9999px', ...style } as React.CSSProperties}
      className={cn(
        'press-glass st-tab-trigger inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap',
        'rounded-full border-0 bg-transparent px-3.5 text-[14px] leading-[20px] font-semibold',
        'text-[var(--color-text-secondary)] transition-colors duration-150',
        'hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]',
        'data-[state=active]:text-[var(--color-link)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'disabled:cursor-not-allowed disabled:text-[var(--disabled-fg)]',
        className,
      )}
      onPointerDown={e => { pressProps.onPointerDown(e); onPointerDown?.(e); }}
      onPointerUp={e => { pressProps.onPointerUp(); onPointerUp?.(e); }}
      onPointerLeave={e => { pressProps.onPointerLeave(); onPointerLeave?.(e); }}
      onPointerCancel={e => { pressProps.onPointerCancel(); onPointerCancel?.(e); }}
      onKeyDown={e => { pressProps.onKeyDown(e); onKeyDown?.(e); }}
      onKeyUp={e => { pressProps.onKeyUp(e); onKeyUp?.(e); }}
      onBlur={e => { pressProps.onBlur(); onBlur?.(e); }}
      {...props}
    />
  );
});

export const TabsContent = forwardRef<
  ElementRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(function TabsContent({ className, ...props }, ref) {
  return (
    <TabsPrimitive.Content
      ref={ref}
      className={cn(
        'mt-4 outline-none focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-[150ms]',
        className,
      )}
      {...props}
    />
  );
});
