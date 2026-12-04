'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { administrationKeys, bootstrapKeys } from '@/lib/query/query-keys';
import { createBranch, fetchBranches, updateBranch } from '../api/branches.api';
import type { BranchFields } from '../types/branch.types';

const BRANCHES_QUERY_KEY = administrationKeys.branches();
const EMPTY_BRANCHES: Awaited<ReturnType<typeof fetchBranches>> = [];

export function useBranches(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: BRANCHES_QUERY_KEY,
    queryFn: fetchBranches,
    enabled: options?.enabled ?? true,
    staleTime: 30 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });
  const createMutation = useMutation({
    mutationFn: createBranch,
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: BranchFields }) => updateBranch(id, fields),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
    ]),
  });

  return {
    records: query.data ?? EMPTY_BRANCHES,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSaving: createMutation.isPending || updateMutation.isPending,
    loadError: query.error instanceof Error ? query.error.message : null,
    error: query.error instanceof Error
      ? query.error.message
      : createMutation.error instanceof Error
        ? createMutation.error.message
        : updateMutation.error instanceof Error
          ? updateMutation.error.message
          : null,
    create: createMutation.mutateAsync,
    update: (id: string, fields: BranchFields) => updateMutation.mutateAsync({ id, fields }),
    reload: () => query.refetch(),
  };
}
