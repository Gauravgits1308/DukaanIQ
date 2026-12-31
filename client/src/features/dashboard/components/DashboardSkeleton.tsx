import { Skeleton } from '../../../components/feedback/Skeleton';

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-[var(--radius-lg)]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Skeleton className="h-72 w-full rounded-[var(--radius-lg)] xl:col-span-2" />
        <Skeleton className="h-72 w-full rounded-[var(--radius-lg)]" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 w-full rounded-[var(--radius-lg)]" />
        <Skeleton className="h-56 w-full rounded-[var(--radius-lg)]" />
      </div>
    </div>
  );
}
