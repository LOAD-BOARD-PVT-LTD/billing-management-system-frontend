'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

import { ForbiddenState } from '@/features/permissions/components/ForbiddenState';
import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import { isSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import {
  canAccessRoute,
  isSuperAdminOnlyDashboardPath,
} from '@/features/permissions/utils/route-permissions';

export interface RoutePermissionGuardProps {
  pathname?: string;
  fallback?: ReactNode;
  backHref?: string;
  children: ReactNode;
}

export function RoutePermissionGuard({
  pathname: overridePathname,
  fallback,
  backHref = '/dashboard',
  children,
}: RoutePermissionGuardProps) {
  const currentPathname = usePathname();
  const targetPathname = overridePathname ?? currentPathname;
  const { permissions, isLoading, error, refetch } = usePermissions();

  // Keep permission hydration silent in the background without blocking spinners or toasts.
  if (isLoading) {
    return null;
  }

  if (!canAccessRoute(targetPathname, permissions)) {
    if (fallback) {
      return <>{fallback}</>;
    }
    const reason = error
      ? `अनुमति लोड गर्न सकिएन: ${error}`
      : isSuperAdminOnlyDashboardPath(targetPathname) && !isSuperAdminRole(permissions.role)
        ? 'यो पृष्ठ SuperAdmin को लागि मात्र उपलब्ध छ।'
        : permissions.status === 'INACTIVE'
          ? 'तपाईंको भूमिकाको अनुमति नीति निष्क्रिय अवस्थामा छ।'
          : permissions.status === 'MISSING'
            ? 'तपाईंको भूमिकाको लागि अनुमति नीति सेट गरिएको छैन।'
            : null;
    return (
      <ForbiddenState
        backHref={backHref}
        reason={reason}
        onRetry={error ? () => { void refetch(); } : undefined}
      />
    );
  }

  return <>{children}</>;
}
