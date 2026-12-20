import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { DashboardHome } from '@/features/dashboard/pages/DashboardHome';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerDashboardOverview,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({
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
    await prefetchServerDashboardOverview(queryClient, session, bootstrap, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <DashboardHome />
    </HydrationBoundary>
  );
}
