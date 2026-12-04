'use client';

import { RouteErrorFallback } from '@/components/feedback/RouteErrorFallback';

export default function PlatformError({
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
      backHref="/platform/roles"
      backLabel="प्लेटफर्ममा फर्कनुहोस्"
      title="प्लेटफर्म पृष्ठ लोड गर्न समस्या आयो"
    />
  );
}
