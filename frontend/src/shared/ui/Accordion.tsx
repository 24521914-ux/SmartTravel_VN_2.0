import * as React from 'react';
import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { cn } from '../lib/cn';
import { Icon } from './Icon';
import { usePressGlass } from './usePressGlass';

export const Accordion = AccordionPrimitive.Root;

export const AccordionItem = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Item>
>(({ className, ...props }, ref) => (
  <AccordionPrimitive.Item
    ref={ref}
    className={cn('border-b border-[var(--color-border)] last:border-b-0', className)}
    {...props}
  />
));
AccordionItem.displayName = 'AccordionItem';

export const AccordionTrigger = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Trigger>
>(({ className, children, disabled, ...props }, ref) => {
  const { pressProps: press } = usePressGlass({ disabled: Boolean(disabled) });
  return (
    <AccordionPrimitive.Header className="m-0 flex">
      <AccordionPrimitive.Trigger
        ref={ref}
        disabled={disabled}
        className={cn(
          'press-glass flex min-h-11 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[10px] border-0 bg-transparent px-2 py-2.5 text-left',
          'text-[14px] leading-[20px] font-semibold text-[var(--color-heading)]',
          'transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]',
          'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          '[&[data-state=open]>svg]:rotate-180',
          className,
        )}
        style={{ '--press-glass-radius': '10px' } as React.CSSProperties}
        {...press}
        {...props}
      >
        <span>{children}</span>
        <Icon
          name="chevronDown"
          size={16}
          className="shrink-0 text-[var(--color-text-secondary)] transition-transform duration-200"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
});
AccordionTrigger.displayName = 'AccordionTrigger';

export const AccordionContent = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Content
    ref={ref}
    data-slot="accordion-content"
    className={cn(
      'overflow-hidden text-[14px] leading-[20px] text-[var(--color-text-primary)]',
      'data-[state=open]:animate-[st-accordion-down_240ms_cubic-bezier(0.16,1,0.3,1)_forwards]',
      'data-[state=closed]:animate-[st-accordion-up_180ms_cubic-bezier(0.4,0,1,1)_forwards]',
      className,
    )}
    {...props}
  >
    <div className="px-2 pb-3 pt-1">{children}</div>
  </AccordionPrimitive.Content>
));
AccordionContent.displayName = 'AccordionContent';
