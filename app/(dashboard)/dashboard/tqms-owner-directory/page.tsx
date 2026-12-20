import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { TqmsOwnerDirectoryPage } from '@/features/vehicle/tqms';
import {
  createServerQueryClient,
  getServerSessionContext,
  prefetchServerTqmsOwnerDirectory,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function TqmsOwnerDirectoryRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [resolvedSearchParams, session] = await Promise.all([
    searchParams,
    getServerSessionContext(),
  ]);
  const queryClient = createServerQueryClient();

  if (session) {
    await prefetchServerTqmsOwnerDirectory(queryClient, session, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <TqmsOwnerDirectoryPage />
    </HydrationBoundary>
  );
}
