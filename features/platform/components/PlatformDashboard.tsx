'use client';

import Link from 'next/link';
import { useMemo, useState, type CSSProperties } from 'react';
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  CircleAlert,
  Clock3,
  GitBranch,
  Layers3,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';

import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import type { BillingEntityFields } from '@/features/administration/billing-entities/types/billing-entity.types';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { LodbodBrandLogo } from '@/features/platform/components/LodbodBrandLogo';
import { LodbodFeeHeadsControl } from '@/features/platform/components/LodbodFeeHeadsControl';
import { OrganizationFormPanel } from '@/features/platform/components/OrganizationFormPanel';
import { PlatformTruckArtScene } from '@/features/platform/components/PlatformTruckArtScene';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { usePlatformOverview } from '@/features/platform/hooks/usePlatformOverview';
import type {
  PlatformActivityItem,
  PlatformOrganizationStatus,
} from '@/features/platform/types/platform.types';
import { getApiMetricsSummary } from '@/lib/observability';
import { cn } from '@/utils/cn';

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50];

function statusStyle(status: PlatformOrganizationStatus) {
  return status === 'ACTIVE'
    ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
    : 'bg-slate-100 text-slate-600 ring-slate-500/20';
}

function activityToneClass(tone: PlatformActivityItem['tone']) {
  switch (tone) {
    case 'emerald': return 'bg-emerald-100 text-emerald-700';
    case 'sky': return 'bg-sky-100 text-sky-700';
    case 'rose': return 'bg-rose-100 text-rose-700';
    case 'violet': return 'bg-[#FFF6F0] text-[#EA5A29]';
    default: return 'bg-amber-100 text-amber-800';
  }
}

function formatActivityTime(value: string) {
  if (!value) return 'Recently';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(parsed));
}

function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone,
  index = 0,
}: {
  label: string;
  value: string;
  sublabel: string;
  icon: typeof Building2;
  tone: string;
  index?: number;
}) {
  return (
    <Card
      className="group animate-dash-card dash-card-interactive rounded-xl border-border/80 bg-white shadow-none hover:border-[#EA5A29]/30 hover:shadow-sm"
      style={{ '--dash-delay': `${100 + index * 55}ms` } as CSSProperties}
    >
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">{sublabel}</p>
        </div>
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-110', tone)}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </CardContent>
    </Card>
  );
}

