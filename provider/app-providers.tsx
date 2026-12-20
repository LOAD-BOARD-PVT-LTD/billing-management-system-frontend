'use client';

import {
  HydrationBoundary,
  QueryClientProvider,
  type DehydratedState,
} from '@tanstack/react-query';
import { Provider as JotaiProvider } from 'jotai';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Toaster } from '@/components/ui/toaster';
import { AuthProvider, useAuth } from '@/contexts/auth-context';
import { BootstrapProvider } from '@/contexts/bootstrap-context';
import { OrganizationProvider } from '@/contexts/organization-context';
import { FontasyHimaliProvider } from '@/contexts/fontasy-himali-context';
import { PermissionsProvider } from '@/contexts/permissions-context';
import { TenantProvider, useTenantContext } from '@/contexts/tenant-context';
import type { OrganizationConfig } from '@/constants/organization';
import { syncSessionCookie } from '@/features/auth/api/token-storage';
import type { BootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { createQueryClient } from '@/lib/query/query-client';
import { registerCreateCacheInvalidation } from '@/lib/query/create-cache-invalidation';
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
  const [queryClient] = useState(() => createQueryClient());

  useEffect(() => registerCreateCacheInvalidation(queryClient), [queryClient]);

  return (
    <OrganizationProvider organization={organization} organizationId={organizationId}>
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
  initialUser,
  initialBootstrap,
  dehydratedState,
}: {
  children: ReactNode;
  initialUser?: User | null;
  initialBootstrap?: BootstrapPayload | null;
  dehydratedState?: DehydratedState;
}) {
  if (!initialUser) {
    return (
      <HydrationBoundary state={dehydratedState}>
        {children}
      </HydrationBoundary>
    );
  }

  return (
    <HydrationBoundary state={dehydratedState}>
      <AuthProvider initialUser={initialUser}>
        <BootstrapProvider initialBootstrap={initialBootstrap}>
          <PermissionsProvider>
            <TenantProvider>
              {children}
            </TenantProvider>
          </PermissionsProvider>
        </BootstrapProvider>
      </AuthProvider>
    </HydrationBoundary>
  );
}
