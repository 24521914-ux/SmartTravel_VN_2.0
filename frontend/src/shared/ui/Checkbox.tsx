import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { cn } from '../lib/cn';
import { Icon } from './Icon';

export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[6px]',
      'border border-[var(--color-border-control)] bg-[var(--color-surface)] text-[var(--color-surface)]',
      'transition-colors duration-150',
      'hover:border-[var(--color-link)]',
      'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
      'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-fg)] disabled:opacity-60',
      'data-[state=checked]:border-[var(--color-link)] data-[state=checked]:bg-[var(--color-link)]',
      'data-[state=indeterminate]:border-[var(--color-link)] data-[state=indeterminate]:bg-[var(--color-link)]',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
      <Icon name={props.checked === 'indeterminate' ? 'minus' : 'check'} size={14} weight="bold" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = 'Checkbox';
