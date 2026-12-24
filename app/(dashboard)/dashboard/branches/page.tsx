import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { BranchesFeature } from '@/features/administration/branches';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerBranches,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function BranchesPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [, session, bootstrap] = await Promise.all([
    searchParams,
    getServerSessionContext(),
    getServerBootstrap(),
  ]);
  const queryClient = createServerQueryClient(session, bootstrap);

  if (session) {
    await prefetchServerBranches(queryClient, session, bootstrap);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BranchesFeature />
    </HydrationBoundary>
  );
}
