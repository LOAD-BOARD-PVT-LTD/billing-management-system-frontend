'use client';

import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import {
  evaluatePermission,
  isOrgWideBranchScope,
} from '@/features/permissions/utils/permission-helpers';

export interface FilterVisibility {
  showBranchFilter: boolean;
  showUserFilter: boolean;
}

/**
 * Resolves which cross-scope filters (Branch, User) should be visible
 * based on the active permission policy rather than hardcoded role names.
 */
export function resolveFilterVisibility(
  permissions: NormalizedPermissions | null | undefined,
): FilterVisibility {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return { showBranchFilter: false, showUserFilter: false };
  }

  const hasMultiBranchScope =
    isOrgWideBranchScope(permissions)
    || permissions.branchIds.filter((id) => id !== '*').length > 1;

  return {
    showBranchFilter: hasMultiBranchScope,
    showUserFilter: evaluatePermission(permissions, {
      resource: 'UserResource',
      action: 'READ',
    }),
  };
}

export function useFilterVisibility(): FilterVisibility {
  const { permissions, isLoading } = usePermissions();
  if (isLoading) {
    return { showBranchFilter: false, showUserFilter: false };
  }
  return resolveFilterVisibility(permissions);
}
