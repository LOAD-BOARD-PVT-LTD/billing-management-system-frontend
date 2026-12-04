import { LoadingSpinner } from '@/components/common/LoadingSpinner';

export default function PlatformRouteLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <LoadingSpinner label="Loading platform view..." />
    </div>
  );
}
