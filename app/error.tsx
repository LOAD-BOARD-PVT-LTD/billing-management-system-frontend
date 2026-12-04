'use client';

import { RouteErrorFallback } from '@/components/feedback/RouteErrorFallback';

export default function RootError({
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
      backHref="/login"
      backLabel="लगइन पृष्ठमा जानुहोस्"
    />
  );
}
