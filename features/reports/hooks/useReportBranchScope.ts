'use client';

import { useMemo } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import { resolveReportBranchScope } from '@/features/reports/utils/report-branch-scope';

export function useReportBranchScope() {
  const { user } = useAuth();
  const { permissions, isLoading: permissionsLoading } = usePermissions();
  const branchesQuery = useBranches({ requireCompleteDetails: false });
  const scope = useMemo(
    () => resolveReportBranchScope({
      user,
      permissions,
      branches: branchesQuery.records,
      isReady: !permissionsLoading && !branchesQuery.isLoading,
    }),
    [branchesQuery.isLoading, branchesQuery.records, permissions, permissionsLoading, user],
  );

  return { ...scope, isLoading: scope.status === 'loading', branchError: branchesQuery.loadError };
}
