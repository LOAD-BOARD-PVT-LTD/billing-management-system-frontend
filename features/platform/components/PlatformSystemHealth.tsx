'use client';

import { useState } from 'react';
import { Activity, CheckCircle2, CircleAlert, RefreshCw } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuditSummary } from '@/features/audit/hooks/useAuditLogs';
import { usePermissionResources } from '@/features/permissions/hooks/usePermissionResources';
import { useResolvedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import {
  clearApiMetrics,
  getApiMetrics,
  getApiMetricsSummary,
} from '@/lib/observability';
import { cn } from '@/utils/cn';

export function PlatformSystemHealth() {
  const auditSummary = useAuditSummary();
  const resolvedSettings = useResolvedSettingsQuery();
  const permissions = usePermissionResources();
  const [, setMetricsVersion] = useState(0);

  const summary = getApiMetricsSummary();
  const recentRequests = [...getApiMetrics()].reverse().slice(0, 15);
  const isRefreshing = auditSummary.isFetching || resolvedSettings.isFetching;

  const services = [
    {
      name: 'Audit & Telemetry API',
      endpoint: '/api/v1/audit/summary',
      ok: !auditSummary.error && !auditSummary.isLoading,
      loading: auditSummary.isLoading,
      detail: auditSummary.data ? `${auditSummary.data.totalEvents} events tracked` : (auditSummary.error instanceof Error ? auditSummary.error.message : 'Checking...'),
    },
    {
      name: 'Resolved Settings Service',
      endpoint: '/api/v1/settings/resolved',
      ok: !resolvedSettings.error && !resolvedSettings.isLoading,
      loading: resolvedSettings.isLoading,
      detail: resolvedSettings.data ? 'Resolved tenant settings ready' : (resolvedSettings.error instanceof Error ? resolvedSettings.error.message : 'Checking...'),
    },
    {
      name: 'RBAC Permission Catalog',
      endpoint: '/api/v1/permissions/catalog',
      ok: !permissions.error && !permissions.isLoading,
      loading: permissions.isLoading,
      detail: `${permissions.catalog.resources.length} resources · ${permissions.policies.length} policies`,
    },
  ];

  const handleRefresh = async () => {
    await Promise.allSettled([
      auditSummary.refetch(),
      resolvedSettings.refetch(),
      permissions.reload(),
    ]);
    setMetricsVersion((value) => value + 1);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            System observability
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">System Health & API Telemetry</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live backend probe status, client API latency metrics, and request deduplication counters.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              clearApiMetrics();
              setMetricsVersion((value) => value + 1);
            }}
          >
            Clear Buffer
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={isRefreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
            Run Probes
          </Button>
        </div>
      </div>

      <section className="grid gap-3 md:grid-cols-3">
        {services.map((service) => (
          <Card key={service.name} className="rounded-xl border-border/80 bg-white shadow-none">
            <CardContent className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{service.name}</h2>
                {service.loading ? (
                  <Badge variant="outline" size="sm">Checking</Badge>
                ) : service.ok ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Healthy
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                    <CircleAlert className="h-3 w-3" aria-hidden="true" /> Degraded
                  </span>
                )}
              </div>
              <p className="font-mono text-[10px] text-muted-foreground">{service.endpoint}</p>
              <p className="text-xs text-muted-foreground">{service.detail}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <p className="text-xs text-muted-foreground">Recorded Requests</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{summary.totalRequests}</p>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <p className="text-xs text-muted-foreground">Average Latency</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{summary.averageDurationMs} ms</p>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <p className="text-xs text-muted-foreground">GET Deduplicated</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{summary.deduplicatedCount}</p>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <p className="text-xs text-muted-foreground">Failed / Slow (&gt;1.5s)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {summary.errorCount} / {summary.slowRequestCount}
          </p>
        </Card>
      </section>

      <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Recent API Requests</h2>
          </div>
          <span className="text-xs text-muted-foreground">Latest {recentRequests.length} entries</span>
        </div>
        <div className="max-h-[55vh] overflow-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Method</th>
                <th className="px-3 py-2.5 font-medium">Endpoint</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Duration</th>
                <th className="px-3 py-2.5 font-medium">Mode</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recentRequests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    No client API requests recorded in this session yet.
                  </td>
                </tr>
              ) : (
                recentRequests.map((entry, idx) => (
                  <tr key={`${entry.timestamp}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2 font-mono font-semibold">{entry.method}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{entry.path}</td>
                    <td className="px-3 py-2">
                      <Badge variant={entry.ok ? 'outline' : 'destructive'} size="sm">
                        {entry.status || 'ERR'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{entry.durationMs} ms</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {entry.deduplicated ? 'Coalesced cache hit' : 'Network'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
