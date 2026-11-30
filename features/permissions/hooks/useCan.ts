'use client';

import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import type {
  PermissionAction,
  PermissionRequirement,
  PermissionResourceName,
} from '@/features/permissions/types/permission.types';

export function useCan(
  resource: PermissionResourceName,
  action: PermissionAction,
  branchId?: string | number | null,
): boolean {
  const { can } = usePermissions();
  return can(resource, action, branchId);
}

export function useCanAny(requirements: readonly PermissionRequirement[]): boolean {
  const { canAny } = usePermissions();
  return canAny(requirements);
}

export function useCanAll(requirements: readonly PermissionRequirement[]): boolean {
  const { canAll } = usePermissions();
  return canAll(requirements);
}
