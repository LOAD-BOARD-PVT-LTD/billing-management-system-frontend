import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { ReceiptList } from '@/features/receipts/components/ReceiptList';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerReceipts,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function ReceiptsPage({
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
    await prefetchServerReceipts(queryClient, session, bootstrap, resolvedSearchParams);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ReceiptList />
    </HydrationBoundary>
  );
}
