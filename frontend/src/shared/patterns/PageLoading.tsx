import { Skeleton } from '../ui';

/** Route-level loading state: keeps the page frame stable while a lazy screen or the session loads. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div role="status" className="st-container flex flex-col gap-6 py-8 lg:py-10">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-10 w-64 max-w-full rounded-[12px]" />
        <Skeleton className="h-5 w-[420px] max-w-full rounded-[8px]" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6" aria-hidden="true">
        <Skeleton className="h-64 rounded-[20px]" />
        <Skeleton className="hidden h-64 rounded-[20px] sm:block" />
        <Skeleton className="hidden h-64 rounded-[20px] lg:block" />
      </div>
    </div>
  );
}
