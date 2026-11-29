'use client';

import { Filter, FilterX, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserStatusFilter } from '../utils/user-management';
import { useTranslations } from '@/utils/translations';

export function UserFilters({
  search,
  role,
  roles,
  status,
  branch,
  branches,
  shownCount,
  totalCount,
  hasActiveFilters,
  onSearchChange,
  onRoleChange,
  onStatusChange,
  onBranchChange,
  onClearFilters,
}: {
  search: string;
  role: string;
  roles: string[];
  status: UserStatusFilter;
  branch: string;
  branches: readonly Pick<BranchRecord, 'id' | 'name'>[];
  shownCount: number;
  totalCount: number;
  hasActiveFilters: boolean;
  onSearchChange: (value: string) => void;
  onRoleChange: (value: string) => void;
  onStatusChange: (value: UserStatusFilter) => void;
  onBranchChange: (value: string) => void;
  onClearFilters: () => void;
}) {
  const { t } = useTranslations();

  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm font-semibold">{t('users.filtersTitle')}</h2>
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {t('users.resultsSummary', { shown: shownCount, total: totalCount })}
          </p>
        </div>
        {hasActiveFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearFilters}
            className="gap-1.5 text-muted-foreground"
          >
            <FilterX className="h-4 w-4" aria-hidden="true" />
            {t('users.clearFilters')}
          </Button>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">{t('users.searchHint')}</p>

      <div className="grid gap-3 md:grid-cols-[minmax(16rem,2fr)_minmax(10rem,1fr)_minmax(10rem,1fr)]">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('users.searchPlaceholder')}
            aria-label={t('users.searchPlaceholder')}
            className={`pl-9 ${search ? 'pr-9' : ''}`}
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t('users.clearFilters')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <Select value={role} onValueChange={onRoleChange}>
          <SelectTrigger aria-label={t('users.fields.role')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('users.filterAllRoles')}</SelectItem>
            {roles.map((value) => (
              <SelectItem key={value} value={value}>{value}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={status} onValueChange={(value) => onStatusChange(value as UserStatusFilter)}>
          <SelectTrigger aria-label={t('users.table.status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('users.filterAllStatus')}</SelectItem>
            <SelectItem value="active">{t('users.active')}</SelectItem>
            <SelectItem value="inactive">{t('users.inactive')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div>
        <Select value={branch} onValueChange={onBranchChange}>
          <SelectTrigger className="w-full sm:w-56" aria-label={t('users.fields.branch')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('users.filterAllBranches')}</SelectItem>
            {branches.map((item) => (
              <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );
}
