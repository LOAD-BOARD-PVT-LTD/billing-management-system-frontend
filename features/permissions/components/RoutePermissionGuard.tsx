'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { ForbiddenState } from '@/features/permissions/components/ForbiddenState';
import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import { canAccessRoute } from '@/features/permissions/utils/route-permissions';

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
  const { permissions, isLoading, error } = usePermissions();

  if (isLoading) {
    return (
      <LoadingSpinner
        size="md"
        label="अनुमति जाँच हुँदैछ..."
        className="min-h-[45vh]"
      />
    );
  }

  if (!canAccessRoute(targetPathname, permissions)) {
    if (fallback) {
      return <>{fallback}</>;
    }
    const reason = error
      ? `अनुमति लोड गर्न सकिएन: ${error}`
      : permissions.status === 'INACTIVE'
        ? 'तपाईंको भूमिकाको अनुमति नीति निष्क्रिय अवस्थामा छ।'
        : permissions.status === 'MISSING'
          ? 'तपाईंको भूमिकाको लागि अनुमति नीति सेट गरिएको छैन।'
          : null;
    return <ForbiddenState backHref={backHref} reason={reason} />;
  }

  return <>{children}</>;
}
