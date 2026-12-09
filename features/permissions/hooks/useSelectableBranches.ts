'use client';

import { useQuery } from '@tanstack/react-query';

import {
  fetchSelectableSthaniyaBranches,
  type SelectableSthaniyaBranches,
} from '@/features/permissions/api/access-branches.api';
import { isForbiddenError, isNotFoundError } from '@/lib/api/errors';
import { accessKeys } from '@/lib/query/query-keys';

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
    retry: false,
  });
}
