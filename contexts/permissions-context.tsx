'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { fetchMyPermissions } from '@/features/permissions/api/permission-resource.api';
import { isApiError } from '@/lib/api/errors';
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

export interface PermissionsContextValue {
  permissions: NormalizedPermissions;
  isLoading: boolean;
  isReady: boolean;
  error: string | null;
  can: (
    resource: PermissionResourceName,
    action: PermissionAction,
    branchId?: string | number | null,
  ) => boolean;
  canAny: (requirements: readonly PermissionRequirement[]) => boolean;
  canAll: (requirements: readonly PermissionRequirement[]) => boolean;
  hasBranchAccess: (branchId: string | number | null | undefined) => boolean;
  refetch: () => Promise<unknown>;
}

export const PermissionsContext = createContext<PermissionsContextValue | null>(null);

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading: authLoading, authReady } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, refetch: refetchBootstrap } = useBootstrapContext();
  const isSuperAdmin = isSuperAdminRole(user?.role);
  const hasBootstrapPermissions = Boolean(bootstrap?.permissions?.loaded);

  const query = useQuery({
    queryKey: permissionsKeys.me(user?.id, user?.tenantId, user?.role),
    queryFn: () => fetchMyPermissions(user),
    enabled: (
      authReady
      && isAuthenticated
      && Boolean(user)
      && !bootstrapLoading
      && !isSuperAdmin
      && !hasBootstrapPermissions
    ),
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    retry: (failureCount, error) => (
      failureCount < 2 && !(isApiError(error) && error.status >= 400 && error.status < 500)
    ),
    retryDelay: (attemptIndex) => Math.min(800 * (attemptIndex + 1), 2500),
  });

  const permissions: NormalizedPermissions = useMemo(() => {
    if (!isAuthenticated || !user) {
      return EMPTY_DENY_ALL_PERMISSIONS;
    }
    if (isSuperAdmin) {
      return createSuperAdminPermissions(user);
    }
    if (hasBootstrapPermissions && bootstrap?.permissions) {
      return bootstrap.permissions;
    }
    if (query.error) {
      if (isStandardUserRole(user.role)) {
        return createDefaultUserPermissions(user);
      }
      return createDenyAllPermissions('ERROR', user);
    }
    return query.data ?? EMPTY_DENY_ALL_PERMISSIONS;
  }, [bootstrap?.permissions, hasBootstrapPermissions, isAuthenticated, isSuperAdmin, user, query.data, query.error]);

  const isLoading = !authReady || authLoading || (
    !isSuperAdmin && (bootstrapLoading || (isAuthenticated && !hasBootstrapPermissions && query.isLoading))
  );
  const isReady = !isLoading && (!isAuthenticated || permissions.loaded || Boolean(query.error));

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

  const refetch = useCallback(
    () => (hasBootstrapPermissions ? refetchBootstrap() : query.refetch()),
    [hasBootstrapPermissions, query, refetchBootstrap],
  );
  const errorMessage = query.error instanceof Error ? query.error.message : null;

  const value = useMemo<PermissionsContextValue>(
    () => ({
      permissions,
      isLoading,
      isReady,
      error: errorMessage,
      can,
      canAny,
      canAll,
      hasBranchAccess,
      refetch,
    }),
    [permissions, isLoading, isReady, errorMessage, can, canAny, canAll, hasBranchAccess, refetch],
  );

  return (
    <PermissionsContext.Provider value={value}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissionsContext(): PermissionsContextValue {
  const context = useContext(PermissionsContext);
  if (!context) {
    throw new Error('usePermissionsContext must be used inside PermissionsProvider');
  }
  return context;
}