export function PlatformDashboard() {
  const {
    organizations,
    features,
    kpis,
    recentActivity,
    platformOverview,
    isLoading,
    isLoadingActivity,
    isRefreshing,
    isSavingOrganization,
    errors,
    reloadAll,
    createOrganization,
  } = usePlatformOverview(10);
  const { toast } = useToast();
  const { organization: activeOrganization } = useOrganization();
  const {
    sanghBranch,
    availableTenants,
    canSelectAllBranches,
    setActiveSanghBranch,
  } = useTenantContext();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PlatformOrganizationStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const filteredOrganizations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return organizations.filter((organization) => {
      const haystack = [
        organization.name,
        organization.identifier,
        organization.address,
        organization.email,
        organization.contactPerson,
      ].join(' ').toLocaleLowerCase();
      const matchesQuery = !query || haystack.includes(query);
      return matchesQuery && (status === 'ALL' || organization.status === status);
    });
  }, [organizations, search, status]);

  const pageCount = Math.max(1, Math.ceil(filteredOrganizations.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageOrganizations = filteredOrganizations.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  const maxBranchOrUserCount = Math.max(
    1,
    ...organizations.map((org) => org.branchCount + org.userCount),
  );

  const apiMetrics = getApiMetricsSummary();
  const activeTenantLogoUrl = (
    organizations.find((org) => org.isDefault && org.logoUrl)?.logoUrl
    || organizations.find((org) => org.logoUrl)?.logoUrl
    || activeOrganization.logoUrl
    || ''
  );

  const handleCreateOrganization = async (fields: BillingEntityFields) => {
    await createOrganization(fields);
    toast({
      title: 'Organization created',
      description: `${fields.entity} has been registered via BillingEntityResource.`,
    });
    setShowCreateForm(false);
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <section className="animate-dash-enter relative overflow-hidden rounded-2xl border border-[#111215]/10 bg-[#0B0B0D] p-5 text-white shadow-sm">
        <div className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full bg-[#EA5A29]/20 blur-3xl" />
        <div className="relative z-10 grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)] lg:items-center">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <LodbodBrandLogo variant="dark" compact />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EA5A29]/40 bg-[#EA5A29]/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-orange-200">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#EA5A29]" />
                Lodbod Control Plane
              </span>
              {kpis.activeMembers > 0 ? (
                <Badge variant="outline" size="sm" className="border-white/15 bg-white/10 text-[10px] text-white">
                  {kpis.activeMembers.toLocaleString('en-US')} Active Vehicle Members
                </Badge>
              ) : null}
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Platform Dashboard
              </h1>
              <p className="mt-1 max-w-2xl text-sm text-neutral-300">
                Multi-tenant organizations, branches, RBAC policies, feature entitlements, and live audit telemetry.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 border-white/20 bg-white/10 text-white transition-transform duration-150 hover:bg-white/15 hover:text-white active:scale-[0.98]"
                onClick={() => void reloadAll()}
                disabled={isRefreshing}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
                Refresh
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 border-white/20 bg-white/10 text-white transition-transform duration-150 hover:bg-white/15 hover:text-white active:scale-[0.98]"
                onClick={() => setShowCreateForm(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Billing Entity
              </Button>
              <Button
                asChild
                type="button"
                size="sm"
                className="gap-1.5 bg-[#EA5A29] text-white transition-transform duration-150 hover:bg-[#CE4522] active:scale-[0.98]"
              >
                <Link href="/platform/organizations/onboard">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  Onboard Sangh Tenant
                </Link>
              </Button>
            </div>
          </div>

          <PlatformTruckArtScene variant="banner" />
        </div>
      </section>

      {errors.length > 0 ? (
        <div role="alert" className="flex flex-col justify-between gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Some platform services returned partial errors: {errors[0]}</span>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={() => void reloadAll()}>
            Retry
          </Button>
        </div>
      ) : null}

      {showCreateForm ? (
        <OrganizationFormPanel
          mode="create"
          isSaving={isSavingOrganization}
          onSubmit={handleCreateOrganization}
          onCancel={() => setShowCreateForm(false)}
        />
      ) : null}

      <section
        aria-label="Managed Sangh Tenants"
        className="animate-dash-enter rounded-xl border border-border/80 bg-white p-4"
        style={{ '--dash-delay': '70ms' } as CSSProperties}
      >
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111215]">Managed Sangh Tenants</h2>
              <Badge variant="outline" size="sm" className="border-[#EA5A29]/30 bg-[#FFF6F0] text-[10px] text-[#EA5A29]">
                X-Tenant-Id Scoped
              </Badge>
              {canSelectAllBranches ? (
                <Badge variant="outline" size="sm" className="text-[10px]">
                  All Branches Unlocked
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Switch active Sangh context to inspect branches, billing rules, RBAC policies, or jump directly to Billing App.
            </p>
          </div>
          <Link
            href="/platform/organizations"
            className="group inline-flex items-center gap-1 text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]"
          >
            Tenant Directory <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>

        {availableTenants.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            No Sangh branches reported by <code className="font-mono">/api/v1/access/branches</code> yet.
          </p>
        ) : (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {availableTenants.map((tenant) => {
              const isActive = sanghBranch?.trim().toLocaleLowerCase() === tenant.toLocaleLowerCase();
              return (
                <div
                  key={tenant}
                  className={cn(
                    'dash-card-interactive flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition-colors',
                    isActive
                      ? 'border-[#EA5A29] bg-[#FFF6F0]/75'
                      : 'border-border/80 bg-[#F7F8FB]/70 hover:bg-white hover:shadow-xs',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isActive ? (
                      <TenantLogoAvatar
                        logoUrl={activeTenantLogoUrl}
                        name={tenant}
                        size="sm"
                        tone="light"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', isActive ? 'bg-[#EA5A29]' : 'bg-emerald-500')} />
                        <p className="truncate text-xs font-semibold text-[#111215]">{tenant}</p>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                        {isActive ? 'Active platform & billing tenant' : 'Click Switch Context to manage'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isActive ? (
                      <Button asChild size="xs" className="h-7 bg-[#EA5A29] text-[11px] text-white hover:bg-[#CE4522]">
                        <Link href="/dashboard">Open Billing</Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setActiveSanghBranch(tenant);
                          toast({
                            title: 'Active Sangh switched',
                            description: `Platform requests now target X-Tenant-Id: ${tenant}.`,
                          });
                        }}
                      >
                        Switch Context
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Live platform metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          index={0}
          label="Organizations"
          value={isLoading ? '...' : String(kpis.totalOrganizations)}
          sublabel={`${kpis.activeOrganizations} active · BillingEntityResource`}
          icon={Building2}
          tone="bg-[#FFF6F0] text-[#EA5A29]"
        />
        <StatCard
          index={1}
          label="Branches / Sthaniyas"
          value={isLoading ? '...' : String(kpis.totalBranches)}
          sublabel={`${kpis.activeBranches} active · BranchResource`}
          icon={GitBranch}
          tone="bg-sky-100 text-sky-700"
        />
        <StatCard
          index={2}
          label="Users"
          value={isLoading ? '...' : kpis.totalUsers.toLocaleString('en-US')}
          sublabel={`${kpis.activeUsers} active accounts`}
          icon={Users}
          tone="bg-emerald-100 text-emerald-700"
        />
        <StatCard
          index={3}
          label="RBAC & Modules"
          value={`${kpis.activePolicies} / ${kpis.enabledFeatures}`}
          sublabel={`${kpis.totalPolicies} policies · ${kpis.enabledFeatures}/${kpis.totalFeatures} modules`}
          icon={ShieldCheck}
          tone="bg-amber-100 text-amber-800"
        />
      </section>

      <div
        className="animate-dash-enter grid gap-4 2xl:grid-cols-[minmax(0,1.75fr)_minmax(20rem,0.95fr)]"
        style={{ '--dash-delay': '180ms' } as CSSProperties}
      >
        <Card className="min-w-0 overflow-hidden rounded-xl border-border/80 bg-white shadow-none transition-shadow duration-200 hover:shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold">Tenant Organizations</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live organization directory · {filteredOrganizations.length} records
              </p>
            </div>
            <Link
              href="/platform/organizations"
              className="group inline-flex items-center gap-1 text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]"
            >
              Manage directory <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="flex flex-col gap-2 border-b border-border/60 bg-slate-50/50 p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search organization, PAN, address, or contact"
                aria-label="Search organizations"
                className="h-8 bg-white pl-8 text-xs"
              />
            </div>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value as PlatformOrganizationStatus | 'ALL');
                setPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-full bg-white text-xs sm:w-36" aria-label="Filter organizations by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="INACTIVE">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_0_var(--border)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Organization</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 text-right font-medium">Branches</th>
                  <th className="px-3 py-2.5 text-right font-medium">Users</th>
                  <th className="px-3 py-2.5 text-right font-medium">Policies</th>
                  <th className="px-3 py-2.5 font-medium">Contact / Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={6} className="px-4 py-3">
                        <div className="h-6 animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : pageOrganizations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                      No organizations match these filters.
                    </td>
                  </tr>
                ) : (
                  pageOrganizations.map((organization) => (
                    <tr key={organization.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {organization.logoUrl ? (
                            <TenantLogoAvatar
                              logoUrl={organization.logoUrl}
                              name={organization.name}
                              size="sm"
                              tone="light"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/platform/organizations/${encodeURIComponent(organization.id)}`}
                                className="block max-w-[16rem] truncate font-medium text-foreground hover:text-[#EA5A29]"
                              >
                                {organization.name}
                              </Link>
                              {organization.isDefault ? (
                                <Badge variant="outline" size="sm" className="text-[9px]">
                                  Primary
                                </Badge>
                              ) : null}
                              {organization.sanghBranch ? (
                                <Badge
                                  variant="outline"
                                  size="sm"
                                  className="max-w-36 truncate border-emerald-200 bg-emerald-50 text-[9px] text-emerald-700"
                                  title={organization.sanghBranch}
                                >
                                  {organization.sanghBranch}
                                </Badge>
                              ) : organization.isDefault ? (
                                <Badge
                                  variant="outline"
                                  size="sm"
                                  className="border-amber-200 bg-amber-50 text-[9px] text-amber-800"
                                >
                                  Tenant unassigned
                                </Badge>
                              ) : null}
                            </div>
                            <span className="text-[10px] text-muted-foreground">{organization.identifier}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset', statusStyle(organization.status))}>
                          {organization.status.toLowerCase()}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {organization.activeBranchCount}/{organization.branchCount}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {organization.activeUserCount}/{organization.userCount}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {organization.rolePolicies.length}
                      </td>
                      <td className="px-3 py-3">
                        <p className="max-w-[14rem] truncate text-foreground">
                          {organization.contactPerson || organization.email || '—'}
                        </p>
                        <p className="max-w-[14rem] truncate text-[10px] text-muted-foreground">
                          {organization.address || organization.phoneNumber || '—'}
                        </p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <DataTablePagination
            page={currentPage}
            pageSize={pageSize}
            total={filteredOrganizations.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            formatNumber={String}
            labels={{
              ariaLabel: 'Organizations pagination',
              recordsPerPage: 'Records per page',
              page: 'Page',
              firstPage: 'First',
              previousPage: 'Previous',
              nextPage: 'Next',
              lastPage: 'Last',
            }}
          />
        </Card>

        <Card className="flex flex-col rounded-xl border-border/80 bg-white shadow-none">
          <div className="flex items-center justify-between border-b border-border p-4">
            <div>
              <h2 className="text-sm font-semibold">Recent Platform Activity</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live audit trail ({kpis.totalAuditEvents.toLocaleString('en-US')} total events)
              </p>
            </div>
            <Clock3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </div>

          <div className="flex-1 divide-y divide-border px-4">
            {isLoadingActivity ? (
              <div className="space-y-3 py-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="h-10 animate-pulse rounded bg-slate-100" />
                ))}
              </div>
            ) : recentActivity.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                No recent audit events recorded yet.
              </div>
            ) : (
              recentActivity.slice(0, 6).map((event) => (
                <div key={event.id} className="flex gap-3 py-3">
                  <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold', activityToneClass(event.tone))}>
                    {event.action.slice(0, 2)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-xs font-medium text-foreground">
                        {event.action} · {event.resourceName}
                      </p>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {formatActivityTime(event.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {event.actor} — {event.summary}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-border p-3">
            <Link
              href="/platform/audit-logs"
              className="group inline-flex items-center gap-1 text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]"
            >
              Open full audit console <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      </div>

      <div
        className="animate-dash-enter grid gap-4 lg:grid-cols-3"
        style={{ '--dash-delay': '230ms' } as CSSProperties}
      >
        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-semibold">Tenant Footprint</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Branches & users per organization</p>
            </div>
            <Badge variant="outline" size="sm" className="text-[10px]">Live</Badge>
          </div>
          <div className="mt-4 space-y-3">
            {organizations.length === 0 ? (
              <p className="text-xs text-muted-foreground">No organizations available.</p>
            ) : (
              organizations.slice(0, 4).map((org) => {
                const total = org.branchCount + org.userCount;
                const widthPct = Math.max(8, Math.round((total / maxBranchOrUserCount) * 100));
                return (
                  <div key={org.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-foreground">{org.name}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        {org.branchCount}B · {org.userCount}U
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="animate-dash-bar h-full rounded-full bg-gradient-to-r from-[#EA5A29] to-[#F78254]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Feature Entitlements</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {kpis.enabledFeatures} of {kpis.totalFeatures} platform modules active
              </p>
            </div>
            <Layers3 className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {features.map((feature) => (
              <span
                key={feature.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium',
                  feature.enabled
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                    : 'border-border bg-slate-50 text-muted-foreground',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', feature.enabled ? 'bg-emerald-500' : 'bg-slate-300')} />
                {feature.label}
              </span>
            ))}
          </div>
          <Link href="/platform/feature-management" className="group mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]">
            Configure modules <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </Card>

        <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Platform Health & Telemetry</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Real-time backend & client API metrics</p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 p-2.5">
              <p className="text-[10px] text-muted-foreground">Avg Latency</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{apiMetrics.averageDurationMs}ms</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <p className="text-[10px] text-muted-foreground">Deduplicated</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{apiMetrics.deduplicatedCount}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <p className="text-[10px] text-muted-foreground">API Errors</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">{apiMetrics.errorCount}</p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {platformOverview
                ? `${platformOverview.activity.recent24hActionLogs} actions · ${platformOverview.activity.recent24hAuditEntries} audits (24h)`
                : 'v1 API proxy operational'}
            </span>
            <Link href="/platform/system/health" className="group inline-flex items-center gap-1 font-medium text-[#EA5A29] hover:text-[#CE4522]">
              Diagnostics <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      </div>

      <section aria-label="Lodbod online payment fee heads configuration">
        <LodbodFeeHeadsControl allowTenantSwitch />
      </section>

      <section className="flex flex-wrap items-center gap-2 border-t border-border pt-4" aria-label="Quick actions">
        <span className="mr-1 text-xs font-semibold">Quick actions</span>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/organizations">Organizations</Link></Button>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/roles">RBAC Roles</Link></Button>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/feature-management">Feature Management</Link></Button>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/platform-users">Users</Link></Button>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/integrations">Integrations</Link></Button>
        <Button asChild type="button" variant="outline" size="xs"><Link href="/platform/audit-logs">Audit Logs</Link></Button>
        <Badge variant="outline" size="sm" className="ml-auto hidden sm:inline-flex">Multi-tenant v1 API</Badge>
      </section>
    </div>
  );
}
