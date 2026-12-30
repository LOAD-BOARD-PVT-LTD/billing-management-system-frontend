'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, MoreHorizontal, Plus, RefreshCw, Search } from 'lucide-react';

import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { useToast } from '@/components/ui/use-toast';
import type { BillingEntityFields } from '@/features/administration/billing-entities/types/billing-entity.types';
import { OrganizationFormPanel } from '@/features/platform/components/OrganizationFormPanel';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { usePlatformOverview } from '@/features/platform/hooks/usePlatformOverview';
import { useTenantContext } from '@/contexts/tenant-context';
import type {
  PlatformOrganizationStatus,
  PlatformOrganizationSummary,
} from '@/features/platform/types/platform.types';
import { cn } from '@/utils/cn';

const PAGE_SIZE_OPTIONS = [8, 25, 50, 100];

function statusClass(status: PlatformOrganizationStatus) {
  return status === 'ACTIVE'
    ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
    : 'bg-slate-100 text-slate-600 ring-slate-500/20';
}

export function OrganizationDirectory({ initialSearch = '' }: { initialSearch?: string }) {
  const {
    organizations,
    isLoading,
    isRefreshing,
    isSavingOrganization,
    errors,
    reloadAll,
    createOrganization,
    updateOrganization,
    toggleOrganizationStatus,
  } = usePlatformOverview();

  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<'ALL' | PlatformOrganizationStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [editorState, setEditorState] = useState<
    | { mode: 'create'; organization: null }
    | { mode: 'edit'; organization: PlatformOrganizationSummary }
    | null
  >(null);
  const router = useRouter();
  const { toast } = useToast();
  const {
    sanghBranch,
    availableTenants,
    setActiveSanghBranch,
  } = useTenantContext();

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return organizations.filter((organization) => {
      const haystack = [
        organization.name,
        organization.identifier,
        organization.address,
        organization.email,
        organization.contactPerson,
      ].join(' ').toLocaleLowerCase();
      const matchesText = !query || haystack.includes(query);
      return matchesText && (statusFilter === 'ALL' || organization.status === statusFilter);
    });
  }, [organizations, search, statusFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const openCreate = () => {
    setEditorState({ mode: 'create', organization: null });
  };

  const openEdit = (organization: PlatformOrganizationSummary) => {
    setEditorState({ mode: 'edit', organization });
  };

  const handleSave = async (fields: BillingEntityFields) => {
    if (editorState?.mode === 'edit') {
      await updateOrganization(editorState.organization.id, fields);
      toast({
        title: 'Organization updated',
        description: `${fields.entity} changes have been saved.`,
      });
    } else {
      await createOrganization(fields);
      toast({
        title: 'Organization created',
        description: `${fields.entity} has been created via BillingEntityResource.`,
      });
      setPage(1);
    }
  };

  const handleToggleStatus = async (organization: PlatformOrganizationSummary) => {
    try {
      const nextStatus = await toggleOrganizationStatus(organization);
      toast({
        title: 'Organization status updated',
        description: `${organization.name} is now ${nextStatus.toLowerCase()}.`,
      });
    } catch (error) {
      toast({
        title: 'Status update failed',
        description: error instanceof Error ? error.message : 'Could not update organization status.',
        variant: 'destructive',
      });
    }
  };

  const activeCount = useMemo(
    () => organizations.filter((organization) => organization.status === 'ACTIVE').length,
    [organizations],
  );
  const inactiveCount = organizations.length - activeCount;

  return (
    <div className="space-y-5">
      <div className="animate-dash-enter flex flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-gradient-to-r from-white via-white to-[#FFF6F0]/60 p-4 shadow-xs sm:flex-row sm:items-center sm:p-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            Multi-tenant directory
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Organizations</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage registered Sangh / tenant entities, branch assignments, and access policies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <Button type="button" variant="outline" size="sm" onClick={openCreate} className="gap-1.5">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Billing Entity
          </Button>
          <Button
            asChild
            type="button"
            size="sm"
            className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
          >
            <Link href="/platform/organizations/onboard">
              <Building2 className="h-4 w-4" aria-hidden="true" />
              Onboard New Sangh
            </Link>
          </Button>
        </div>
      </div>

      {!editorState ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="dash-card-interactive rounded-xl border-border/80 bg-white p-4 shadow-none hover:border-[#EA5A29]/30 hover:shadow-xs">
            <p className="text-xs font-medium text-muted-foreground">Total Entities</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums text-[#111215]">{organizations.length}</p>
          </Card>
          <Card className="dash-card-interactive rounded-xl border-border/80 bg-white p-4 shadow-none hover:border-emerald-300/60 hover:shadow-xs">
            <p className="text-xs font-medium text-muted-foreground">Active</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums text-emerald-700">{activeCount}</p>
          </Card>
          <Card className="dash-card-interactive rounded-xl border-border/80 bg-white p-4 shadow-none hover:border-slate-300 hover:shadow-xs">
            <p className="text-xs font-medium text-muted-foreground">Inactive</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums text-slate-600">{inactiveCount}</p>
          </Card>
        </div>
      ) : null}

      {editorState ? (
        <OrganizationFormPanel
          key={editorState.mode === 'edit' ? `edit:${editorState.organization.id}` : 'create'}
          initialValues={editorState.organization?.rawEntity ?? null}
          mode={editorState.mode}
          isSaving={isSavingOrganization}
          sanghBranch={editorState.mode === 'edit' ? editorState.organization.sanghBranch || undefined : undefined}
          onSubmit={handleSave}
          onSaved={() => setEditorState(null)}
          onCancel={() => setEditorState(null)}
        />
      ) : (
        <>
          <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#111215]">
              Registered Sangh Tenants (<code className="font-mono text-xs">X-Tenant-Id</code>)
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Select a Sangh to scope BillingEntityResource, branches, users, and settings below.
            </p>
          </div>
          <Badge variant="outline" size="sm" className="border-[#EA5A29]/30 bg-[#FFF6F0] text-[#EA5A29]">
            Active: {sanghBranch || 'Default'}
          </Badge>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {availableTenants.length === 0 ? (
            <span className="text-xs text-muted-foreground">No Sangh tenants loaded yet.</span>
          ) : (
            availableTenants.map((tenant) => {
              const isSelected = sanghBranch?.trim().toLocaleLowerCase() === tenant.toLocaleLowerCase();
              return (
                <Button
                  key={tenant}
                  type="button"
                  size="xs"
                  variant={isSelected ? 'default' : 'outline'}
                  className={cn(
                    'gap-1.5',
                    isSelected
                      ? 'bg-[#EA5A29] text-white hover:bg-[#CE4522]'
                      : 'hover:border-[#EA5A29]/50 hover:bg-[#FFF6F0]/60',
                  )}
                  onClick={() => {
                    setActiveSanghBranch(tenant);
                    toast({
                      title: 'Tenant context switched',
                      description: `Viewing resources for ${tenant}.`,
                    });
                  }}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', isSelected ? 'bg-white' : 'bg-emerald-500')} />
                  <span>{tenant}</span>
                </Button>
              );
            })
          )}
        </div>
      </Card>

      {errors.length > 0 ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive">
          {errors[0]}
        </div>
      ) : null}

      <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search name, PAN, registration no., or address"
              aria-label="Search organizations"
              className="h-9 pl-8 text-xs"
            />
          </div>
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value as 'ALL' | PlatformOrganizationStatus);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-full text-xs sm:w-40" aria-label="Filter organizations by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="INACTIVE">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <span className="px-1 text-[11px] text-muted-foreground">{filtered.length} records</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_0_var(--border)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Organization</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Contact & Email</th>
                <th className="px-3 py-2.5 text-right font-medium">Branches</th>
                <th className="px-3 py-2.5 text-right font-medium">Users</th>
                <th className="px-3 py-2.5 font-medium">Address</th>
                <th className="px-3 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4">
                    <LoadingSpinner size="sm" label="Loading organizations..." className="justify-center py-10" />
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <Building2 className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
                    <p className="text-xs text-muted-foreground">No organizations match your filters.</p>
                  </td>
                </tr>
              ) : (
                pageRows.map((organization) => (
                  <tr key={organization.id} className="hover:bg-slate-50/70">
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
                            <button
                              type="button"
                              className="block max-w-[18rem] truncate text-left font-medium hover:text-[#EA5A29]"
                              onClick={() => router.push(`/platform/organizations/${encodeURIComponent(organization.id)}`)}
                            >
                              {organization.name}
                            </button>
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
                      <span className={cn('rounded-full px-2 py-1 text-[10px] font-medium ring-1 ring-inset', statusClass(organization.status))}>
                        {organization.status.toLowerCase()}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <p className="truncate font-medium text-foreground">{organization.contactPerson || '—'}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{organization.email || organization.phoneNumber || '—'}</p>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {organization.activeBranchCount}/{organization.branchCount}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {organization.activeUserCount}/{organization.userCount}
                    </td>
                    <td className="px-3 py-3 max-w-[14rem] truncate text-muted-foreground">
                      {organization.address || '—'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <TableActionIconButton aria-label={`Actions for ${organization.name}`}>
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </TableActionIconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => router.push(`/platform/organizations/${encodeURIComponent(organization.id)}`)}>
                            Open workspace
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => openEdit(organization)}>
                            Edit organization
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void handleToggleStatus(organization)}>
                            {organization.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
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
          total={filtered.length}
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
        </>
      )}
    </div>
  );
}
