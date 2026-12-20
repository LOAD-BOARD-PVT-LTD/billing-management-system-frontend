import { Suspense } from 'react';
import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { AdminSettingsPage } from '@/features/settings/components/AdminSettingsPage';
import {
  createServerQueryClient,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function SettingsRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  const queryClient = createServerQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Suspense fallback={<LoadingSpinner label="सेटिङ लोड हुँदैछ" />}>
        <AdminSettingsPage />
      </Suspense>
    </HydrationBoundary>
  );
}
