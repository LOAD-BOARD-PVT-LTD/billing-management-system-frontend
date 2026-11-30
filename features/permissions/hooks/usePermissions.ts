'use client';

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { fetchMyPermissions } from '@/features/permissions/api/permission-resource.api';
import type {
  NormalizedPermissions,
  PermissionAction,
  PermissionRequirement,
  PermissionResourceName,
} from '@/features/permissions/types/permission.types';
import {
  createDenyAllPermissions,
  EMPTY_DENY_ALL_PERMISSIONS,
} from '@/features/permissions/utils/normalize-permissions';
import {
  canAll as canAllPermissions,
  canAny as canAnyPermissions,
  evaluatePermission,
  hasBranchAccess as checkBranchAccess,
} from '@/features/permissions/utils/permission-helpers';
import { permissionsKeys } from '@/lib/query/query-keys';

export function usePermissions() {
  const { user, isAuthenticated, isLoading: authLoading, authReady } = useAuth();

  const query = useQuery({
    queryKey: permissionsKeys.me(user?.id, user?.tenantId, user?.role),
    queryFn: () => fetchMyPermissions(user),
    enabled: authReady && isAuthenticated && Boolean(user),
    staleTime: 2 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 10 * 60 * 1000,
  });

  const permissions: NormalizedPermissions = useMemo(() => {
    if (!isAuthenticated || !user) {
      return EMPTY_DENY_ALL_PERMISSIONS;
    }
    if (query.error) {
      return createDenyAllPermissions('ERROR', user);
    }
    return query.data ?? EMPTY_DENY_ALL_PERMISSIONS;
  }, [isAuthenticated, user, query.data, query.error]);

  const isLoading = !authReady || authLoading || (isAuthenticated && query.isLoading);

  const can = useCallback(
    (
      resource: PermissionResourceName,
      action: PermissionAction,
      branchId?: string | number | null,
    ) => {
      if (isLoading) return false;
      return evaluatePermission(permissions, { resource, action, branchId });
    },
    [isLoading, permissions],
  );

  const canAny = useCallback(
    (requirements: readonly PermissionRequirement[]) => {
      if (isLoading) return false;
      return canAnyPermissions(permissions, requirements);
    },
    [isLoading, permissions],
  );

  const canAll = useCallback(
    (requirements: readonly PermissionRequirement[]) => {
      if (isLoading) return false;
      return canAllPermissions(permissions, requirements);
    },
    [isLoading, permissions],
  );

  const hasBranchAccess = useCallback(
    (branchId: string | number | null | undefined) => {
      if (isLoading) return false;
      return checkBranchAccess(permissions, branchId);
    },
    [isLoading, permissions],
  );

  return {
    permissions,
    isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    can,
    canAny,
    canAll,
    hasBranchAccess,
    refetch: query.refetch,
  };
}
