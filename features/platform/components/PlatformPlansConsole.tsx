'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Layers3, RefreshCw, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useTenantContext } from '@/contexts/tenant-context';
import { usePlatformOverview } from '@/features/platform/hooks/usePlatformOverview';
import { cn } from '@/utils/cn';

export function PlatformPlansConsole() {
  const { sanghBranch, availableTenants } = useTenantContext();
  const {
    organizations,
    features,
    kpis,
    isRefreshing,
    reloadAll,
  } = usePlatformOverview();

  const activeLabel = sanghBranch || organizations[0]?.name || 'Default Sangh';
  const enabledCount = features.filter((feature) => feature.enabled).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            Tenant entitlements
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Plans & Module Matrix</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect enabled billing, compliance, SMS, and TQMS capabilities for each Sangh tenant backed by <code className="font-mono text-xs">SettingResource</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" size="sm" className="border-[#EA5A29]/30 bg-[#FFF6F0] text-[#EA5A29]">
            Active Sangh: {activeLabel}
          </Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void reloadAll()}
            disabled={isRefreshing}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
            Refresh
          </Button>
          <Button asChild size="sm" className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]">
            <Link href="/platform/feature-management">
              Configure Toggles
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Managed Sanghs</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{Math.max(availableTenants.length, organizations.length)}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
              <Layers3 className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Active Entitlements</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {enabledCount} / {features.length}
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">RBAC Policies</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{kpis.activePolicies}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
      </section>

      <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div>
            <h2 className="text-sm font-semibold">Live Module Capability Matrix — {activeLabel}</h2>
            <p className="text-xs text-muted-foreground">
              Real feature states resolved from <code className="font-mono">SettingResource</code> for the active <code className="font-mono">X-Tenant-Id</code>
            </p>
          </div>
          <Link href="/platform/integrations" className="text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]">
            Integrations →
          </Link>
        </div>

        <div className="divide-y divide-border">
          {features.map((feature) => (
            <div
              key={feature.id}
              className="flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#111215]">{feature.label}</span>
                  <Badge variant="outline" size="sm" className="text-[10px]">
                    {feature.category}
                  </Badge>
                  {feature.detail ? (
                    <span className="font-mono text-[10px] text-muted-foreground">{feature.detail}</span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{feature.description}</p>
              </div>
              <Badge
                variant="outline"
                size="sm"
                className={cn(
                  'shrink-0',
                  feature.enabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-100 text-slate-600',
                )}
              >
                {feature.enabled ? 'Enabled' : 'Disabled'}
              </Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
