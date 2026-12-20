import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { BillingEntitiesFeature } from '@/features/administration/billing-entities';
import {
  createServerQueryClient,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function BillingEntitiesPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  const queryClient = createServerQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BillingEntitiesFeature />
    </HydrationBoundary>
  );
}
