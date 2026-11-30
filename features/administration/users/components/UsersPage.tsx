'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';
import type { SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { DataTablePagination } from '@/components/data-tables/DataTablePagination';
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
import { Can, useCan } from '@/features/permissions';
import { useUsers } from '../hooks/useUsers';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import type { UserFields, UserRecord } from '../types/user.types';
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
import { UsersTable } from './UsersTable';
import { t, useTranslations } from '@/utils/translations';

const DEFAULT_PAGE_SIZE = 10;

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-foreground">{value}</p>
    </Card>
  );
}

export function UsersPage() {
  const { t: translate } = useTranslations();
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
  } = useUsers();
  const canEditUsers = useCan('UserResource', 'UPDATE');
  const canToggleUserStatus = useCan('UserResource', 'UPDATE');
  const {
    records: branches,
    isLoading: isLoadingBranches,
    isFetching: isFetchingBranches,
    loadError: branchesError,
    reload: reloadBranches,
  } = useBranches();
  const { toast } = useToast();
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
  const [statusTarget, setStatusTarget] = useState<UserRecord | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const usersWithBranch = useMemo(() => records.map((user) => {
    const assignedBranch = user.branchId
      ? branches.find((item) => String(item.id) === String(user.branchId))
      : undefined;
    return { ...user, branchName: assignedBranch?.name ?? null };
  }), [branches, records]);

  const stats = useMemo(() => computeUserStats(usersWithBranch), [usersWithBranch]);

  const roles = useMemo(
    () => Array.from(new Set(usersWithBranch.map((user) => user.role))).sort((a, b) => a.localeCompare(b)),
    [usersWithBranch],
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
  const isRefreshing = isManualRefreshing || isFetchingUsers || isFetchingBranches;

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
      const [usersResult, branchesResult] = await Promise.all([reload(), reloadBranches()]);
      if (usersResult.error || branchesResult.error) {
        const cause = usersResult.error ?? branchesResult.error;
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

  const handleCreate = async (fields: UserFields) => {
    await create(fields);
    setCreateOpen(false);
    toast({ title: t('users.toast.createdTitle'), description: fields.email });
  };
  const handleUpdate = async (fields: Parameters<typeof update>[1]) => {
    if (!editingUser) throw new Error(t('users.updateFailed'));
    await update(editingUser.id, fields);
    setEditingUser(null);
    toast({ title: t('users.toast.updatedTitle'), description: fields.email });
  };
  const openCreateForm = () => {
    setEditingUser(null);
    setCreateOpen(true);
  };
  const openEditForm = (user: UserRecord) => {
    setCreateOpen(false);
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

  const formDialogOpen = createOpen || editingUser !== null;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5 pb-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('users.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('users.description')}</p>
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label={t('users.statsTotal')} value={stats.total} />
        <StatCard label={t('users.statsActive')} value={stats.active} />
        <StatCard label={t('users.statsInactive')} value={stats.inactive} />
        <StatCard label={t('users.statsAdmins')} value={stats.admins} />
        <StatCard label={t('users.statsManagers')} value={stats.standardUsers} />
        <StatCard label={stats.thirdRoleLabel} value={stats.thirdRoleCount} />
      </div>

      <Dialog
        open={formDialogOpen}
        onOpenChange={(open) => {
          if (!open && !isCreating && !isUpdating) closeForm();
        }}
      >
        <DialogContent className="flex max-h-[min(88vh,calc(100dvh-2rem))] max-w-2xl flex-col overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-4 text-left">
            <DialogTitle>{t(editingUser ? 'users.updateTitle' : 'users.createTitle')}</DialogTitle>
            <DialogDescription>
              {t(editingUser ? 'users.updateDescription' : 'users.createDescription')}
            </DialogDescription>
          </DialogHeader>
          <UserForm
            key={`${editingUser?.id ?? 'create-user'}-${formDialogOpen ? 'open' : 'closed'}`}
            user={editingUser ?? undefined}
            isSaving={isCreating || isUpdating}
            branches={branches}
            isLoadingBranches={isLoadingBranches}
            branchesError={branchesError}
            onSubmit={handleCreate}
            onUpdate={handleUpdate}
            onCancel={closeForm}
          />
        </DialogContent>
      </Dialog>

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

      <UserDetails
        user={selectedUser}
        open={selectedUser !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedUser(null);
        }}
      />
    </section>
  );
}
