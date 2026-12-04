'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { administrationKeys, bootstrapKeys } from '@/lib/query/query-keys';
import { createBillingEntity, fetchBillingEntities, updateBillingEntity } from '../api/billing-entities.api';
import type { BillingEntityFields } from '../types/billing-entity.types';

const BILLING_ENTITIES_QUERY_KEY = administrationKeys.billingEntities();
const EMPTY_BILLING_ENTITIES: Awaited<ReturnType<typeof fetchBillingEntities>> = [];

export function useBillingEntities() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: BILLING_ENTITIES_QUERY_KEY,
    queryFn: fetchBillingEntities,
    staleTime: 30 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });

  const createMutation = useMutation({
    mutationFn: createBillingEntity,
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BillingEntityFields }) => updateBillingEntity(id, fields),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const reload = () => queryClient.invalidateQueries({ queryKey: BILLING_ENTITIES_QUERY_KEY });

  return {
    records: query.data ?? EMPTY_BILLING_ENTITIES,
    isLoading: query.isLoading,
    isSaving: createMutation.isPending || updateMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : createMutation.error instanceof Error
        ? createMutation.error.message
        : updateMutation.error instanceof Error
          ? updateMutation.error.message
          : null,
    create: createMutation.mutateAsync,
    update: (id: string, fields: BillingEntityFields) => updateMutation.mutateAsync({ id, fields }),
    reload,
  };
}
