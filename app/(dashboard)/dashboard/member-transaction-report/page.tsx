import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { MemberTransactionReportPage } from '@/features/reports/components/MemberTransactionReportPage';
import {
  createServerQueryClient,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function MemberTransactionReportRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  const queryClient = createServerQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <MemberTransactionReportPage />
    </HydrationBoundary>
  );
}
