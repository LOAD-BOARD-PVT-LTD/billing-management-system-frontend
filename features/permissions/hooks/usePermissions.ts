'use client';

import { useCallback, useContext, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { PermissionsContext } from '@/contexts/permissions-context';
import { fetchMyPermissions } from '@/features/permissions/api/permission-resource.api';
import type {
  NormalizedPermissions,
  PermissionAction,
  PermissionRequirement,
  PermissionResourceName,
} from '@/features/permissions/types/permission.types';
import {
  createDefaultUserPermissions,
  createSuperAdminPermissions,
  createDenyAllPermissions,
  EMPTY_DENY_ALL_PERMISSIONS,
  isStandardUserRole,
  isSuperAdminRole,
} from '@/features/permissions/utils/normalize-permissions';
import {
  canAll as canAllPermissions,
  canAny as canAnyPermissions,
  evaluatePermission,
  hasBranchAccess as checkBranchAccess,
} from '@/features/permissions/utils/permission-helpers';
import { permissionsKeys } from '@/lib/query/query-keys';

export function usePermissions() {
  const sharedContext = useContext(PermissionsContext);
  const { user, isAuthenticated, isLoading: authLoading, authReady } = useAuth();
  const isSuperAdmin = isSuperAdminRole(user?.role);

  const query = useQuery({
    queryKey: permissionsKeys.me(user?.id, user?.tenantId, user?.role),
    queryFn: () => fetchMyPermissions(user),
    enabled: !sharedContext && !isSuperAdmin && authReady && isAuthenticated && Boolean(user),
    staleTime: 5 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  const permissions: NormalizedPermissions = useMemo(() => {
    if (!isAuthenticated || !user) {
      return EMPTY_DENY_ALL_PERMISSIONS;
    }
    if (isSuperAdmin) {
      return createSuperAdminPermissions(user);
    }
    if (query.error) {
      if (isStandardUserRole(user.role)) {
        return createDefaultUserPermissions(user);
      }
      return createDenyAllPermissions('ERROR', user);
    }
    return query.data ?? EMPTY_DENY_ALL_PERMISSIONS;
  }, [isAuthenticated, isSuperAdmin, user, query.data, query.error]);

  const isLoading = !authReady || authLoading || (!isSuperAdmin && isAuthenticated && query.isLoading);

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

  if (sharedContext) {
    return sharedContext;
  }

  return {
    permissions,
    isLoading,
    isReady: !isLoading && (!isAuthenticated || permissions.loaded || Boolean(query.error)),
    error: query.error instanceof Error ? query.error.message : null,
    can,
    canAny,
    canAll,
    hasBranchAccess,
    refetch: query.refetch,
  };
}
