'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import {
  deriveOrganizationConfigFromTenantData,
  extractResolvedLogoUrl,
  useOrganization,
} from '@/contexts/organization-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { fetchBillingEntities } from '@/features/administration/billing-entities/api/billing-entities.api';
import { fetchBranches } from '@/features/administration/branches/api/branches.api';
import { writeCachedLoginTenantBranding } from '@/features/auth/api/login-tenant-branding';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { selectReceiptTemplateSettings } from '@/features/settings/api/receipt-template.api';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { administrationKeys } from '@/lib/query/query-keys';
import { Role } from '@/types/auth';

export function TenantOrganizationSync() {
  const { isAuthenticated, user } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { setActiveOrganization } = useOrganization();
  const tenant = useOptionalTenantContext();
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

  const receiptTemplateQuery = useGroupedSettingsQuery(selectReceiptTemplateSettings, {
    enabled: isAuthenticated && !bootstrapLoading,
    requireReceiptTemplate: true,
  });

  const activeSanghBranch = tenant?.sanghBranch?.trim() || user?.sanghBranch?.trim() || null;
  const tenantId = tenant?.tenantId?.trim() || user?.tenantId?.trim() || activeSanghBranch || null;
  const resolvedSettingsDoc = useMemo(
    () => buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved),
    [bootstrap?.settingsResolved],
  );
  const settingsLogoUrl = useMemo(
    () => extractResolvedLogoUrl(bootstrap?.settingsResolved),
    [bootstrap?.settingsResolved],
  );
  const generalBillingEnabled = resolvedSettingsDoc?.settings.generalBilling.enabled === true;
  const receiptTemplate = receiptTemplateQuery.data ?? resolvedSettingsDoc?.settings.receiptTemplate;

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
        undefined,
        settingsLogoUrl,
      ),
      featureFlags: {
        generalBilling: generalBillingEnabled,
      },
      ...(receiptTemplate ? { receiptTemplate } : {}),
    };
  }, [
    bootstrap?.billingEntities,
    bootstrap?.branches,
    branchesQuery.data,
    entitiesQuery.data,
    generalBillingEnabled,
    hasBootstrapBillingEntities,
    hasBootstrapBranches,
    receiptTemplate,
    settingsLogoUrl,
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
      activeSanghBranch,
      derivedConfig,
    });
    if (lastSignatureRef.current === signature) {
      return;
    }

    lastSignatureRef.current = signature;
    setActiveOrganization(tenantId, derivedConfig);

    const isSuperAdmin = user?.role === Role.SuperAdmin || user?.role?.trim().toLowerCase() === 'superadmin';
    const isUnscopedSuperAdmin = (
      isSuperAdmin
      && (!activeSanghBranch || activeSanghBranch.toLowerCase() === 'all')
    );
    if (user?.email && !isUnscopedSuperAdmin && derivedConfig.nameNepali) {
      writeCachedLoginTenantBranding(user.email, {
        name: derivedConfig.nameNepali,
        nameEnglish: derivedConfig.nameEnglish,
        sanghBranch: activeSanghBranch,
        logoUrl: derivedConfig.logoUrl,
      });
    }
  }, [activeSanghBranch, derivedConfig, isAuthenticated, setActiveOrganization, tenantId, user?.email, user?.id, user?.role]);

  return null;
}
