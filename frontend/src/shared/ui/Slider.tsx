import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '../lib/cn';

export interface SliderProps extends React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> {
  thumbLabels?: string[];
}

export const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, thumbLabels, value, defaultValue, ...props }, ref) => {
  const thumbCount = (value ?? defaultValue ?? [0]).length;

  return (
    <SliderPrimitive.Root
      ref={ref}
      value={value}
      defaultValue={defaultValue}
      className={cn(
        'relative flex w-full touch-none select-none items-center py-2',
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-[var(--color-border)]">
        <SliderPrimitive.Range className="absolute h-full bg-[var(--color-link)]" />
      </SliderPrimitive.Track>
      {Array.from({ length: thumbCount }, (_, idx) => (
        <SliderPrimitive.Thumb
          key={idx}
          aria-label={thumbLabels?.[idx]}
          className={cn(
            'block h-5 w-5 cursor-pointer rounded-full border-2 border-[var(--color-link)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]',
            'transition-transform duration-150',
            'hover:scale-105',
            'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
            'disabled:pointer-events-none',
          )}
        />
      ))}
    </SliderPrimitive.Root>
  );
});
Slider.displayName = 'Slider';
