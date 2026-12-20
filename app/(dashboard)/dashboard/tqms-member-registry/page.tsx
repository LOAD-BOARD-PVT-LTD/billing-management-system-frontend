import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { TqmsMemberRegistryPage } from '@/features/vehicle/tqms';
import {
  createServerQueryClient,
  getServerSessionContext,
  prefetchServerTqmsMemberRegistry,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function TqmsMemberRegistryRoute({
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
    await prefetchServerTqmsMemberRegistry(queryClient, session, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <TqmsMemberRegistryPage />
    </HydrationBoundary>
  );
}
