import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { BillingNewClient } from '@/app/(dashboard)/dashboard/billing-new/BillingNewClient';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerBillingNew,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function BillingNewPage({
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
    await prefetchServerBillingNew(queryClient, session, bootstrap);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BillingNewClient />
    </HydrationBoundary>
  );
}
