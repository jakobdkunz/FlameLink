import { Skeleton } from '../primitives/Skeleton';

export function AttendanceCodeSkeleton() {
  return (
    <div aria-label="Loading attendance code" className="flex gap-3 sm:gap-4">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-20 w-14 rounded-2xl sm:h-[7.5rem] sm:w-[5.5rem]" />
      ))}
    </div>
  );
}
