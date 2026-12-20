import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { FeeHeadWiseReportPage } from '@/features/reports/components/FeeHeadWiseReportPage';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerFeeHeadReport,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function TitleWiseIncomeReportRoute({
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
    await prefetchServerFeeHeadReport(queryClient, session, bootstrap, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <FeeHeadWiseReportPage />
    </HydrationBoundary>
  );
}
