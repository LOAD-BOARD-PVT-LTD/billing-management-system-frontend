import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { VehicleBlacklistPage } from '@/features/vehicle/blacklist';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerVehicleBlacklist,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VehicleBlacklistRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [, session, bootstrap] = await Promise.all([
    searchParams,
    getServerSessionContext(),
    getServerBootstrap(),
  ]);
  const queryClient = createServerQueryClient();

  if (session) {
    await prefetchServerVehicleBlacklist(queryClient, session, bootstrap);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <VehicleBlacklistPage />
    </HydrationBoundary>
  );
}
