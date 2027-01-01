'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { Database, RefreshCw, Settings2, ShieldCheck, Wrench } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { usePermissionResources } from '@/features/permissions/hooks/usePermissionResources';
import { runBackendMigrations } from '@/features/platform/api/platform-migrations.api';
import { ReceiptTemplateControl } from '@/features/platform/components/ReceiptTemplateControl';
import { TenantSanghCodeControl } from '@/features/platform/components/TenantSanghCodeControl';
import {
  useGroupedSettingsQuery,
  useResolvedSettingsQuery,
} from '@/features/settings/hooks/useGroupedSettings';
import { settingsKeys, vehicleResourceKeys } from '@/lib/query/query-keys';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

export function PlatformSettingsConsole() {
  const { user, hasRole } = useAuth();
  const { tenantId } = useTenantContext();
  const queryClient = useQueryClient();
  const { records: branches } = useBranches();
  const { records: billingEntities } = useBillingEntities();
  const groupedQuery = useGroupedSettingsQuery(undefined, {
    requireLodbodIntegration: true,
    requireReceiptTemplate: true,
  });
  const resolvedQuery = useResolvedSettingsQuery();
  const permissionResources = usePermissionResources(tenantId ?? undefined);
  const { toast } = useToast();
  const [isRunningMigrations, setIsRunningMigrations] = useState(false);

  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role === Role.SuperAdmin;
  const settings = groupedQuery.data?.settings;
  const primaryOrganization = (
    billingEntities.find((entity) => entity.status === 'ACTIVE' && entity.isDefault)
    ?? billingEntities.find((entity) => entity.isDefault)
    ?? billingEntities[0]
  );
  const resolvedEntries = Object.entries(resolvedQuery.data ?? {});
  const isRefreshing = groupedQuery.isFetching || resolvedQuery.isFetching;

  const handleSeedDefaults = async () => {
    const activeTenant = tenantId?.trim() || 'default';
    try {
      await permissionResources.seedDefaults({
        tenantId: activeTenant,
        cashierBranchIds: branches.filter((b) => b.status === 'ACTIVE').map((b) => b.id),
      });
      toast({
        title: 'Default RBAC policies seeded',
        description: `Default policies synchronized for tenant "${activeTenant}".`,
      });
    } catch (error) {
      toast({
        title: 'Failed to seed defaults',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  const handleRepairAccess = async () => {
    try {
      await permissionResources.repairAccess();
      toast({
        title: 'Access control repaired',
        description: 'Backend RBAC policies and permission bindings were verified.',
      });
    } catch (error) {
      toast({
        title: 'Repair failed',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  const handleRunMigrations = async () => {
    if (!isSuperAdmin || isRunningMigrations) return;
    setIsRunningMigrations(true);
    try {
      const result = await runBackendMigrations();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
      ]);
      toast({
        title: 'Database migrations completed',
        description: result.message,
      });
    } catch (error) {
      toast({
        title: 'Migrations failed',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsRunningMigrations(false);
    }
  };

  return (
    <div id="help" className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            Platform configuration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Platform Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect SettingResource / resolved configuration and run RBAC maintenance actions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={isRefreshing}
            onClick={() => {
              void groupedQuery.refetch();
              void resolvedQuery.refetch();
            }}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
            Refresh
          </Button>
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <Link href="/dashboard/settings">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Tenant Settings
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Grouped SettingResource Snapshot</h2>
              <Badge variant="outline" size="sm">
                ID: {groupedQuery.data?.resourceId ?? 'Default'}
              </Badge>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Sangh Branch</dt>
                <dd className="mt-1 font-medium">{settings?.SanghBranch || 'Not set'}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">VAT Engine</dt>
                <dd className="mt-1 font-medium">
                  {settings?.vat.enabled ? `${settings.vat.rate}% (${settings.vat.billingEntityIds.length} entities)` : 'Disabled'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Linked Fee Rules</dt>
                <dd className="mt-1 font-medium">
                  {settings?.linkedFeeRules.enabled ? `${settings.linkedFeeRules.rules.length} active` : 'Disabled'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Receipt Cancel Window</dt>
                <dd className="mt-1 font-medium">
                  {settings?.receiptCancelWindow.enabled ? `${settings.receiptCancelWindow.hours} hours` : 'Disabled'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Lodbod Online Payment Fee Heads</dt>
                <dd className="mt-1 flex flex-wrap items-center justify-between gap-2 font-medium">
                  <span>
                    {settings?.lodbodIntegration.restrictFeeHeads
                      ? `Restricted (${settings.lodbodIntegration.allowedFeeHeadIds.length} selected)`
                      : 'All active fee heads'}
                  </span>
                  <Link href="/platform/integrations" className="text-[11px] font-medium text-[#EA5A29] hover:text-[#CE4522]">
                    Configure →
                  </Link>
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Access Control Maintenance</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Execute backend RBAC provisioning actions against <code className="rounded bg-slate-100 px-1 py-0.5">/api/v1/permissions/seed-defaults</code> and <code className="rounded bg-slate-100 px-1 py-0.5">/api/v1/permissions/repair</code>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={permissionResources.isMutating}
                onClick={() => void handleSeedDefaults()}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Seed Default Role Policies
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={permissionResources.isMutating}
                onClick={() => void handleRepairAccess()}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Repair Access Control
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={!isSuperAdmin || isRunningMigrations}
                title={isSuperAdmin ? 'Run database migrations and refresh backend caches' : 'SuperAdmin role required'}
                onClick={() => void handleRunMigrations()}
              >
                <Database className={cn('h-3.5 w-3.5', isRunningMigrations && 'animate-pulse')} aria-hidden="true" />
                {isRunningMigrations ? 'Running Migrations...' : 'Run DB Migrations'}
              </Button>
            </div>
            {!isSuperAdmin ? (
              <p className="text-[11px] text-muted-foreground">
                Note: Running <code className="rounded bg-slate-100 px-1 py-0.5">/api/v1/migrations/run</code> requires the <code className="rounded bg-slate-100 px-1 py-0.5">SuperAdmin</code> role.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <TenantSanghCodeControl
        allowTenantSwitch
        organizationName={primaryOrganization?.entity}
      />

      <ReceiptTemplateControl
        allowTenantSwitch
        organizationName={primaryOrganization?.entity}
        officeAddress={primaryOrganization?.address}
        email={primaryOrganization?.email}
        logoUrl={primaryOrganization?.logoUrl}
        panNumber={primaryOrganization?.panNumber}
        registrationNumber={primaryOrganization?.registrationNumber}
      />

      <Card className="rounded-xl border-border/80 bg-white shadow-none">
        <CardContent className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Resolved Settings Payload (/api/v1/settings/resolved)</h2>
            <span className="text-xs text-muted-foreground">{resolvedEntries.length} top-level keys</span>
          </div>
          {resolvedQuery.error instanceof Error ? (
            <p className="text-xs text-destructive">{resolvedQuery.error.message}</p>
          ) : resolvedEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {resolvedQuery.isLoading ? 'Loading resolved settings...' : 'No resolved settings keys returned.'}
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {resolvedEntries.map(([key, value]) => (
                <div key={key} className="rounded-lg border border-border/70 bg-slate-50/70 p-2.5 text-xs">
                  <p className="font-mono text-[11px] font-semibold text-foreground">{key}</p>
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">
                    {typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
