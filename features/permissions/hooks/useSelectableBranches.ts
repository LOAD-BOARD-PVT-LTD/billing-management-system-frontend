'use client';

import { useQuery } from '@tanstack/react-query';

import {
  fetchSelectableSthaniyaBranches,
  type SelectableSthaniyaBranches,
} from '@/features/permissions/api/access-branches.api';
import { isForbiddenError, isNotFoundError } from '@/lib/api/errors';
import { accessKeys } from '@/lib/query/query-keys';

const ACCESS_BRANCHES_GC_TIME = typeof window === 'undefined' ? Infinity : 30 * 60 * 1000;

export function useSelectableBranches(enabled = true) {
  return useQuery<SelectableSthaniyaBranches | null>({
    queryKey: accessKeys.selectableBranches(),
    queryFn: async ({ signal }) => {
      try {
        return await fetchSelectableSthaniyaBranches(signal);
      } catch (error) {
        if (isForbiddenError(error) || isNotFoundError(error)) {
          return null;
        }
        throw error;
      }
    },
    enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: ACCESS_BRANCHES_GC_TIME,
    retry: false,
  });
}
