'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { deriveOrganizationConfigFromTenantData, useOrganization } from '@/contexts/organization-context';
import { fetchBillingEntities } from '@/features/administration/billing-entities/api/billing-entities.api';
import { fetchBranches } from '@/features/administration/branches/api/branches.api';
import { administrationKeys } from '@/lib/query/query-keys';

export function TenantOrganizationSync() {
  const { isAuthenticated, user } = useAuth();
  const { isLoading: bootstrapLoading } = useBootstrapContext();
  const { setActiveOrganization } = useOrganization();
  const lastSignatureRef = useRef<string>('');
  const wasAuthenticatedRef = useRef(false);

  const entitiesQuery = useQuery({
    queryKey: administrationKeys.billingEntities(),
    queryFn: fetchBillingEntities,
    enabled: isAuthenticated && !bootstrapLoading,
    staleTime: 30 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });

  const branchesQuery = useQuery({
    queryKey: administrationKeys.branches(),
    queryFn: fetchBranches,
    enabled: isAuthenticated && !bootstrapLoading,
    staleTime: 30 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });

  const tenantId = user?.tenantId?.trim() || null;

  const derivedConfig = useMemo(
    () => deriveOrganizationConfigFromTenantData(
      tenantId,
      entitiesQuery.data ?? [],
      branchesQuery.data ?? [],
    ),
    [branchesQuery.data, entitiesQuery.data, tenantId],
  );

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
    const signature = JSON.stringify({ tenantId, derivedConfig });
    if (lastSignatureRef.current === signature) {
      return;
    }

    lastSignatureRef.current = signature;
    setActiveOrganization(tenantId, derivedConfig);
  }, [derivedConfig, isAuthenticated, setActiveOrganization, tenantId]);

  return null;
}
