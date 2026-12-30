'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { administrationKeys, bootstrapKeys } from '@/lib/query/query-keys';
import { createBranch, fetchBranches, updateBranch } from '../api/branches.api';
import type { BranchFields } from '../types/branch.types';

const BRANCHES_QUERY_KEY = administrationKeys.branches();
const ALL_BRANCHES_QUERY_KEY = administrationKeys.branchesAll();
const EMPTY_BRANCHES: Awaited<ReturnType<typeof fetchBranches>> = [];

export function useBranches(options?: {
  enabled?: boolean;
  requireCompleteDetails?: boolean;
  includeAll?: boolean;
}) {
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
  const includeAll = options?.includeAll ?? false;
  const hasBootstrapBranches = Boolean(
    bootstrap
    && bootstrap.branches.length > 0
    && (!requireCompleteDetails || bootstrap.hasCompleteBranchDetails),
  );
  const bootstrapBranches = bootstrap?.branches;
  const isEnabled = options?.enabled ?? true;
  const activeQueryKey = includeAll ? ALL_BRANCHES_QUERY_KEY : BRANCHES_QUERY_KEY;
  const shouldFetch = includeAll
    ? isEnabled && !isUnauthenticated
    : isEnabled && !isUnauthenticated && !bootstrapLoading && !hasBootstrapBranches;

  const query = useQuery({
    queryKey: activeQueryKey,
    queryFn: fetchBranches,
    enabled: shouldFetch,
  });
  const createMutation = useMutation({
    mutationFn: (fields: BranchFields) => createBranch(
      fields,
      query.data ?? (hasBootstrapBranches ? bootstrapBranches : undefined),
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ALL_BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BranchFields }) => (
      updateBranch(
        id,
        fields,
        query.data ?? (hasBootstrapBranches ? bootstrapBranches : undefined),
      )
    ),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ALL_BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  const loadError = includeAll
    ? (query.error instanceof Error ? query.error.message : null)
    : hasBootstrapBranches && !query.data
      ? null
      : (query.error instanceof Error ? query.error.message : bootstrapError?.message ?? null);

  const reload = async () => {
    if (includeAll) {
      await queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY });
      const [branchResult] = await Promise.all([
        query.refetch(),
        refetchBootstrap(),
      ]);
      return branchResult;
    }
    if (hasBootstrapBranches) {
      await queryClient.invalidateQueries({ queryKey: ALL_BRANCHES_QUERY_KEY });
      const [bootstrapResult, branchResult] = await Promise.all([
        refetchBootstrap(),
        queryClient.fetchQuery({
          queryKey: BRANCHES_QUERY_KEY,
          queryFn: fetchBranches,
          staleTime: 0,
        }).then(() => ({ error: null })).catch((err: unknown) => ({ error: err })),
      ]);
      return {
        ...bootstrapResult,
        error: branchResult.error ?? bootstrapResult.error,
      };
    }
    await queryClient.invalidateQueries({ queryKey: ALL_BRANCHES_QUERY_KEY });
    return query.refetch();
  };

  return {
    records: query.data ?? (hasBootstrapBranches ? bootstrapBranches : undefined) ?? EMPTY_BRANCHES,
    isLoading: query.data !== undefined
      ? false
      : hasBootstrapBranches
        ? false
        : (isEnabled && !isUnauthenticated && bootstrapLoading) || query.isLoading,
    isFetching: includeAll
      ? query.isFetching
      : (hasBootstrapBranches ? bootstrapFetching : false) || query.isFetching,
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
    reload,
  };
}
