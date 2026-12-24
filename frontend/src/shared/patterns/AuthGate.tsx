import type { ReactNode } from 'react';
import { Button, Card, Icon } from '../ui';

export interface AuthGateProps {
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  note: string;
  onSignIn: () => void;
  imageSrc: string;
  imageAlt: string;
  locationLabel: string;
  photoLabel: string;
  visualEyebrow: string;
  visualTitle: string;
  visualSubtitle: string;
  headingId?: string;
  visualHeadingId?: string;
  children?: ReactNode;
}

export function AuthGate({
  eyebrow,
  title,
  description,
  ctaLabel,
  note,
  onSignIn,
  imageSrc,
  imageAlt,
  locationLabel,
  photoLabel,
  visualEyebrow,
  visualTitle,
  visualSubtitle,
  headingId = 'auth-gate-title',
  visualHeadingId = 'auth-gate-visual-title',
  children,
}: AuthGateProps) {
  return (
    <div data-ui-v2 className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <section
        aria-labelledby={headingId}
        className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch"
      >
        <Card className="flex flex-col justify-center gap-4 p-6 sm:p-10 lg:col-span-6">
          <p className="m-0 inline-flex items-center gap-2 text-[12px] leading-[18px] font-semibold tracking-[0.06em] uppercase text-[var(--color-link)]">
            <Icon name="compass" size={16} />
            {eyebrow}
          </p>
          <h2
            id={headingId}
            className="m-0 text-[28px] leading-[36px] font-bold text-[var(--color-heading)] sm:text-[32px] sm:leading-[40px]"
          >
            {title}
          </h2>
          <p className="m-0 text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
            {description}
          </p>
          <div className="pt-2">
            <Button variant="primary" size="lg" onClick={onSignIn}>
              <span>{ctaLabel}</span>
              <Icon name="arrow" size={18} />
            </Button>
          </div>
          <p className="m-0 inline-flex items-center gap-2 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
            <Icon name="lock" size={15} className="shrink-0" />
            {note}
          </p>
        </Card>

        <article
          aria-labelledby={visualHeadingId}
          className="flex flex-col overflow-hidden rounded-[20px] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)] lg:col-span-6"
        >
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)] lg:aspect-auto lg:min-h-[260px] lg:flex-1">
            <img
              src={imageSrc}
              alt={imageAlt}
              width={1600}
              height={1067}
              loading="eager"
              decoding="async"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col gap-1.5 px-3 pb-3 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[var(--color-link)]">
                <Icon name="pin" size={14} />
                {locationLabel}
              </span>
              <span className="text-[var(--color-text-secondary)]">{photoLabel}</span>
            </div>
            <p className="m-0 text-[12px] font-semibold tracking-[0.04em] uppercase text-[var(--color-text-secondary)]">
              {visualEyebrow}
            </p>
            <h3
              id={visualHeadingId}
              className="m-0 text-[20px] leading-[28px] font-bold text-[var(--color-heading)]"
            >
              {visualTitle}
            </h3>
            <span className="text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
              {visualSubtitle}
            </span>
          </div>
        </article>
      </section>

      {children}
    </div>
  );
}
