import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { BranchesFeature } from '@/features/administration/branches';
import {
  createServerQueryClient,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function BranchesPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  const queryClient = createServerQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BranchesFeature />
    </HydrationBoundary>
  );
}
