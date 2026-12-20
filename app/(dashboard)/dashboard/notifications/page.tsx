import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { SmsProviderSettingsControl, SmsTemplatesControl } from '@/features/notifications';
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
      <div className="mx-auto max-w-5xl space-y-4 py-2">
        <SmsProviderSettingsControl />
        <SmsTemplatesControl />
      </div>
    </HydrationBoundary>
  );
}
