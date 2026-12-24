import * as SelectPrimitive from '@radix-ui/react-select';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../lib/cn';
import { Icon } from './Icon';
import { usePressGlass } from './usePressGlass';

export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export const SelectTrigger = forwardRef<
  ElementRef<typeof SelectPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(function SelectTrigger({ className, children, disabled, style, onPointerDown, onPointerUp, onPointerLeave, onPointerCancel, onKeyDown, onKeyUp, onBlur, ...props }, ref) {
  const { pressProps } = usePressGlass<HTMLButtonElement>({ disabled: Boolean(disabled) });

  return (
    <SelectPrimitive.Trigger
      ref={ref}
      disabled={disabled}
      data-pressed={pressProps['data-pressed']}
      style={{ '--press-glass-radius': '12px', ...style } as React.CSSProperties}
      className={cn(
        'press-glass flex min-h-11 w-full items-center justify-between gap-2 rounded-[12px]',
        'border border-[var(--color-border-control)] bg-[var(--color-surface)] px-3 py-2',
        'text-left text-[16px] leading-[24px] font-normal text-[var(--color-text-primary)] cursor-pointer',
        '[&>span]:min-w-0 [&>span]:truncate',
        'transition-colors duration-150',
        'hover:bg-[var(--color-surface-subtle)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'data-[placeholder]:text-[var(--color-text-secondary)]',
        'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent',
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
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <Icon name="chevronDown" size={16} className="shrink-0 text-[var(--color-text-secondary)]" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
});

export const SelectContent = forwardRef<
  ElementRef<typeof SelectPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(function SelectContent({ className, children, position = 'popper', sideOffset = 6, ...props }, ref) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        position={position}
        sideOffset={sideOffset}
        className={cn(
          'relative z-[calc(var(--z-modal)+5)] max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden',
          'rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface-elevated)]',
          'text-[var(--color-text-primary)] shadow-[var(--shadow-dropdown)]',
          'origin-[var(--radix-select-content-transform-origin)]',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=open]:duration-[150ms] data-[state=open]:ease-[cubic-bezier(0.16,1,0.3,1)]',
          'data-[state=open]:data-[side=bottom]:slide-in-from-top-2 data-[state=open]:data-[side=top]:slide-in-from-bottom-2',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-[150ms] data-[state=closed]:ease-[cubic-bezier(0.4,0,1,1)] data-[state=closed]:fill-mode-forwards data-[state=closed]:pointer-events-none',
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Viewport className="p-1.5">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
});

export const SelectItem = forwardRef<
  ElementRef<typeof SelectPrimitive.Item>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(function SelectItem({ className, children, ...props }, ref) {
  return (
    <SelectPrimitive.Item
      ref={ref}
      data-value={props.value}
      className={cn(
        'relative flex min-h-10 w-full cursor-pointer select-none items-center rounded-[10px] py-2 pl-3 pr-8',
        'text-[14px] leading-[20px] outline-none transition-colors duration-150',
        'data-[highlighted]:bg-[var(--color-surface-subtle)]',
        'data-[state=checked]:bg-[var(--selection-bg)] data-[state=checked]:text-[var(--selection-fg)] data-[state=checked]:font-semibold',
        'data-[disabled]:pointer-events-none data-[disabled]:text-[var(--disabled-fg)]',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <span className="absolute right-2.5 flex h-4 w-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Icon name="check" size={14} />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  );
});
