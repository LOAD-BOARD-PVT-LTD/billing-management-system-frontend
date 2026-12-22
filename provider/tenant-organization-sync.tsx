'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { deriveOrganizationConfigFromTenantData, useOrganization } from '@/contexts/organization-context';
import { fetchBillingEntities } from '@/features/administration/billing-entities/api/billing-entities.api';
import { fetchBranches } from '@/features/administration/branches/api/branches.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { administrationKeys } from '@/lib/query/query-keys';

export function TenantOrganizationSync() {
  const { isAuthenticated, user } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { setActiveOrganization } = useOrganization();
  const lastSignatureRef = useRef<string>('');
  const wasAuthenticatedRef = useRef(false);
  const hasBootstrapBillingEntities = Boolean(bootstrap?.hasBillingEntities);
  const hasBootstrapBranches = Boolean(bootstrap?.hasCompleteBranchDetails && bootstrap.branches.length > 0);

  const entitiesQuery = useQuery({
    queryKey: administrationKeys.billingEntities(),
    queryFn: fetchBillingEntities,
    enabled: isAuthenticated && !bootstrapLoading && !hasBootstrapBillingEntities,
  });

  const branchesQuery = useQuery({
    queryKey: administrationKeys.branches(),
    queryFn: fetchBranches,
    enabled: isAuthenticated && !bootstrapLoading && !hasBootstrapBranches,
  });

  const tenantId = user?.tenantId?.trim() || null;
  const generalBillingEnabled = useMemo(
    () => buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved)?.settings.generalBilling.enabled === true,
    [bootstrap?.settingsResolved],
  );

  const derivedConfig = useMemo(() => {
    const billingEntities = hasBootstrapBillingEntities
      ? (bootstrap?.billingEntities ?? [])
      : (entitiesQuery.data ?? []);
    const branches = hasBootstrapBranches
      ? (bootstrap?.branches ?? [])
      : (branchesQuery.data ?? []);

    return {
      ...deriveOrganizationConfigFromTenantData(
        tenantId,
        billingEntities,
        branches,
      ),
      featureFlags: {
        generalBilling: generalBillingEnabled,
      },
    };
  }, [
    bootstrap?.billingEntities,
    bootstrap?.branches,
    branchesQuery.data,
    entitiesQuery.data,
    generalBillingEnabled,
    hasBootstrapBillingEntities,
    hasBootstrapBranches,
    tenantId,
  ]);

  useEffect(() => {
    if (!isAuthenticated) {
      if (wasAuthenticatedRef.current) {
        wasAuthenticatedRef.current = false;
        lastSignatureRef.current = '';
        setActiveOrganization(null);
      }
      return;
    }

    wasAuthenticatedRef.current = true;
    const signature = JSON.stringify({
      userKey: user?.id ?? null,
      tenantId,
      derivedConfig,
    });
    if (lastSignatureRef.current === signature) {
      return;
    }

    lastSignatureRef.current = signature;
    setActiveOrganization(tenantId, derivedConfig);
  }, [derivedConfig, isAuthenticated, setActiveOrganization, tenantId, user?.id]);

  return null;
}
