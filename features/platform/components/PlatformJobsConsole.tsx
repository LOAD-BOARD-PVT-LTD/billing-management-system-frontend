'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CircleAlert,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useActionLogs } from '@/features/audit/hooks/useAuditLogs';
import { usePermissionResources } from '@/features/permissions/hooks/usePermissionResources';
import { runBackendMigrations } from '@/features/platform/api/platform-migrations.api';
import { triggerTqmsVehicleSync } from '@/features/platform/api/platform-tenants.api';
import { slugifyTenantId } from '@/features/platform/utils/platform-access';
import { settingsKeys, vehicleResourceKeys } from '@/lib/query/query-keys';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

type JobKey = 'migrations' | 'tqms-sync' | 'seed-rbac' | 'repair-rbac';

interface JobRunStatus {
  status: 'ok' | 'error';
  message: string;
  ranAt: string;
}

export function PlatformJobsConsole() {
  const { user, hasRole } = useAuth();
  const { tenantId, sanghBranch } = useTenantContext();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const canReadActionLogs = isSuperAdmin;
  const { records: branches } = useBranches();
  const permissionResources = usePermissionResources(tenantId ?? undefined);
  const actionLogsQuery = useActionLogs('ALL', 25, 0, canReadActionLogs);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [runningJob, setRunningJob] = useState<JobKey | null>(null);
  const [jobStatuses, setJobStatuses] = useState<Partial<Record<JobKey, JobRunStatus>>>({});

  const activeSanghLabel = sanghBranch || tenantId || 'default';
  const rbacTenantSlug = slugifyTenantId(sanghBranch || tenantId || 'default');

  const recordStatus = (key: JobKey, status: 'ok' | 'error', message: string) => {
    setJobStatuses((prev) => ({
      ...prev,
      [key]: {
        status,
        message,
        ranAt: new Date().toLocaleTimeString(),
      },
    }));
  };

  const runJob = async (
    key: JobKey,
    title: string,
    executor: () => Promise<string>,
  ) => {
    if (runningJob) return;
    setRunningJob(key);
    try {
      const detail = await executor();
      recordStatus(key, 'ok', detail);
      toast({ title, description: detail });
      if (canReadActionLogs) {
        void actionLogsQuery.refetch();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Job execution failed.';
      recordStatus(key, 'error', message);
      toast({
        title: `${title} failed`,
        description: message,
        variant: 'destructive',
      });
    } finally {
      setRunningJob(null);
    }
  };

  const jobs = [
    {
      key: 'migrations' as const,
      title: 'Database Migrations & Multi-Sangh Sync',
      endpoint: 'POST /api/v1/migrations/run',
      description: 'Executes backend migrations and splits multi-sangh VehicleResources from Owners[*].SanghBranch.',
      icon: Database,
      disabled: !isSuperAdmin,
      disabledHint: 'Requires SuperAdmin JWT role',
      actionLabel: 'Run Migrations',
      onRun: () => runJob('migrations', 'Database migrations completed', async () => {
        const res = await runBackendMigrations();
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
          queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        ]);
        return res.message;
      }),
    },
    {
      key: 'tqms-sync' as const,
      title: 'TQMS Vehicle Registry Sync',
      endpoint: 'GET /api/v1/tqms/sync',
      description: 'Synchronizes vehicles from TQMS, repairs sanghBranch tags, and creates multi-sangh copies.',
      icon: Truck,
      disabled: false,
      actionLabel: 'Sync TQMS Vehicles',
      onRun: () => runJob('tqms-sync', 'TQMS sync completed', async () => {
        const res = await triggerTqmsVehicleSync();
        await queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all });
        return res.message;
      }),
    },
    {
      key: 'seed-rbac' as const,
      title: 'Seed Tenant Default RBAC Policies',
      endpoint: 'POST /api/v1/permissions/seed-defaults',
      description: `Seeds default role policies for tenant slug "${rbacTenantSlug}" (${activeSanghLabel}).`,
      icon: ShieldCheck,
      disabled: false,
      actionLabel: 'Seed Defaults',
      onRun: () => runJob('seed-rbac', 'Default RBAC policies seeded', async () => {
        await permissionResources.seedDefaults({
          tenantId: rbacTenantSlug,
          cashierBranchIds: branches.filter((b) => b.status === 'ACTIVE').map((b) => b.id),
        });
        return `Seeded default role policies for "${rbacTenantSlug}".`;
      }),
    },
    {
      key: 'repair-rbac' as const,
      title: 'Repair Access Control Matrix',
      endpoint: 'POST /api/v1/permissions/repair',
      description: 'Verifies and repairs PermissionResource bindings and legacy role access entries.',
      icon: Wrench,
      disabled: false,
      actionLabel: 'Repair Access',
      onRun: () => runJob('repair-rbac', 'Access control repaired', async () => {
        await permissionResources.repairAccess();
        return 'Backend RBAC policies and permission bindings repaired.';
      }),
    },
  ];

  const actionLogs = actionLogsQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            SuperAdmin operations
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">System Jobs & Maintenance</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Run backend migrations, TQMS multi-Sangh vehicle sync, RBAC policy repair, and inspect action logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" size="sm" className="border-[#EA5A29]/30 bg-[#FFF6F0] text-[#EA5A29]">
            Active Sangh: {activeSanghLabel}
          </Badge>
          {canReadActionLogs ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void actionLogsQuery.refetch()}
              disabled={actionLogsQuery.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', actionLogsQuery.isFetching && 'animate-spin')} aria-hidden="true" />
              Refresh Logs
            </Button>
          ) : null}
        </div>
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        {jobs.map((job) => {
          const Icon = job.icon;
          const runStatus = jobStatuses[job.key];
          const isCurrent = runningJob === job.key;
          return (
            <Card key={job.key} className="rounded-xl border-border/80 bg-white shadow-none">
              <CardContent className="space-y-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-[#111215]">{job.title}</h2>
                      <p className="font-mono text-[10px] text-muted-foreground">{job.endpoint}</p>
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-5 text-muted-foreground">{job.description}</p>

                {runStatus ? (
                  <div
                    role="status"
                    className={cn(
                      'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs',
                      runStatus.status === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-900',
                    )}
                  >
                    {runStatus.status === 'ok' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{runStatus.message}</p>
                      <p className="text-[10px] opacity-75">Completed at {runStatus.ranAt}</p>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-1">
                  {job.disabled && job.disabledHint ? (
                    <span className="text-[11px] text-amber-700">{job.disabledHint}</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Ready to execute</span>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={job.disabled || Boolean(runningJob)}
                    onClick={() => void job.onRun()}
                    className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {isCurrent ? 'Running...' : job.actionLabel}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div>
            <h2 className="text-sm font-semibold">Recent Backend Action Logs</h2>
            <p className="text-xs text-muted-foreground">
              Streamed from <code className="font-mono">GET /api/v1/logs/actions</code>
            </p>
          </div>
          <Badge variant="outline" size="sm">{actionLogs.length} entries</Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-3 py-2.5 font-medium">Resource</th>
                <th className="px-3 py-2.5 font-medium">Actor / Role</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Latency</th>
                <th className="px-3 py-2.5 font-medium">Details</th>
                <th className="px-3 py-2.5 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!canReadActionLogs ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    SuperAdmin access is required to view backend action logs (<code className="font-mono">/api/v1/logs/actions</code>).
                  </td>
                </tr>
              ) : actionLogsQuery.isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    Loading action logs...
                  </td>
                </tr>
              ) : actionLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    No action logs recorded yet.
                  </td>
                </tr>
              ) : (
                actionLogs.map((entry, idx) => {
                  const isFailure = /FAIL|ERROR|DENI/iu.test(entry.status);
                  const isSuccess = /SUCCESS|^OK$/iu.test(entry.status);
                  const hasResourceId = Boolean(entry.resourceId && entry.resourceId !== '—');
                  const formattedTime = entry.timestamp
                    ? (() => {
                      const parsed = new Date(entry.timestamp);
                      return Number.isNaN(parsed.getTime()) ? entry.timestamp : parsed.toLocaleString('en-US', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
                    })()
                    : '—';
                  return (
                    <tr key={entry.id || idx} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-[#111215]">{entry.action}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {entry.resourceName}{hasResourceId ? ` #${entry.resourceId}` : ''}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        <div>{entry.actorName || entry.actorId || 'System'}</div>
                        {entry.role ? <div className="text-[10px] opacity-80">{entry.role}</div> : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={isFailure ? 'destructive' : isSuccess ? 'default' : 'outline'}
                          size="sm"
                        >
                          {entry.status || 'UNKNOWN'}
                        </Badge>
                        {entry.statusCode !== null && !entry.status.includes(String(entry.statusCode)) ? (
                          <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                            {entry.statusCode}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {entry.durationMs !== null ? `${entry.durationMs}ms` : '—'}
                      </td>
                      <td className="max-w-52 truncate px-3 py-2.5 text-muted-foreground" title={entry.message}>
                        {entry.message || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground tabular-nums">
                        {formattedTime}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
