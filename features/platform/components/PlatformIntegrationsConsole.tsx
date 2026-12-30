'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Building2, CheckCircle2, MessageSquare, RefreshCw, Truck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { fetchSmsTemplatesV1 } from '@/features/notifications/api/sms-v1.api';
import { fetchLodbodSanghBranches } from '@/features/platform/api/lodbod-branches.api';
import { LodbodFeeHeadsControl } from '@/features/platform/components/LodbodFeeHeadsControl';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { platformKeys, smsKeys } from '@/lib/query/query-keys';
import { cn } from '@/utils/cn';

export function PlatformIntegrationsConsole() {
  const settingsQuery = useGroupedSettingsQuery(undefined, { requireLodbodIntegration: true });
  const smsTemplatesQuery = useQuery({
    queryKey: smsKeys.templates(),
    queryFn: ({ signal }) => fetchSmsTemplatesV1(signal),
  });
  const sanghBranchesQuery = useQuery({
    queryKey: [...platformKeys.all, 'lodbod-sangh-branches'] as const,
    queryFn: ({ signal }) => fetchLodbodSanghBranches(signal),
  });

  const settings = settingsQuery.data?.settings;
  const templates = smsTemplatesQuery.data ?? [];
  const sanghBranches = sanghBranchesQuery.data ?? [];
  const tqmsBranch = settings?.SanghBranch?.trim() ?? '';
  const smsEnabled = settings?.smsSettings.enabled === true;

  const isRefreshing = settingsQuery.isFetching || smsTemplatesQuery.isFetching || sanghBranchesQuery.isFetching;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            Connected services
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Integrations</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor live TQMS vehicle sync, v1 SMS gateway connections, and Lodbod API fee-head access control.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={isRefreshing}
          onClick={() => {
            void settingsQuery.refetch();
            void smsTemplatesQuery.refetch();
            void sanghBranchesQuery.refetch();
          }}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
          Refresh Status
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
                  <Truck className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold">TQMS Vehicle Registry</h2>
                  <p className="text-xs text-muted-foreground">Streaming sync & compliance lookup</p>
                </div>
              </div>
              <Badge variant={tqmsBranch ? 'default' : 'outline'} size="sm">
                {tqmsBranch ? 'Scoped' : 'Unscoped'}
              </Badge>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Sangh Branch Filter</dt>
                <dd className="mt-1 font-medium text-foreground">{tqmsBranch || 'All branches'}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Sync Transport</dt>
                <dd className="mt-1 font-medium text-foreground">/api/v1/tqms/stream_sync</dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <Link href="/dashboard/tqms-member-registry" className="inline-flex items-center gap-1 font-medium text-[#EA5A29] hover:text-[#CE4522]">
                Open TQMS Registry <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link href="/dashboard/settings" className="text-muted-foreground hover:text-foreground">
                Branch Filter Settings
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold">SMS Notification Gateway</h2>
                  <p className="text-xs text-muted-foreground">/api/v1/sms templates & dispatch</p>
                </div>
              </div>
              <Badge variant={smsEnabled ? 'default' : 'outline'} size="sm">
                {smsEnabled ? 'Active' : 'Disabled'}
              </Badge>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Provider / Sender</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {settings?.smsSettings.provider.toUpperCase() ?? 'HTTP'}
                  {settings?.smsSettings.senderId ? ` (${settings.smsSettings.senderId})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Backend Templates</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {smsTemplatesQuery.isLoading ? 'Loading...' : `${templates.length} available`}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {smsTemplatesQuery.error instanceof Error ? 'Template endpoint check needed' : 'Templates endpoint connected'}
              </span>
              <Link href="/dashboard/notifications" className="inline-flex items-center gap-1 font-medium text-[#EA5A29] hover:text-[#CE4522]">
                Configure SMS <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-xl border-border/80 bg-white shadow-none">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#111215]">
                    Lodbod Billing Sangh Branches &amp; Logos
                  </h2>
                  <Badge variant="outline" size="sm" className="bg-slate-50 font-mono text-[10px]">
                    {sanghBranchesQuery.isLoading ? 'Checking...' : `${sanghBranches.length} active`}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Live verification from <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">GET /api/integrations/lodbod/v1/sangh-branches</code> with resolved SettingResource / BillingEntity logos.
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start sm:self-auto"
              disabled={sanghBranchesQuery.isFetching}
              onClick={() => void sanghBranchesQuery.refetch()}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', sanghBranchesQuery.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh Branches
            </Button>
          </div>

          {sanghBranchesQuery.error instanceof Error ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{sanghBranchesQuery.error.message}</span>
            </div>
          ) : sanghBranchesQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="h-20 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : sanghBranches.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              No active billing Sangh branches returned by Lodbod integrations API.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sanghBranches.map((branch) => (
                <div
                  key={branch.sanghBranch}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-slate-50/50 p-3.5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <TenantLogoAvatar
                      logoUrl={branch.logoUrl || undefined}
                      name={branch.organizationName || branch.sanghBranch}
                      size="sm"
                      tone="light"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-xs font-semibold text-[#111215]">
                        {branch.organizationName || branch.sanghBranch}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {branch.sanghBranch}
                        {branch.sanghCode ? ` · ${branch.sanghCode}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Badge
                          variant="outline"
                          size="sm"
                          className={cn(
                            'text-[10px]',
                            branch.hasLogo
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-amber-200 bg-amber-50 text-amber-800',
                          )}
                        >
                          {branch.hasLogo ? 'Logo Ready' : 'No Logo'}
                        </Badge>
                        {branch.activeRuleCount !== null ? (
                          <Badge variant="outline" size="sm" className="bg-white text-[10px]">
                            {branch.activeRuleCount} active rules
                          </Badge>
                        ) : (
                          <Badge variant="outline" size="sm" className="bg-white text-[10px]">
                            {branch.status}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <LodbodFeeHeadsControl allowTenantSwitch />
    </div>
  );
}
