'use client';

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import type { BillingEntityFields } from '@/features/administration/billing-entities/types/billing-entity.types';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useAuditSummary, useAuditTrail } from '@/features/audit/hooks/useAuditLogs';
import { useDashboardStatistics } from '@/features/dashboard/hooks/useDashboardStatistics';
import { usePermissions } from '@/features/permissions';
import { usePermissionResources } from '@/features/permissions/hooks/usePermissionResources';
import { fetchPlatformOverview } from '@/features/platform/api/platform-overview.api';
import type { PlatformOrganizationSummary } from '@/features/platform/types/platform.types';
import {
  deriveActivityTimeline,
  derivePlatformFeatures,
  derivePlatformKpis,
  derivePlatformOrganizations,
} from '@/features/platform/utils/derive-platform-tenants';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { isApiError } from '@/lib/api/errors';
import { platformKeys } from '@/lib/query/query-keys';
import { Role } from '@/types/auth';

export function usePlatformOverview(auditLimit = 12) {
  const { user, hasRole } = useAuth();
  const { isProjectedApiEnabled } = useBootstrapContext();
  const { can } = usePermissions();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const canReadAudit = isSuperAdmin && can('AuditTrailResource', 'READ');

  const overviewQuery = useQuery({
    queryKey: platformKeys.overview(),
    queryFn: ({ signal }) => fetchPlatformOverview(signal),
    enabled: isProjectedApiEnabled && isSuperAdmin,
    retry: false,
  });

  const entitiesQuery = useBillingEntities();
  const branchesQuery = useBranches();
  const usersQuery = useUsers();
  const permissionsQuery = usePermissionResources();
  const settingsQuery = useGroupedSettingsQuery(undefined, {
    requireGeneralBilling: true,
    requireLodbodIntegration: true,
    requireReceiptTemplate: true,
  });
  const auditTrailQuery = useAuditTrail(auditLimit, 0, canReadAudit);
  const auditSummaryQuery = useAuditSummary(canReadAudit);
  const statsQuery = useDashboardStatistics(undefined, !overviewQuery.data);

  const groupedSettings = settingsQuery.data?.settings;

  const features = useMemo(
    () => derivePlatformFeatures(groupedSettings),
    [groupedSettings],
  );

  const organizations = useMemo(
    () => derivePlatformOrganizations({
      entities: entitiesQuery.records,
      branches: branchesQuery.records,
      users: usersQuery.records,
      policies: permissionsQuery.policies,
      settings: groupedSettings,
    }),
    [
      branchesQuery.records,
      entitiesQuery.records,
      groupedSettings,
      permissionsQuery.policies,
      usersQuery.records,
    ],
  );

  const kpis = useMemo(() => {
    const derived = derivePlatformKpis({
      organizations,
      branches: branchesQuery.records,
      users: usersQuery.records,
      policies: permissionsQuery.policies,
      features,
      auditSummary: auditSummaryQuery.data,
      dashboardStats: statsQuery.statistics,
    });
    if (!overviewQuery.data) return derived;
    return {
      ...derived,
      totalOrganizations: overviewQuery.data.tenantCount || derived.totalOrganizations,
      totalBranches: overviewQuery.data.branchCount || derived.totalBranches,
      totalUsers: overviewQuery.data.userCount || derived.totalUsers,
      totalAuditEvents: derived.totalAuditEvents || overviewQuery.data.activity.totalAuditEntries,
    };
  }, [
    auditSummaryQuery.data,
    branchesQuery.records,
    features,
    organizations,
    overviewQuery.data,
    permissionsQuery.policies,
    statsQuery.statistics,
    usersQuery.records,
  ]);

  const recentActivity = useMemo(
    () => deriveActivityTimeline(auditTrailQuery.data?.items ?? []),
    [auditTrailQuery.data?.items],
  );

  const auditTrailError = (
    auditTrailQuery.error instanceof Error
    && !(isApiError(auditTrailQuery.error) && (auditTrailQuery.error.status === 403 || auditTrailQuery.error.status === 404))
  )
    ? auditTrailQuery.error.message
    : null;

  const errors = useMemo(
    () => [
      entitiesQuery.error,
      branchesQuery.loadError,
      usersQuery.error,
      permissionsQuery.error,
      settingsQuery.error instanceof Error ? settingsQuery.error.message : null,
      auditTrailError,
    ].filter((msg): msg is string => Boolean(msg)),
    [
      auditTrailError,
      branchesQuery.loadError,
      entitiesQuery.error,
      permissionsQuery.error,
      settingsQuery.error,
      usersQuery.error,
    ],
  );

  const isLoading = (
    entitiesQuery.isLoading
    || branchesQuery.isLoading
    || usersQuery.isLoading
  );

  const isRefreshing = (
    overviewQuery.isFetching
    || branchesQuery.isFetching
    || usersQuery.isFetching
    || settingsQuery.isFetching
    || auditTrailQuery.isFetching
  );

  const reloadAll = useCallback(async () => {
    await Promise.allSettled([
      ...(isProjectedApiEnabled && isSuperAdmin ? [overviewQuery.refetch()] : []),
      entitiesQuery.reload(),
      branchesQuery.reload(),
      usersQuery.reload(),
      permissionsQuery.reload(),
      settingsQuery.refetch(),
      ...(canReadAudit ? [auditTrailQuery.refetch(), auditSummaryQuery.refetch()] : []),
      ...(!overviewQuery.data ? [statsQuery.reload()] : []),
    ]);
  }, [
    auditSummaryQuery,
    auditTrailQuery,
    branchesQuery,
    canReadAudit,
    entitiesQuery,
    isProjectedApiEnabled,
    isSuperAdmin,
    overviewQuery,
    permissionsQuery,
    settingsQuery,
    statsQuery,
    usersQuery,
  ]);

  const toggleOrganizationStatus = useCallback(
    async (organization: PlatformOrganizationSummary) => {
      const nextStatus = organization.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await entitiesQuery.update(organization.id, {
        ...organization.rawEntity,
        status: nextStatus,
      });
      return nextStatus;
    },
    [entitiesQuery],
  );

  const createOrganization = useCallback(
    (fields: BillingEntityFields) => entitiesQuery.create(fields),
    [entitiesQuery],
  );

  const updateOrganization = useCallback(
    (id: string, fields: BillingEntityFields) => entitiesQuery.update(id, fields),
    [entitiesQuery],
  );

  return {
    organizations,
    branches: branchesQuery.records,
    users: usersQuery.records,
    policies: permissionsQuery.policies,
    catalog: permissionsQuery.catalog,
    features,
    kpis,
    recentActivity,
    groupedSettings: settingsQuery.data ?? null,
    platformOverview: overviewQuery.data ?? null,
    auditSummary: auditSummaryQuery.data ?? null,
    dashboardStats: statsQuery.statistics,
    isSuperAdmin,
    isLoading,
    isLoadingActivity: auditTrailQuery.isLoading,
    isRefreshing,
    isSavingOrganization: entitiesQuery.isSaving,
    errors,
    reloadAll,
    createOrganization,
    updateOrganization,
    toggleOrganizationStatus,
  };
}
