import { Skeleton } from '../primitives/Skeleton';

export function AttendanceCodeSkeleton() {
  return (
    <div aria-label="Loading attendance code" className="attendance-code-skeleton flex">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} />
      ))}
    </div>
  );
}
