import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '../lib/cn';

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(function Switch({ className, ...props }, ref) {
  return (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn(
        'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0',
        'border border-[var(--color-border-control)] bg-[var(--color-surface-subtle)]',
        'transition-colors duration-150',
        'data-[state=checked]:border-[var(--color-link)] data-[state=checked]:bg-[var(--color-link)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
        'disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'pointer-events-none block h-5 w-5 rounded-full bg-[var(--color-surface)] shadow-sm',
          'transition-transform duration-150 data-[state=checked]:translate-x-[20px] data-[state=unchecked]:translate-x-[1px]',
        )}
      />
    </SwitchPrimitive.Root>
  );
});
Switch.displayName = 'Switch';
