'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { administrationKeys, bootstrapKeys } from '@/lib/query/query-keys';
import { createBillingEntity, fetchBillingEntities, updateBillingEntity } from '../api/billing-entities.api';
import type { BillingEntityFields } from '../types/billing-entity.types';

const BILLING_ENTITIES_QUERY_KEY = administrationKeys.billingEntities();
const EMPTY_BILLING_ENTITIES: Awaited<ReturnType<typeof fetchBillingEntities>> = [];

export function useBillingEntities(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const {
    bootstrap,
    isLoading: bootstrapLoading,
    isFetching: bootstrapFetching,
    isUnauthenticated,
    error: bootstrapError,
    refetch: refetchBootstrap,
  } = useBootstrapContext();
  const hasBootstrapBillingEntities = Boolean(bootstrap?.hasBillingEntities);
  const bootstrapEntities = bootstrap?.billingEntities;
  const isEnabled = options?.enabled ?? true;
  const shouldFetchFallback = isEnabled && !isUnauthenticated && !bootstrapLoading && !hasBootstrapBillingEntities;

  const query = useQuery({
    queryKey: BILLING_ENTITIES_QUERY_KEY,
    queryFn: fetchBillingEntities,
    enabled: shouldFetchFallback,
  });

  const createMutation = useMutation({
    mutationFn: (fields: BillingEntityFields) => (
      createBillingEntity(fields, hasBootstrapBillingEntities ? bootstrapEntities : undefined)
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BillingEntityFields }) => (
      updateBillingEntity(id, fields, hasBootstrapBillingEntities ? bootstrapEntities : undefined)
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const reload = hasBootstrapBillingEntities ? () => refetchBootstrap() : () => query.refetch();

  return {
    records: hasBootstrapBillingEntities ? (bootstrapEntities ?? EMPTY_BILLING_ENTITIES) : (query.data ?? EMPTY_BILLING_ENTITIES),
    isLoading: hasBootstrapBillingEntities ? false : (!isUnauthenticated && bootstrapLoading) || query.isLoading,
    isFetching: hasBootstrapBillingEntities ? bootstrapFetching : query.isFetching,
    isSaving: createMutation.isPending || updateMutation.isPending,
    error: (hasBootstrapBillingEntities ? null : (query.error instanceof Error ? query.error.message : bootstrapError?.message ?? null))
      ?? (createMutation.error instanceof Error
        ? createMutation.error.message
        : updateMutation.error instanceof Error
          ? updateMutation.error.message
          : null),
    create: createMutation.mutateAsync,
    update: (id: string, fields: BillingEntityFields) => updateMutation.mutateAsync({ id, fields }),
    reload,
  };
}
