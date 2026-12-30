'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowLeft, Building2, RefreshCw, Search, ShieldCheck, UserPlus, Users } from 'lucide-react';

import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useTenantContext } from '@/contexts/tenant-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import {
  fetchUserSthaniyaBranches,
  replaceUserSthaniyaBranches,
} from '@/features/permissions/api/access-branches.api';
import { mergeAvailableTenants } from '@/features/platform/utils/platform-access';
import { cn } from '@/utils/cn';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export function PlatformUsersDirectory() {
  const { records: users, isLoading, isFetching, error, reload } = useUsers();
  const { records: branches } = useBranches();
  const { availableTenants, canSelectAllBranches } = useTenantContext();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [editingAccessUser, setEditingAccessUser] = useState<UserRecord | null>(null);
  const [assignedTenants, setAssignedTenants] = useState<string[]>([]);
  const [allBranchesAccess, setAllBranchesAccess] = useState(false);
  const [customSanghInput, setCustomSanghInput] = useState('');
  const [isLoadingAccess, setIsLoadingAccess] = useState(false);
  const [isSavingAccess, setIsSavingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const selectableTenantList = useMemo(
    () => mergeAvailableTenants({
      sthaniyaBranches: availableTenants,
      extraTenants: assignedTenants,
    }),
    [assignedTenants, availableTenants],
  );

  const openSanghAccessPanel = async (targetUser: UserRecord) => {
    setEditingAccessUser(targetUser);
    setAccessError(null);
    setCustomSanghInput('');
    setIsLoadingAccess(true);
    try {
      const response = await fetchUserSthaniyaBranches(targetUser.id);
      setAssignedTenants(response.sthaniyaBranches);
      setAllBranchesAccess(response.allBranches);
    } catch (err) {
      setAssignedTenants([]);
      setAllBranchesAccess(false);
      setAccessError(err instanceof Error ? err.message : 'Unable to load user Sangh branches.');
    } finally {
      setIsLoadingAccess(false);
    }
  };

  const toggleTenantAccess = (tenant: string, checked: boolean) => {
    setAssignedTenants((current) => {
      const targetKey = tenant.trim().toLocaleLowerCase();
      const filtered = current.filter((item) => item.trim().toLocaleLowerCase() !== targetKey);
      return checked ? [...filtered, tenant.trim()] : filtered;
    });
  };

  const handleAddCustomSangh = () => {
    const trimmed = customSanghInput.trim();
    if (!trimmed) return;
    toggleTenantAccess(trimmed, true);
    setCustomSanghInput('');
  };

  const handleSaveSanghAccess = async () => {
    if (!editingAccessUser || isSavingAccess) return;
    setIsSavingAccess(true);
    setAccessError(null);
    try {
      const updated = await replaceUserSthaniyaBranches(editingAccessUser.id, {
        sthaniyaBranches: assignedTenants,
        allBranches: canSelectAllBranches ? allBranchesAccess : false,
      });
      toast({
        title: 'Sangh access updated',
        description: updated.allBranches
          ? `${editingAccessUser.email} now has all-Sangh SuperAdmin access.`
          : `${editingAccessUser.email} updated (${updated.sthaniyaBranches.length} Sangh branches).`,
      });
      setEditingAccessUser(null);
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Failed to update Sangh branch access.');
    } finally {
      setIsSavingAccess(false);
    }
  };

  const branchById = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.name])),
    [branches],
  );

  const roles = useMemo(
    () => Array.from(new Set(users.map((user) => user.role).filter(Boolean))).sort(),
    [users],
  );

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return users.filter((user) => {
      const branchLabel = user.branchName || (user.branchId ? branchById.get(user.branchId) : '') || '';
      const haystack = `${user.name} ${user.email} ${user.role} ${branchLabel}`.toLocaleLowerCase();
      const matchesSearch = !query || haystack.includes(query);
      const matchesRole = roleFilter === 'ALL' || user.role === roleFilter;
      const normalizedStatus = (user.status ?? 'Active').trim().toUpperCase();
      const matchesStatus = statusFilter === 'ALL' || normalizedStatus === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [branchById, roleFilter, search, statusFilter, users]);

  const activeCount = users.filter((user) => (user.status ?? 'Active').trim().toUpperCase() === 'ACTIVE').length;
  const adminCount = users.filter((user) => user.role.trim().toLowerCase() === 'admin').length;

  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filteredUsers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
            Access control
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Platform & Tenant Users</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live directory of UserResource accounts, role assignments, and branch scoping.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void reload()}
            disabled={isFetching}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden="true" />
            Refresh
          </Button>
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/dashboard/users">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Manage Users & Roles
            </Link>
          </Button>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Total Accounts</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{users.length}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Active Users</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{activeCount}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <Users className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
        <Card className="rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Administrators</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{adminCount}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
          </CardContent>
        </Card>
      </section>

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {editingAccessUser ? (
        <Card className="rounded-xl border-[#EA5A29]/30 bg-white shadow-none">
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#111215]">Manage Sangh Tenant Access</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Assign which Sangh / Sthaniya branches{' '}
                    <span className="font-semibold text-foreground">{editingAccessUser.email}</span> can operate on via{' '}
                    <code className="font-mono text-[11px]">/api/v1/access/user/{editingAccessUser.id}/branches</code>.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 self-start sm:self-auto"
                disabled={isSavingAccess}
                onClick={() => setEditingAccessUser(null)}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Users
              </Button>
            </div>

            {accessError ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {accessError}
              </p>
            ) : null}

            {isLoadingAccess ? (
              <div className="py-6 text-center text-xs text-muted-foreground">Loading assigned Sangh branches...</div>
            ) : (
              <div className="space-y-4">
                {canSelectAllBranches ? (
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#EA5A29]/30 bg-[#FFF6F0] px-3 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-[#111215]">All Sangh Branches Access (SuperAdmin)</p>
                      <p className="text-[11px] text-neutral-600">Grants access across every registered Sangh tenant.</p>
                    </div>
                    <Checkbox
                      checked={allBranchesAccess}
                      onCheckedChange={(checked) => setAllBranchesAccess(checked === true)}
                    />
                  </label>
                ) : null}

                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Selectable Sangh Branches ({assignedTenants.length} assigned)</Label>
                  <div className="grid gap-1.5 rounded-lg border border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
                    {selectableTenantList.length === 0 ? (
                      <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
                        No known Sangh branches yet. Add one below.
                      </p>
                    ) : (
                      selectableTenantList.map((tenant) => {
                        const isChecked = assignedTenants.some(
                          (item) => item.trim().toLocaleLowerCase() === tenant.toLocaleLowerCase(),
                        );
                        return (
                          <label
                            key={tenant}
                            className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-xs hover:bg-slate-50"
                          >
                            <Checkbox
                              checked={isChecked}
                              onCheckedChange={(checked) => toggleTenantAccess(tenant, checked === true)}
                            />
                            <span className="truncate">{tenant}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    value={customSanghInput}
                    onChange={(event) => setCustomSanghInput(event.target.value)}
                    placeholder="Add Sangh branch name..."
                    className="h-8 text-xs sm:max-w-sm"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        handleAddCustomSangh();
                      }
                    }}
                  />
                  <Button type="button" size="xs" variant="outline" onClick={handleAddCustomSangh}>
                    Add Sangh
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingAccessUser(null)}
                disabled={isSavingAccess}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                disabled={isLoadingAccess || isSavingAccess}
                onClick={() => void handleSaveSanghAccess()}
              >
                {isSavingAccess ? 'Saving...' : 'Save Sangh Access'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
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
              placeholder="Search name, email, role, or branch"
              aria-label="Search platform users"
              className="h-9 pl-8 text-xs"
            />
          </div>
          <Select value={roleFilter} onValueChange={(value) => { setRoleFilter(value); setPage(1); }}>
            <SelectTrigger className="h-9 w-full text-xs sm:w-40" aria-label="Filter users by role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All roles</SelectItem>
              {roles.map((role) => (
                <SelectItem key={role} value={role}>{role}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={(value) => { setStatusFilter(value); setPage(1); }}>
            <SelectTrigger className="h-9 w-full text-xs sm:w-36" aria-label="Filter users by status">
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
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_0_var(--border)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Branch Scope</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Last Login</th>
                <th className="px-3 py-2.5 text-right font-medium">Sangh Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-4 py-3">
                      <div className="h-6 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                    No user accounts match your filters.
                  </td>
                </tr>
              ) : (
                pageRows.map((user) => {
                  const branchName = user.branchName || (user.branchId ? branchById.get(user.branchId) : '') || 'Unassigned';
                  const isActive = (user.status ?? 'Active').trim().toUpperCase() === 'ACTIVE';
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{user.name || '—'}</p>
                        <p className="text-[10px] text-muted-foreground">{user.email}</p>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant="outline" size="sm">{user.role}</Badge>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{branchName}</td>
                      <td className="px-3 py-3">
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-medium', isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600')}>
                          {user.status ?? 'Active'}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{user.lastLoginAt || '—'}</td>
                      <td className="px-3 py-3 text-right">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="gap-1 hover:border-[#EA5A29]/50 hover:bg-[#FFF6F0]"
                          onClick={() => void openSanghAccessPanel(user)}
                        >
                          <Building2 className="h-3 w-3 text-[#EA5A29]" aria-hidden="true" />
                          <span>Sangh Access</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <DataTablePagination
          page={currentPage}
          pageSize={pageSize}
          total={filteredUsers.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          formatNumber={String}
          labels={{
            ariaLabel: 'Users pagination',
            recordsPerPage: 'Records per page',
            page: 'Page',
            firstPage: 'First',
            previousPage: 'Previous',
            nextPage: 'Next',
            lastPage: 'Last',
          }}
        />
        </Card>
      )}
    </div>
  );
}
