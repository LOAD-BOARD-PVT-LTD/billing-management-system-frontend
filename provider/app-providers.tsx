'use client';

import {
  HydrationBoundary,
  QueryClientProvider,
  type DehydratedState,
} from '@tanstack/react-query';
import { Provider as JotaiProvider } from 'jotai';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { Toaster } from '@/components/ui/toaster';
import { AuthProvider, useAuth } from '@/contexts/auth-context';
import { BootstrapProvider } from '@/contexts/bootstrap-context';
import {
  deriveOrganizationConfigFromTenantData,
  OrganizationProvider,
} from '@/contexts/organization-context';
import { FontasyHimaliProvider } from '@/contexts/fontasy-himali-context';
import { PermissionsProvider } from '@/contexts/permissions-context';
import { TenantProvider, useTenantContext } from '@/contexts/tenant-context';
import type { OrganizationConfig } from '@/constants/organization';
import { syncSessionCookie } from '@/features/auth/api/token-storage';
import {
  extractResolvedLogoUrl,
  type BootstrapPayload,
} from '@/features/bootstrap/api/bootstrap.api';
import { seedBootstrapCaches } from '@/features/bootstrap/utils/seed-bootstrap-caches';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { asRecord } from '@/lib/api/resource-utils';
import { createQueryClient } from '@/lib/query/query-client';
import { registerCreateCacheInvalidation } from '@/lib/query/create-cache-invalidation';
import { bootstrapKeys } from '@/lib/query/query-keys';
import { ThemeProvider } from '@/components/ui/theme-provider';
import { TenantOrganizationSync } from '@/provider/tenant-organization-sync';
import type { User } from '@/types/auth';

function TenantSessionCookieSync() {
  const { user, isAuthenticated, authReady } = useAuth();
  const { sanghBranch, tenantId, activeBranchId } = useTenantContext();
  const lastSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady || !isAuthenticated || !user) {
      lastSignatureRef.current = null;
      return;
    }

    const nextSanghBranch = sanghBranch ?? null;
    const nextTenantId = tenantId ?? null;
    const nextBranchId = activeBranchId ?? null;
    const signature = JSON.stringify([nextSanghBranch, nextTenantId, nextBranchId]);

    if (lastSignatureRef.current === null) {
      lastSignatureRef.current = signature;
      const matchesUserDefaults = (
        nextSanghBranch === (user.sanghBranch ?? null)
        && nextTenantId === (user.tenantId ?? null)
        && nextBranchId === (user.branchId ?? null)
      );
      if (matchesUserDefaults) {
        return;
      }
    } else if (lastSignatureRef.current === signature) {
      return;
    }

    lastSignatureRef.current = signature;
    void syncSessionCookie({
      sanghBranch: nextSanghBranch,
      tenantId: nextTenantId,
      branchId: nextBranchId,
    });
  }, [activeBranchId, authReady, isAuthenticated, sanghBranch, tenantId, user]);

  return null;
}

function readInitialSanghString(
  record: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): string | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

function extractInitialSanghName(
  initialUser?: User | null,
  initialBootstrap?: BootstrapPayload | null,
): string | null {
  const fromUser = initialUser?.sanghBranch?.trim();
  if (fromUser) return fromUser;

  const fromBootstrapUser = readInitialSanghString(
    initialBootstrap?.user,
    ['sanghBranch', 'SanghBranch', 'sangh_branch'],
  );
  if (fromBootstrapUser) return fromBootstrapUser;

  const settingsResolved = asRecord(initialBootstrap?.settingsResolved);
  const integrations = asRecord(settingsResolved?.integrations);
  const tqms = asRecord(integrations?.tqms);
  const fromTqms = readInitialSanghString(
    tqms,
    ['SanghBranch', 'sanghBranch', 'sangh_branch'],
  );
  if (fromTqms) return fromTqms;

  const fromAccess = initialBootstrap?.access?.sthaniyaBranches?.[0]?.trim();
  return fromAccess || null;
}

export function Providers({
  children,
  organization,
  organizationId,
  initialUser,
  initialBootstrap,
  dehydratedState,
}: {
  children: ReactNode;
  organization?: OrganizationConfig;
  organizationId?: string | null;
  initialUser?: User | null;
  initialBootstrap?: BootstrapPayload | null;
  dehydratedState?: DehydratedState;
}) {
  const [queryClient] = useState(() => {
    const client = createQueryClient();
    if (initialUser && initialBootstrap) {
      client.setQueryData(
        bootstrapKeys.session(initialUser.id, initialUser.tenantId),
        initialBootstrap,
      );
      seedBootstrapCaches(client, initialBootstrap, initialUser);
    }
    return client;
  });

  const resolvedOrganizationState = useMemo<{
    organizationId: string | null | undefined;
    organization: Partial<OrganizationConfig> | undefined;
  }>(() => {
    if (!initialUser || organization) {
      return { organizationId, organization };
    }
    const initialSanghName = extractInitialSanghName(initialUser, initialBootstrap);
    const nextOrganizationId = (
      organizationId
      ?? initialUser.tenantId?.trim()
      ?? initialSanghName
      ?? null
    );
    const resolvedSettingsDoc = buildGroupedSettingsDocumentFromResolved(initialBootstrap?.settingsResolved);
    const settingsLogoUrl = extractResolvedLogoUrl(initialBootstrap?.settingsResolved);
    const generalBillingEnabled = resolvedSettingsDoc?.settings.generalBilling.enabled === true;
    const receiptTemplate = resolvedSettingsDoc?.settings.receiptTemplate;
    return {
      organizationId: nextOrganizationId,
      organization: {
        ...deriveOrganizationConfigFromTenantData(
          nextOrganizationId,
          initialBootstrap?.billingEntities ?? [],
          initialBootstrap?.branches ?? [],
          undefined,
          settingsLogoUrl,
        ),
        featureFlags: {
          generalBilling: generalBillingEnabled,
        },
        ...(receiptTemplate ? { receiptTemplate } : {}),
      },
    };
  }, [initialBootstrap, initialUser, organization, organizationId]);

  useEffect(() => registerCreateCacheInvalidation(queryClient), [queryClient]);

  return (
    <OrganizationProvider
      organization={resolvedOrganizationState.organization}
      organizationId={resolvedOrganizationState.organizationId}
    >
      <JotaiProvider>
        <ThemeProvider>
          <FontasyHimaliProvider>
            <QueryClientProvider client={queryClient}>
              <HydrationBoundary state={dehydratedState}>
                <AuthProvider initialUser={initialUser}>
                  <BootstrapProvider initialBootstrap={initialBootstrap}>
                    <PermissionsProvider>
                      <TenantProvider>
                        <TenantOrganizationSync />
                        <TenantSessionCookieSync />
                        {children}
                        <Toaster />
                      </TenantProvider>
                    </PermissionsProvider>
                  </BootstrapProvider>
                </AuthProvider>
              </HydrationBoundary>
            </QueryClientProvider>
          </FontasyHimaliProvider>
        </ThemeProvider>
      </JotaiProvider>
    </OrganizationProvider>
  );
}

export function DashboardProviders({
  children,
  dehydratedState,
}: {
  children: ReactNode;
  initialUser?: User | null;
  initialBootstrap?: BootstrapPayload | null;
  dehydratedState?: DehydratedState;
}) {
  return (
    <HydrationBoundary state={dehydratedState}>
      {children}
    </HydrationBoundary>
  );
}
