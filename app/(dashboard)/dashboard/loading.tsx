import { LoadingSpinner } from '@/components/common/LoadingSpinner';

export default function DashboardRouteLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <LoadingSpinner label="पृष्ठ लोड हुँदैछ..." />
    </div>
  );
}
