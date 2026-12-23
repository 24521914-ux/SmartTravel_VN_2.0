import type { ReactNode } from 'react';
import { Icon } from './Icon';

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
    <div className="trip-guest-stack">
      <section className="trip-auth-gate" aria-labelledby={headingId}>
        <div className="trip-auth-login">
          <div className="trip-auth-copy">
            <p className="trip-auth-eyebrow">
              <Icon name="compass" size={18} />
              {eyebrow}
            </p>
            <h2 id={headingId}>{title}</h2>
            <p className="trip-auth-description">{description}</p>
            <button type="button" className="btn-primary trip-auth-submit" onClick={onSignIn}>
              {ctaLabel}
              <Icon name="arrow" size={19} />
            </button>
            <p className="trip-auth-note">
              <Icon name="lock" size={15} />
              {note}
            </p>
          </div>
        </div>
        <article className="trip-auth-visual" aria-labelledby={visualHeadingId}>
          <img
            className="trip-auth-image"
            src={imageSrc}
            alt={imageAlt}
            width={1600}
            height={1067}
            loading="eager"
            decoding="async"
          />
          <div className="trip-auth-image-shade" aria-hidden="true" />
          <div className="trip-auth-visual-top">
            <span className="trip-auth-location">
              <Icon name="pin" size={16} />
              {locationLabel}
            </span>
            <span className="trip-auth-photo-label">{photoLabel}</span>
          </div>
          <div className="trip-auth-visual-copy">
            <p>{visualEyebrow}</p>
            <h3 id={visualHeadingId}>{visualTitle}</h3>
            <span>{visualSubtitle}</span>
          </div>
        </article>
      </section>
      {children}
    </div>
  );
}
