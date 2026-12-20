import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { VehicleTypeList } from '@/features/vehicle/type/components/VehicleTypeList';
import {
  createServerQueryClient,
  getServerSessionContext,
  prefetchServerVehicleTypes,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VehicleTypesPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [, session] = await Promise.all([
    searchParams,
    getServerSessionContext(),
  ]);
  const queryClient = createServerQueryClient();

  if (session) {
    await prefetchServerVehicleTypes(queryClient, session);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <VehicleTypeList />
    </HydrationBoundary>
  );
}
