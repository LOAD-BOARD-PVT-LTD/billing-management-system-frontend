'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { Provider as JotaiProvider } from 'jotai';
import { useEffect, useState, type ReactNode } from 'react';

import { Toaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/contexts/auth-context';
import { BootstrapProvider } from '@/contexts/bootstrap-context';
import { OrganizationProvider } from '@/contexts/organization-context';
import { FontasyHimaliProvider } from '@/contexts/fontasy-himali-context';
import { PermissionsProvider } from '@/contexts/permissions-context';
import { TenantProvider } from '@/contexts/tenant-context';
import type { OrganizationConfig } from '@/constants/organization';
import { createQueryClient } from '@/lib/query/query-client';
import { registerCreateCacheInvalidation } from '@/lib/query/create-cache-invalidation';
import { ThemeProvider } from '@/components/ui/theme-provider';
import { TenantOrganizationSync } from '@/provider/tenant-organization-sync';

export function Providers({
  children,
  organization,
  organizationId,
}: {
  children: ReactNode;
  organization?: OrganizationConfig;
  organizationId?: string | null;
}) {
  const [queryClient] = useState(() => createQueryClient());

  useEffect(() => registerCreateCacheInvalidation(queryClient), [queryClient]);

  return (
    <OrganizationProvider organization={organization} organizationId={organizationId}>
      <JotaiProvider>
        <ThemeProvider>
          <FontasyHimaliProvider>
            <QueryClientProvider client={queryClient}>
              <AuthProvider>
                <BootstrapProvider>
                  <PermissionsProvider>
                    <TenantProvider>
                      <TenantOrganizationSync />
                      {children}
                      <Toaster />
                    </TenantProvider>
                  </PermissionsProvider>
                </BootstrapProvider>
              </AuthProvider>
            </QueryClientProvider>
          </FontasyHimaliProvider>
        </ThemeProvider>
      </JotaiProvider>
    </OrganizationProvider>
  );
}
