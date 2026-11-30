'use client';

import type { ReactNode } from 'react';

import { useCan } from '@/features/permissions/hooks/useCan';
import type {
  PermissionAction,
  PermissionResourceName,
} from '@/features/permissions/types/permission.types';

export interface CanProps {
  resource: PermissionResourceName;
  action: PermissionAction;
  branchId?: string | number | null;
  fallback?: ReactNode;
  children: ReactNode;
}

export function Can({
  resource,
  action,
  branchId,
  fallback = null,
  children,
}: CanProps) {
  const allowed = useCan(resource, action, branchId);
  return allowed ? <>{children}</> : <>{fallback}</>;
}
