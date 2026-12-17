'use client';

import { useCallback, useMemo } from 'react';

import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import {
  filterAllowedBranches,
  isOrgWideBranchScope,
} from '@/features/permissions/utils/permission-helpers';

export function useBranchAccess() {
  const { permissions, isLoading, hasBranchAccess } = usePermissions();

  const isAllBranches = useMemo(
    () => !isLoading && isOrgWideBranchScope(permissions),
    [isLoading, permissions],
  );

  const filterBranches = useCallback(
    <T extends { id?: string | number; name?: string; code?: string }>(branches: readonly T[]): T[] => {
      if (isLoading) return [];
      return filterAllowedBranches(branches, permissions);
    },
    [isLoading, permissions],
  );

  return {
    allowedBranchIds: permissions.branchIds,
    isAllBranches,
    isLoading,
    canAccessBranch: hasBranchAccess,
    filterBranches,
  };
}
