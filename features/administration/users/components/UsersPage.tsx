'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import { AlertCircle, ArrowLeft, History, Plus, RefreshCw, ShieldCheck, UserCheck, UserCog, UserX, Users } from 'lucide-react';
import type { SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import {
  Can,
  getRolePolicy,
  useCan,
  usePermissionResources,
  useRolePermissionPolicy,
  useUserPermissionPolicy,
} from '@/features/permissions';
import { isApiError } from '@/lib/api/errors';
import { Role } from '@/types/auth';
import {
  enrichUsersWithLoginLogs,
  filterUserLoginLogsForTenant,
  matchLoginLogsForUser,
} from '../api/user-login-logs.api';
import { useUserLoginLogs } from '../hooks/useUserLoginLogs';
import { useUsers } from '../hooks/useUsers';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import type { UserFields, UserPermissionPolicyUpdate, UserRecord } from '../types/user.types';
import {
  computeUserStats,
  filterUserRecords,
  isUserActiveStatus,
  sortUserRecords,
  type UserSortKey,
  type UserStatusFilter,
} from '../utils/user-management';
import { buildInitialUserFormValues, UserForm } from './UserForm';
import { UserDetails } from './UserDetails';
import { UserFilters } from './UserFilters';
import { UserLoginLogsCard } from './UserLoginLogsCard';
import { UsersTable } from './UsersTable';
import { toNepaliDigits } from '@/utils/numbers';
import { t, useTranslations } from '@/utils/translations';


function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  index = 0,
}: {
  label: string;
  value: number;
  icon: typeof Users;
  tone: string;
  index?: number;
}) {
  return (
    <Card
      className="group animate-dash-card dash-card-interactive rounded-xl border-border/80 bg-card p-4 shadow-sm hover:border-primary/30 hover:shadow-md"
      style={{ '--dash-delay': `${index * 45}ms` } as CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
            {toNepaliDigits(value)}
          </p>
        </div>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1 transition-transform duration-200 group-hover:scale-110 ${tone}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
    </Card>
  );
}

export function UsersPage() {
  const { t: translate } = useTranslations();
  const { user: authUser } = useAuth();
  const { organizationId } = useOrganization();
  const { tenantId: activeTenantId, sanghBranch } = useTenantContext();
  const tenantId = activeTenantId || authUser?.tenantId || organizationId || 'default';
  const tenantScope = (
    sanghBranch
    || activeTenantId
    || authUser?.sanghBranch
    || authUser?.tenantId
    || organizationId
    || ''
  ).trim();
  const canReadAudit = useCan('AuditTrailResource', 'READ');
  const {
    records,
    isLoading,
    isFetching: isFetchingUsers,
    isCreating,
    isUpdating,
    error,
    create,
    update,
    reload,
  } = useUsers({ useProjectedList: true });
  const canEditUsers = useCan('UserResource', 'UPDATE');
  const canToggleUserStatus = useCan('UserResource', 'UPDATE');
  const canUpdatePermissions = useCan('PermissionResource', 'UPDATE');
  const canCreatePermissions = useCan('PermissionResource', 'CREATE');
  const canManagePermissionsResource = useCan('PermissionResource', 'MANAGE');
  const canAssignPermissions = useCan('PermissionResource', 'ASSIGN');
  const canRepairAccessControl = useCan('PermissionResource', 'REPAIR_ACCESS_CONTROL');
  const canManagePermissions = (
    canUpdatePermissions
    || canCreatePermissions
    || canManagePermissionsResource
    || canAssignPermissions
    || canRepairAccessControl
  );
  const {
    catalog: permissionCatalog,
    policies: permissionPolicies,
    isLoading: isLoadingPermissionPolicies,
    isMutating: isMutatingPermissions,
    error: permissionPoliciesError,
    createPolicy,
    updatePolicy,
    upsertUserPermissions,
    resetUserPermissions,
  } = usePermissionResources(tenantId);
  const {
    records: branches,
    isLoading: isLoadingBranches,
    isFetching: isFetchingBranches,
    loadError: branchesError,
    reload: reloadBranches,
  } = useBranches({ requireCompleteDetails: false });
  const { toast } = useToast();
  const hasProjectedLoginHistory = useMemo(
    () => records.some((user) => Array.isArray(user.loginHistory)),
    [records],
  );
  const {
    logs: rawLoginLogs,
    isLoading: isLoadingLoginLogs,
    isFetching: isFetchingLoginLogs,
    isForbidden: isLoginLogsForbidden,
    error: loginLogsError,
    reload: reloadLoginLogs,
  } = useUserLoginLogs({
    tenantScope,
    enabled: canReadAudit && Boolean(tenantScope) && !isLoading && !hasProjectedLoginHistory,
  });
  const [activeTab, setActiveTab] = useState<'users' | 'login-logs'>('users');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState<UserStatusFilter>('all');
  const [branch, setBranch] = useState('all');
  const [sortKey, setSortKey] = useState<UserSortKey>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedUser, setSelectedUser] = useState<UserRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [activeFormRole, setActiveFormRole] = useState<string>(Role.User);
  const [statusTarget, setStatusTarget] = useState<UserRecord | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const isFormViewOpen = createOpen || editingUser !== null;
  const activeRolePolicyQuery = useRolePermissionPolicy(tenantId, activeFormRole, isFormViewOpen);
  const activeUserPermissionQuery = useUserPermissionPolicy(
    editingUser?.id,
    Boolean(editingUser?.id) && isFormViewOpen,
  );

  const mergedPermissionPolicies = useMemo(() => {
    const fetchedRolePolicy = activeRolePolicyQuery.data;
    if (!fetchedRolePolicy) return permissionPolicies;

    const targetRole = fetchedRolePolicy.role.trim().toLowerCase();
    const targetTenant = fetchedRolePolicy.tenantId.trim().toLowerCase();
    const filtered = permissionPolicies.filter((policy) => {
      if (fetchedRolePolicy.id && policy.id && policy.id === fetchedRolePolicy.id) {
        return false;
      }
      return !(
        policy.role.trim().toLowerCase() === targetRole
        && policy.tenantId.trim().toLowerCase() === targetTenant
      );
    });
    return [fetchedRolePolicy, ...filtered];
  }, [activeRolePolicyQuery.data, permissionPolicies]);

  const projectedLoginLogs = useMemo(() => {
    if (!hasProjectedLoginHistory) return [];
    const entries = records.flatMap((user) => user.loginHistory ?? []);
    return entries.sort((left, right) => {
      const leftMs = left.timestamp ? Date.parse(left.timestamp) : Number.NaN;
      const rightMs = right.timestamp ? Date.parse(right.timestamp) : Number.NaN;
      const safeLeft = Number.isFinite(leftMs) ? leftMs : -1;
      const safeRight = Number.isFinite(rightMs) ? rightMs : -1;
      return safeRight - safeLeft;
    });
  }, [hasProjectedLoginHistory, records]);

  const tenantLoginLogs = useMemo(
    () => filterUserLoginLogsForTenant(
      hasProjectedLoginHistory ? projectedLoginLogs : rawLoginLogs,
      {
        tenantId,
        sanghBranch,
        users: records,
      },
    ),
    [hasProjectedLoginHistory, projectedLoginLogs, rawLoginLogs, records, sanghBranch, tenantId],
  );

  const usersWithBranch = useMemo(() => {
    const withBranch = records.map((user) => {
      const assignedBranch = user.branchId
        ? branches.find((item) => String(item.id) === String(user.branchId))
        : undefined;
      return { ...user, branchName: assignedBranch?.name ?? user.branchName ?? null };
    });
    return enrichUsersWithLoginLogs(withBranch, tenantLoginLogs);
  }, [branches, records, tenantLoginLogs]);

  const resolvedSelectedUser = useMemo(
    () => (selectedUser
      ? usersWithBranch.find((candidate) => candidate.id === selectedUser.id) ?? selectedUser
      : null),
    [selectedUser, usersWithBranch],
  );

  const stats = useMemo(() => computeUserStats(usersWithBranch), [usersWithBranch]);

  const roles = useMemo(
    () => [Role.Admin, Role.User],
    [],
  );
  const filteredUsers = useMemo(
    () => filterUserRecords(usersWithBranch, { search, role, status, branch }),
    [usersWithBranch, search, role, status, branch],
  );
  const sortedUsers = useMemo(
    () => sortUserRecords(filteredUsers, sortKey, sortDirection),
    [filteredUsers, sortKey, sortDirection],
  );

  const pageCount = Math.max(1, Math.ceil(sortedUsers.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageUsers = sortedUsers.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const hasActiveFilters = Boolean(search.trim()) || role !== 'all' || status !== 'all' || branch !== 'all';
  const isRefreshing = isManualRefreshing || isFetchingUsers || isFetchingBranches || isFetchingLoginLogs;

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };
  const handleRoleChange = (value: string) => {
    setRole(value);
    setPage(1);
  };
  const handleStatusChange = (value: UserStatusFilter) => {
    setStatus(value);
    setPage(1);
  };
  const handleBranchChange = (value: string) => {
    setBranch(value);
    setPage(1);
  };
  const handleClearFilters = () => {
    setSearch('');
    setRole('all');
    setStatus('all');
    setBranch('all');
    setPage(1);
  };
  const handleSortChange = (nextKey: UserSortKey, nextDirection: SortDirection) => {
    setSortKey(nextKey);
    setSortDirection(nextDirection);
    setPage(1);
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      const refreshTasks: Array<Promise<{ error?: unknown }>> = [reload(), reloadBranches()];
      if (canReadAudit && tenantScope && !hasProjectedLoginHistory) {
        refreshTasks.push(reloadLoginLogs());
      }
      const results = await Promise.all(refreshTasks);
      const failedResult = results.find((result) => result.error);
      if (failedResult?.error) {
        const cause = failedResult.error;
        toast({
          title: t('users.refresh'),
          description: cause instanceof Error ? cause.message : t('users.retry'),
          variant: 'destructive',
        });
      } else {
        toast({ title: 'प्रयोगकर्ता सूची अद्यावधिक भयो' });
      }
    } catch (cause) {
      toast({
        title: t('users.refresh'),
        description: cause instanceof Error ? cause.message : t('users.retry'),
        variant: 'destructive',
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const persistPermissionUpdate = async (
    permissionUpdate?: UserPermissionPolicyUpdate,
    targetUserId?: string,
  ) => {
    if (!permissionUpdate) return false;
    if (targetUserId && permissionUpdate.userOverrideInput) {
      try {
        await upsertUserPermissions({
          userId: targetUserId,
          input: permissionUpdate.userOverrideInput,
        });
        return true;
      } catch (error) {
        const isUnsupportedEndpoint = (
          (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501))
          || (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message))
        );
        if (!isUnsupportedEndpoint) {
          throw error;
        }
      }
    }
    if (permissionUpdate.policyId) {
      await updatePolicy({ id: permissionUpdate.policyId, input: permissionUpdate.input });
      return true;
    }
    const existing = await getRolePolicy(permissionUpdate.input.tenantId, permissionUpdate.input.role);
    if (existing?.id) {
      await updatePolicy({ id: existing.id, input: permissionUpdate.input });
    } else {
      await createPolicy(permissionUpdate.input);
    }
    return true;
  };

  const handleCreate = async (fields: UserFields, permissionUpdate?: UserPermissionPolicyUpdate) => {
    const createdUser = await create(fields);
    const updatedPolicy = await persistPermissionUpdate(permissionUpdate, createdUser?.id);
    setCreateOpen(false);
    toast({
      title: t('users.toast.createdTitle'),
      description: updatedPolicy
        ? `${fields.email} · व्यक्तिगत पहुँच अनुमति अद्यावधिक भयो`
        : fields.email,
    });
  };
  const handleUpdate = async (
    fields: Parameters<typeof update>[1],
    permissionUpdate?: UserPermissionPolicyUpdate,
  ) => {
    if (!editingUser) throw new Error(t('users.updateFailed'));
    await update(editingUser.id, fields);
    const updatedPolicy = await persistPermissionUpdate(permissionUpdate, editingUser.id);
    setEditingUser(null);
    toast({
      title: t('users.toast.updatedTitle'),
      description: updatedPolicy
        ? `${fields.email} · व्यक्तिगत पहुँच अनुमति अद्यावधिक भयो`
        : fields.email,
    });
  };
  const handleResetUserPermissions = async () => {
    if (!editingUser) return;
    await resetUserPermissions(editingUser.id);
    await activeUserPermissionQuery.refetch();
    toast({
      title: 'व्यक्तिगत पहुँच हटाइयो',
      description: `${editingUser.email} · भूमिकाको डिफल्ट अनुमति लागू भयो`,
    });
  };
  const openCreateForm = () => {
    setEditingUser(null);
    setActiveFormRole(Role.User);
    setCreateOpen(true);
  };
  const openEditForm = (user: UserRecord) => {
    setCreateOpen(false);
    setActiveFormRole(buildInitialUserFormValues(user).role);
    setEditingUser(user);
  };
  const closeForm = () => {
    setCreateOpen(false);
    setEditingUser(null);
  };
  const handleRequestToggleStatus = (user: UserRecord) => {
    const initial = buildInitialUserFormValues(user);
    if (!initial.branchId) {
      toast({
        title: t('users.updateFailed'),
        description: t('users.validation.branchRequired'),
        variant: 'destructive',
      });
      openEditForm(user);
      return;
    }
    setStatusTarget(user);
  };
  const handleConfirmToggleStatus = async () => {
    if (!statusTarget) return;
    const initial = buildInitialUserFormValues(statusTarget);
    const nextStatus = isUserActiveStatus(statusTarget.status) ? 'Inactive' : 'Active';
    try {
      await update(statusTarget.id, {
        name: initial.name,
        email: initial.email,
        phone: initial.phone,
        role: initial.role,
        branchId: initial.branchId,
        status: nextStatus,
      });
      toast({
        title: nextStatus === 'Inactive' ? t('users.toast.disabledTitle') : t('users.toast.updatedTitle'),
        description: statusTarget.email,
      });
      setStatusTarget(null);
    } catch (cause) {
      toast({
        title: nextStatus === 'Inactive' ? t('users.toast.disableFailedTitle') : t('users.toast.updateFailedTitle'),
        description: cause instanceof Error ? cause.message : t('users.updateFailed'),
        variant: 'destructive',
      });
    }
  };

  const isLoadingPermissions = (
    isLoadingPermissionPolicies
    || (isFormViewOpen && activeRolePolicyQuery.isLoading)
    || (Boolean(editingUser?.id) && isFormViewOpen && activeUserPermissionQuery.isLoading)
  );
  const permissionsError = permissionPoliciesError ?? (
    activeUserPermissionQuery.error instanceof Error
      ? activeUserPermissionQuery.error.message
      : activeRolePolicyQuery.error instanceof Error
        ? activeRolePolicyQuery.error.message
        : null
  );

  const isSavingForm = isCreating || isUpdating || isMutatingPermissions;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5 pb-8">
      {isFormViewOpen ? (
        <div className="space-y-5">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight">
                {t(editingUser ? 'users.updateTitle' : 'users.createTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t(editingUser ? 'users.updateDescription' : 'users.createDescription')}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={closeForm}
              disabled={isSavingForm}
            >
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              सूचीमा फर्कनुहोस्
            </Button>
          </header>

          <Card className="overflow-hidden">
            <UserForm
              key={editingUser?.id ?? 'create-user'}
              user={editingUser ?? undefined}
              existingUsers={records}
              isSaving={isSavingForm}
              branches={branches}
              isLoadingBranches={isLoadingBranches}
              branchesError={branchesError}
              tenantId={tenantId}
              permissionCatalog={permissionCatalog.resources}
              permissionPolicies={mergedPermissionPolicies}
              userPermissionResolution={editingUser ? (activeUserPermissionQuery.data ?? null) : null}
              isLoadingPermissions={isLoadingPermissions}
              isResettingPermissions={isMutatingPermissions}
              permissionsError={permissionsError}
              canManagePermissions={canManagePermissions}
              onRoleChange={(nextRole) => setActiveFormRole(nextRole)}
              onResetPermissions={editingUser ? handleResetUserPermissions : undefined}
              onSubmit={handleCreate}
              onUpdate={handleUpdate}
              onCancel={closeForm}
            />
          </Card>
        </div>
      ) : (
        <>
          <header className="animate-dash-enter flex flex-col gap-3 rounded-2xl border border-border/80 bg-gradient-to-r from-card via-card to-primary/[0.03] p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">{t('users.title')}</h1>
                <p className="text-sm text-muted-foreground">{t('users.description')}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void handleRefresh()} disabled={isRefreshing}>
                <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {t('users.refresh')}
              </Button>
              <Can resource="UserResource" action="CREATE">
                <Button type="button" onClick={openCreateForm}>
                  <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t('users.new')}
                </Button>
              </Can>
            </div>
          </header>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatCard label={t('users.statsTotal')} value={stats.total} icon={Users} tone="bg-blue-50 text-blue-700 ring-blue-100" index={0} />
            <StatCard label={t('users.statsActive')} value={stats.active} icon={UserCheck} tone="bg-emerald-50 text-emerald-700 ring-emerald-100" index={1} />
            <StatCard label={t('users.statsInactive')} value={stats.inactive} icon={UserX} tone="bg-slate-100 text-slate-600 ring-slate-200" index={2} />
            <StatCard label={t('users.statsAdmins')} value={stats.admins} icon={ShieldCheck} tone="bg-amber-50 text-amber-700 ring-amber-100" index={3} />
            <StatCard label={t('users.statsManagers')} value={stats.standardUsers} icon={UserCog} tone="bg-sky-50 text-sky-700 ring-sky-100" index={4} />
          </div>

          {error && (
            <div className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between" role="alert">
              <p className="flex items-start gap-2 text-sm text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {error}
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={isRefreshing}>
                {t('users.retry')}
              </Button>
            </div>
          )}

          {branchesError && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
              {t('users.branchLoadFailed')} ({branchesError})
            </div>
          )}

          <div className="inline-flex rounded-lg border border-border/80 bg-muted/40 p-1" role="tablist" aria-label="प्रयोगकर्ता र लगइन लग ट्याब">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'users'}
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'users'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              प्रयोगकर्ता सूची ({toNepaliDigits(records.length)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'login-logs'}
              onClick={() => setActiveTab('login-logs')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'login-logs'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              लगइन लग ({toNepaliDigits(tenantLoginLogs.length)})
            </button>
          </div>

          {activeTab === 'users' && (
            <>
              <UserFilters
                search={search}
                role={role}
                roles={roles}
                status={status}
                branch={branch}
                branches={branches}
                shownCount={filteredUsers.length}
                totalCount={records.length}
                hasActiveFilters={hasActiveFilters}
                onSearchChange={handleSearchChange}
                onRoleChange={handleRoleChange}
                onStatusChange={handleStatusChange}
                onBranchChange={handleBranchChange}
                onClearFilters={handleClearFilters}
              />

              <Card className="space-y-4 p-4 sm:p-5">
                <div>
                  <h2 className="font-semibold">{t('users.title')}</h2>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {translate('users.resultsSummary', { shown: filteredUsers.length, total: records.length })}
                  </p>
                </div>
                <UsersTable
                  users={pageUsers}
                  isLoading={isLoading || isLoadingBranches}
                  isUpdating={isUpdating}
                  canEdit={canEditUsers}
                  canToggleStatus={canToggleUserStatus}
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSortChange={handleSortChange}
                  onView={setSelectedUser}
                  onEdit={openEditForm}
                  onToggleStatus={handleRequestToggleStatus}
                />
                <DataTablePagination
                  page={currentPage}
                  pageSize={pageSize}
                  total={sortedUsers.length}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                  labels={{ ariaLabel: 'प्रयोगकर्ता सूची पृष्ठहरू' }}
                />
              </Card>
            </>
          )}

          {activeTab === 'login-logs' && (
            <UserLoginLogsCard
              logs={tenantLoginLogs}
              users={usersWithBranch}
              tenantLabel={sanghBranch || tenantId}
              canReadAudit={canReadAudit}
              isLoading={isLoadingLoginLogs}
              isForbidden={isLoginLogsForbidden}
              error={loginLogsError}
            />
          )}
        </>
      )}

      <Dialog
        open={statusTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isUpdating) setStatusTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {isUserActiveStatus(statusTarget?.status) ? t('users.disableTitle') : t('users.updateTitle')}
            </DialogTitle>
            <DialogDescription>
              {statusTarget ? `${statusTarget.name || statusTarget.email} (${statusTarget.email})` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStatusTarget(null)} disabled={isUpdating}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant={isUserActiveStatus(statusTarget?.status) ? 'destructive' : 'default'}
              onClick={() => void handleConfirmToggleStatus()}
              loading={isUpdating}
              disabled={isUpdating}
            >
              {isUserActiveStatus(statusTarget?.status) ? t('users.disable') : t('users.active')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UserDetails
        user={resolvedSelectedUser}
        open={resolvedSelectedUser !== null}
        loginLogs={resolvedSelectedUser ? matchLoginLogsForUser(resolvedSelectedUser, tenantLoginLogs) : []}
        isLoadingLogs={isLoadingLoginLogs}
        canReadLogs={canReadAudit && !isLoginLogsForbidden}
        onOpenChange={(open) => {
          if (!open) setSelectedUser(null);
        }}
      />
    </section>
  );
}
