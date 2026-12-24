import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Button } from './Button';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
  className?: string;
}

function buildItems(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push('ellipsis');
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total - 1) items.push('ellipsis');
  items.push(total);
  return items;
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  ariaLabel,
  className,
}: PaginationProps) {
  const { text } = useAppPreferences();
  if (totalPages <= 1) return null;

  const safePage = Math.max(1, Math.min(totalPages, currentPage));
  const items = buildItems(safePage, totalPages);

  return (
    <nav
      aria-label={ariaLabel ?? text('Phân trang', 'Pagination')}
      className={cn('flex flex-wrap items-center justify-center gap-1.5', className)}
    >
      <Button
        variant="outline"
        size="icon"
        icon="arrowLeft"
        disabled={safePage <= 1}
        aria-label={text('Trang trước', 'Previous page')}
        onClick={() => onPageChange(safePage - 1)}
      />
      {items.map((entry, idx) =>
        entry === 'ellipsis' ? (
          <span
            key={`ell-${idx}`}
            aria-hidden="true"
            className="inline-flex h-11 min-w-8 items-center justify-center text-[14px] text-[var(--color-text-secondary)]"
          >
            …
          </span>
        ) : (
          <Button
            key={entry}
            variant={safePage === entry ? 'secondary' : 'outline'}
            size="sm"
            aria-current={safePage === entry ? 'page' : undefined}
            aria-label={text(`Trang ${entry}`, `Page ${entry}`)}
            onClick={() => onPageChange(entry)}
            className={cn(
              'min-h-11 min-w-11 px-3 tabular-nums',
              safePage === entry && 'border-[var(--color-link)] font-bold',
            )}
          >
            {entry}
          </Button>
        ),
      )}
      <Button
        variant="outline"
        size="icon"
        icon="arrow"
        disabled={safePage >= totalPages}
        aria-label={text('Trang sau', 'Next page')}
        onClick={() => onPageChange(safePage + 1)}
      />
    </nav>
  );
}
