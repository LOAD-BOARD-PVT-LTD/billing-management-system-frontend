import { dehydrate, HydrationBoundary } from '@tanstack/react-query';

import { BillingRulesPage } from '@/features/billing-rules/components/BillingRulesPage';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
  prefetchServerBillingRules,
  type ServerSearchParamsRecord,
} from '@/lib/api/server-fetch';

export const dynamic = 'force-dynamic';

export default async function BillingRuleEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ ruleId: string }>;
  searchParams: Promise<ServerSearchParamsRecord>;
}) {
  const [{ ruleId }, , session, bootstrap] = await Promise.all([
    params,
    searchParams,
    getServerSessionContext(),
    getServerBootstrap(),
  ]);
  const queryClient = createServerQueryClient();

  if (session) {
    await prefetchServerBillingRules(queryClient, session, bootstrap);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <BillingRulesPage editRuleId={ruleId} />
    </HydrationBoundary>
  );
}
