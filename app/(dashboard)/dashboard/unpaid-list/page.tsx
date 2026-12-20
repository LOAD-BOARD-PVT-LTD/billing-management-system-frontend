import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { VehicleCompliancePage } from '@/features/vehicle/compliance';
import {
  createServerQueryClient,
  getServerSessionContext,
  prefetchServerVehicleCompliance,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function UnpaidListRoute({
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
    await prefetchServerVehicleCompliance(queryClient, session, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <VehicleCompliancePage />
    </HydrationBoundary>
  );
}
