'use client';

import { Pencil, UserCheck, UserX } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DataTableColumnHeader, type SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { UserStatusBadge } from './UserStatusBadge';
import type { UserRecord } from '../types/user.types';
import { formatLastLogin, isUserActiveStatus, type UserSortKey } from '../utils/user-management';
import { t } from '@/utils/translations';

export function UsersTable({
  users,
  isLoading,
  isUpdating = false,
  canEdit = true,
  canToggleStatus = true,
  sortKey,
  sortDirection,
  onSortChange,
  onView,
  onEdit,
  onToggleStatus,
}: {
  users: UserRecord[];
  isLoading: boolean;
  isUpdating?: boolean;
  canEdit?: boolean;
  canToggleStatus?: boolean;
  sortKey: UserSortKey;
  sortDirection: SortDirection;
  onSortChange: (key: UserSortKey, direction: SortDirection) => void;
  onView: (user: UserRecord) => void;
  onEdit: (user: UserRecord) => void;
  onToggleStatus: (user: UserRecord) => void;
}) {
  const sortDirectionFor = (key: UserSortKey): SortDirection => (sortKey === key ? sortDirection : null);

  const columns: DataTableColumn<UserRecord>[] = [
    {
      id: 'name',
      header: (
        <DataTableColumnHeader
          label={t('users.table.name')}
          sortDirection={sortDirectionFor('name')}
          onSortChange={(dir) => onSortChange('name', dir)}
        />
      ),
      cell: (user) => (
        <button
          type="button"
          onClick={() => onView(user)}
          className="rounded text-left font-medium hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {user.name || '—'}
        </button>
      ),
    },
    {
      id: 'email',
      header: (
        <DataTableColumnHeader
          label={t('users.table.email')}
          sortDirection={sortDirectionFor('email')}
          onSortChange={(dir) => onSortChange('email', dir)}
        />
      ),
      cell: (user) => <span className="break-all font-medium">{user.email}</span>,
    },
    {
      id: 'branch',
      header: (
        <DataTableColumnHeader
          label={t('users.table.branch')}
          sortDirection={sortDirectionFor('branch')}
          onSortChange={(dir) => onSortChange('branch', dir)}
        />
      ),
      cell: (user) => (
        <span className="font-medium">
          {user.branchName || (user.branchId ? `ID: ${user.branchId}` : '—')}
        </span>
      ),
    },
    {
      id: 'role',
      header: (
        <DataTableColumnHeader
          label="ROLE"
          sortDirection={sortDirectionFor('role')}
          onSortChange={(dir) => onSortChange('role', dir)}
        />
      ),
      cell: (user) => (
        <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
          {user.role}
        </span>
      ),
    },
    {
      id: 'status',
      header: (
        <DataTableColumnHeader
          label={t('users.table.status')}
          sortDirection={sortDirectionFor('status')}
          onSortChange={(dir) => onSortChange('status', dir)}
        />
      ),
      cell: (user) => <UserStatusBadge status={user.status} />,
    },
    {
      id: 'lastLogin',
      header: (
        <DataTableColumnHeader
          label={t('users.table.lastLogin')}
          sortDirection={sortDirectionFor('lastLogin')}
          onSortChange={(dir) => onSortChange('lastLogin', dir)}
        />
      ),
      cell: (user) => (
        <button
          type="button"
          onClick={() => onView(user)}
          className="whitespace-nowrap rounded text-left text-sm text-muted-foreground transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {formatLastLogin(user.lastLoginAt, t('users.neverLoggedIn'))}
        </button>
      ),
    },
    {
      id: 'actions',
      header: <span className="block text-right font-semibold text-muted-foreground">{t('users.table.actions')}</span>,
      headerClassName: 'w-24 text-right',
      cell: (user) => {
        const isActive = isUserActiveStatus(user.status);
        return (
          <div className="flex justify-end gap-1">
            {canEdit ? (
              <TableActionIconButton
                aria-label={`${t('users.edit')}: ${user.email}`}
                title={t('users.edit')}
                onClick={() => onEdit(user)}
                disabled={isUpdating}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </TableActionIconButton>
            ) : null}
            {canToggleStatus ? (
              <TableActionIconButton
                aria-label={`${isActive ? t('users.disable') : t('users.active')}: ${user.email}`}
                title={isActive ? t('users.disable') : t('users.active')}
                onClick={() => onToggleStatus(user)}
                disabled={isUpdating}
                className={isActive
                  ? 'text-destructive hover:bg-destructive/10 hover:text-destructive'
                  : 'text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800'}
              >
                {isActive
                  ? <UserX className="h-4 w-4" aria-hidden="true" />
                  : <UserCheck className="h-4 w-4" aria-hidden="true" />}
              </TableActionIconButton>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={users}
      getRowId={(user) => user.id}
      isLoading={isLoading}
      loadingLabel={t('system.loading')}
      ariaLabel={t('users.title')}
      emptyState={{
        title: t('users.none'),
        description: t('users.noResultsWithFilters'),
      }}
    />
  );
}
