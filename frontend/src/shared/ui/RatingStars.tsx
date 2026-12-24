import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Icon } from './Icon';

export interface RatingStarsProps {
  rating: number;
  max?: number;
  size?: number;
  interactive?: boolean;
  onChange?: (rating: number) => void;
}

export function RatingStars({
  rating,
  max = 5,
  size = 16,
  interactive = false,
  onChange,
}: RatingStarsProps) {
  const { text } = useAppPreferences();
  return (
    <div
      className="rating-stars inline-flex items-center gap-[3px]"
      aria-label={text(`Đánh giá: ${rating} trên ${max} sao`, `Rating: ${rating} out of ${max} stars`)}
    >
      {Array.from({ length: max }, (_, index) => {
        const starValue = index + 1;
        const isFilled = starValue <= Math.round(rating);
        return interactive ? (
          <button
            type="button"
            key={index}
            onClick={() => onChange?.(starValue)}
            className={cn(
              'inline-flex cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent p-0.5',
              'focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:outline-offset-[2px]',
              isFilled ? 'text-[var(--action-primary-bg)]' : 'text-[var(--color-border-control)]',
            )}
            aria-label={text(`${starValue} sao`, `${starValue} stars`)}
          >
            <Icon name="star" size={size} weight={isFilled ? 'fill' : 'regular'} />
          </button>
        ) : (
          <span
            key={index}
            className={cn(
              'inline-flex items-center',
              isFilled ? 'text-[var(--action-primary-bg)]' : 'text-[var(--color-border-control)]',
            )}
          >
            <Icon name="star" size={size} weight={isFilled ? 'fill' : 'regular'} />
          </span>
        );
      })}
    </div>
  );
}
