import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { NotificationsPageClient } from '@/features/notifications/components/NotificationsPageClient';
import {
  createServerQueryClient,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function NotificationsRoute({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  await searchParams;
  const queryClient = createServerQueryClient();

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <NotificationsPageClient />
    </HydrationBoundary>
  );
}
