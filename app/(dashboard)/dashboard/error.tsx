'use client';

import { RouteErrorFallback } from '@/components/feedback/RouteErrorFallback';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorFallback
      error={error}
      reset={reset}
      backHref="/dashboard"
      backLabel="ड्यासबोर्डमा फर्कनुहोस्"
      title="ड्यासबोर्ड लोड गर्न समस्या आयो"
    />
  );
}
