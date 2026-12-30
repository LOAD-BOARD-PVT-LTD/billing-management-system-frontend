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
    onSuccess: async (created) => {
      queryClient.setQueryData<Awaited<ReturnType<typeof fetchBillingEntities>>>(
        BILLING_ENTITIES_QUERY_KEY,
        (current) => {
          const base = current ?? (hasBootstrapBillingEntities ? bootstrapEntities : undefined) ?? [];
          const filtered = base.filter((item) => item.id !== created.id);
          return [...filtered, created];
        },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
      ]);
      if (hasBootstrapBillingEntities) {
        await refetchBootstrap();
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BillingEntityFields }) => (
      updateBillingEntity(id, fields, hasBootstrapBillingEntities ? bootstrapEntities : undefined)
    ),
    onSuccess: async (_data, { id, fields }) => {
      const normalizedLogoUrl = fields.logoUrl?.trim() || undefined;
      queryClient.setQueryData<Awaited<ReturnType<typeof fetchBillingEntities>>>(
        BILLING_ENTITIES_QUERY_KEY,
        (current) => {
          const base = current ?? (hasBootstrapBillingEntities ? bootstrapEntities : undefined);
          if (!base) return current;
          return base.map((item) => (
            item.id === id
              ? {
                  ...item,
                  ...fields,
                  id,
                  logoUrl: normalizedLogoUrl,
                }
              : item
          ));
        },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
      ]);
      if (hasBootstrapBillingEntities) {
        await refetchBootstrap();
      }
    },
  });

  const reload = async () => {
    if (hasBootstrapBillingEntities) {
      const [bootstrapResult, entitiesResult] = await Promise.all([
        refetchBootstrap(),
        queryClient.fetchQuery({
          queryKey: BILLING_ENTITIES_QUERY_KEY,
          queryFn: fetchBillingEntities,
          staleTime: 0,
        }).then(() => ({ error: null })).catch((err: unknown) => ({ error: err })),
      ]);
      return {
        ...bootstrapResult,
        error: entitiesResult.error ?? bootstrapResult.error,
      };
    }
    return query.refetch();
  };

  return {
    records: query.data ?? (hasBootstrapBillingEntities ? bootstrapEntities : undefined) ?? EMPTY_BILLING_ENTITIES,
    isLoading: hasBootstrapBillingEntities && !query.data
      ? false
      : (!isUnauthenticated && bootstrapLoading) || query.isLoading,
    isFetching: (hasBootstrapBillingEntities ? bootstrapFetching : false) || query.isFetching,
    isSaving: createMutation.isPending || updateMutation.isPending,
    error: ((hasBootstrapBillingEntities && !query.data) ? null : (query.error instanceof Error ? query.error.message : bootstrapError?.message ?? null))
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
