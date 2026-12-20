import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { VehicleCategoryReportPage } from '@/features/reports/components/VehicleCategoryReportPage';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerVehicleCategoryReport,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function VehicleSpecificIncomeReportRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [resolvedSearchParams, session, bootstrap] = await Promise.all([
    searchParams,
    getServerSessionContext(),
    getServerBootstrap(),
  ]);
  const queryClient = createServerQueryClient();

  if (session) {
    await prefetchServerVehicleCategoryReport(queryClient, session, bootstrap, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <VehicleCategoryReportPage />
    </HydrationBoundary>
  );
}
