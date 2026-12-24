import { forwardRef, type HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const cardVariants = cva(
  'bg-[var(--color-surface)] text-[var(--color-text-primary)] border border-[var(--color-border)]',
  {
    variants: {
      kind: {
        place: 'rounded-[20px] shadow-[var(--shadow-card)] border-transparent',
        panel: 'rounded-[16px] p-5',
        subpanel: 'rounded-[12px] p-4',
      },
    },
    defaultVariants: {
      kind: 'panel',
    },
  },
);

export interface CardProps
  extends HTMLAttributes<HTMLElement>,
    VariantProps<typeof cardVariants> {
  as?: 'div' | 'article';
}

export const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { as = 'div', kind = 'panel', className, ...props },
  ref,
) {
  const Component = as;
  return <Component ref={ref as any} className={cn(cardVariants({ kind }), className)} {...props} />;
});

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1', className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        'm-0 text-[18px] leading-[26px] md:text-[20px] md:leading-[28px] font-semibold text-[var(--color-heading)]',
        className,
      )}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-3', className)} {...props} />;
}
