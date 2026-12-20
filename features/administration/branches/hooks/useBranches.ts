'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { administrationKeys, bootstrapKeys } from '@/lib/query/query-keys';
import { createBranch, fetchBranches, updateBranch } from '../api/branches.api';
import type { BranchFields } from '../types/branch.types';

const BRANCHES_QUERY_KEY = administrationKeys.branches();
const EMPTY_BRANCHES: Awaited<ReturnType<typeof fetchBranches>> = [];

export function useBranches(options?: { enabled?: boolean; requireCompleteDetails?: boolean }) {
  const queryClient = useQueryClient();
  const {
    bootstrap,
    isLoading: bootstrapLoading,
    isFetching: bootstrapFetching,
    isUnauthenticated,
    error: bootstrapError,
    refetch: refetchBootstrap,
  } = useBootstrapContext();
  const requireCompleteDetails = options?.requireCompleteDetails ?? true;
  const hasBootstrapBranches = Boolean(
    bootstrap
    && bootstrap.branches.length > 0
    && (!requireCompleteDetails || bootstrap.hasCompleteBranchDetails),
  );
  const bootstrapBranches = bootstrap?.branches;
  const isEnabled = options?.enabled ?? true;
  const shouldFetchFallback = isEnabled && !isUnauthenticated && !bootstrapLoading && !hasBootstrapBranches;

  const query = useQuery({
    queryKey: BRANCHES_QUERY_KEY,
    queryFn: fetchBranches,
    enabled: shouldFetchFallback,
  });
  const createMutation = useMutation({
    mutationFn: (fields: BranchFields) => createBranch(fields, hasBootstrapBranches ? bootstrapBranches : undefined),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BranchFields }) => (
      updateBranch(id, fields, hasBootstrapBranches ? bootstrapBranches : undefined)
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const loadError = hasBootstrapBranches
    ? null
    : (query.error instanceof Error ? query.error.message : bootstrapError?.message ?? null);

  return {
    records: hasBootstrapBranches ? (bootstrapBranches ?? EMPTY_BRANCHES) : (query.data ?? EMPTY_BRANCHES),
    isLoading: hasBootstrapBranches ? false : (isEnabled && !isUnauthenticated && bootstrapLoading) || query.isLoading,
    isFetching: hasBootstrapBranches ? bootstrapFetching : query.isFetching,
    isSaving: createMutation.isPending || updateMutation.isPending,
    loadError,
    error: loadError
      ?? (createMutation.error instanceof Error
        ? createMutation.error.message
        : updateMutation.error instanceof Error
          ? updateMutation.error.message
          : null),
    create: createMutation.mutateAsync,
    update: (id: string, fields: BranchFields) => updateMutation.mutateAsync({ id, fields }),
    reload: hasBootstrapBranches ? () => refetchBootstrap() : () => query.refetch(),
  };
}
