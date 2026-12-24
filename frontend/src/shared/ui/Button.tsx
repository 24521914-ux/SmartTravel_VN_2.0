import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';
import { Icon } from './Icon';
import { usePressGlass } from './usePressGlass';

export const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold',
    'text-[14px] leading-[20px] select-none cursor-pointer',
    'transition-colors duration-150',
    'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[3px]',
    'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:border-transparent',
    'aria-disabled:cursor-not-allowed aria-disabled:bg-[var(--disabled-bg)] aria-disabled:text-[var(--disabled-fg)]',
  ].join(' '),
  {
    variants: {
      variant: {
        primary: [
          'bg-[var(--action-primary-bg)] text-[var(--action-primary-fg)] border border-transparent',
          'hover:bg-[var(--action-primary-bg-hover)]',
          'active:bg-[var(--action-primary-bg-active)] data-[pressed=true]:bg-[var(--action-primary-bg-active)]',
        ].join(' '),
        secondary: [
          'bg-[var(--selection-bg)] text-[var(--selection-fg)] border border-[var(--color-border-control)]',
          'hover:bg-[var(--color-surface-subtle)]',
        ].join(' '),
        outline: [
          'bg-transparent text-[var(--color-text-primary)] border border-[var(--color-border-control)]',
          'hover:bg-[var(--color-surface-subtle)]',
        ].join(' '),
        subtle: [
          'bg-transparent text-[var(--color-text-primary)] border border-transparent',
          'hover:bg-[var(--color-surface-subtle)] disabled:bg-transparent',
        ].join(' '),
        danger: [
          'bg-[var(--action-danger-bg)] text-[var(--action-danger-fg)] border border-transparent',
          'hover:bg-[var(--action-danger-bg-hover)]',
        ].join(' '),
        link: [
          'bg-transparent text-[var(--color-link)] border-0 p-0 h-auto min-h-0 rounded-sm underline-offset-4',
          'hover:underline disabled:bg-transparent disabled:text-[var(--disabled-fg)] disabled:no-underline',
        ].join(' '),
      },
      size: {
        sm: 'min-h-9 px-3 rounded-[12px] relative after:content-[""] after:absolute after:-inset-y-1 after:inset-x-0 pointer-coarse:min-h-11',
        md: 'min-h-11 px-4 rounded-[12px]',
        lg: 'min-h-[52px] px-5 rounded-[12px]',
        icon: 'min-h-11 min-w-11 p-0 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  icon?: string;
  loading?: boolean;
  pressGlass?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    asChild = false,
    icon,
    loading = false,
    pressGlass,
    children,
    className,
    disabled,
    style,
    type = 'button',
    onPointerDown,
    onPointerUp,
    onPointerLeave,
    onPointerCancel,
    onKeyDown,
    onKeyUp,
    onBlur,
    ...props
  },
  ref,
) {
  const isDisabled = Boolean(disabled || loading);
  const enableGlass = (pressGlass ?? variant !== 'link') && !isDisabled;
  const { pressProps } = usePressGlass<HTMLButtonElement>({ disabled: !enableGlass });
  const radius = size === 'icon' ? '9999px' : '12px';

  const classes = cn(
    buttonVariants({ variant, size }),
    variant === 'link' ? 'px-0 min-h-0' : null,
    enableGlass || variant !== 'link' ? 'press-glass' : null,
    className,
  );

  const mergedStyle =
    variant !== 'link'
      ? ({ '--press-glass-radius': radius, ...style } as React.CSSProperties)
      : style;

  if (asChild) {
    return (
      <Slot
        ref={ref}
        className={classes}
        style={mergedStyle}
        data-press-tone={variant === 'danger' ? 'danger' : undefined}
        aria-disabled={isDisabled || undefined}
        {...props}
      >
        {children}
      </Slot>
    );
  }

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      data-press-tone={variant === 'danger' ? 'danger' : undefined}
      data-pressed={enableGlass ? pressProps['data-pressed'] : undefined}
      className={classes}
      style={mergedStyle}
      onPointerDown={e => {
        if (enableGlass) pressProps.onPointerDown(e);
        onPointerDown?.(e);
      }}
      onPointerUp={e => {
        if (enableGlass) pressProps.onPointerUp();
        onPointerUp?.(e);
      }}
      onPointerLeave={e => {
        if (enableGlass) pressProps.onPointerLeave();
        onPointerLeave?.(e);
      }}
      onPointerCancel={e => {
        if (enableGlass) pressProps.onPointerCancel();
        onPointerCancel?.(e);
      }}
      onKeyDown={e => {
        if (enableGlass) pressProps.onKeyDown(e);
        onKeyDown?.(e);
      }}
      onKeyUp={e => {
        if (enableGlass) pressProps.onKeyUp(e);
        onKeyUp?.(e);
      }}
      onBlur={e => {
        if (enableGlass) pressProps.onBlur();
        onBlur?.(e);
      }}
      {...props}
    >
      {loading ? (
        <Icon
          name="refresh"
          className="motion-safe:animate-[spin_800ms_linear_infinite] shrink-0"
          size={size === 'sm' ? 16 : 20}
        />
      ) : icon ? (
        <Icon name={icon} className="shrink-0" size={size === 'sm' ? 16 : 20} />
      ) : null}
      {children}
    </button>
  );
});
