'use client';

import { useMemo } from 'react';
import { FilterX, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { ReceiptFilters as ReceiptFiltersState, ReceiptRecord } from '@/features/receipts/model/receipt';
import {
  buildReceiptFilterOptions,
  formatReceiptBranchOptionLabel,
  type ReceiptServerFilterOptions,
} from '@/features/receipts/utils/receipt-filter-options';

function toLocalDateValue(date: Date | undefined) {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fromLocalDateValue(value: string) {
  if (!value) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

interface ReceiptFiltersProps {
  records: ReceiptRecord[];
  branches?: readonly (Pick<BranchRecord, 'name'> & { id?: string; status?: BranchRecord['status'] })[];
  users?: readonly (Pick<UserRecord, 'name' | 'email'> & { branchId?: string | null; branchName?: string | null })[];
  serverFilterOptions?: ReceiptServerFilterOptions;
  filters: ReceiptFiltersState;
  showBranchFilter?: boolean;
  showUserFilter?: boolean;
  onUpdate: <K extends keyof ReceiptFiltersState>(key: K, value: ReceiptFiltersState[K]) => void;
  onSearchCommit?: () => void;
  onClear: () => void;
  isFiltered: boolean;
}

export function ReceiptFilters({
  records,
  branches = [],
  users = [],
  serverFilterOptions,
  filters,
  showBranchFilter = true,
  showUserFilter = true,
  onUpdate,
  onSearchCommit,
  onClear,
  isFiltered,
}: ReceiptFiltersProps) {
  const { branches: branchOptions, users: userOptions } = useMemo(
    () => buildReceiptFilterOptions(records, branches, users, filters.branch, serverFilterOptions),
    [branches, filters.branch, records, serverFilterOptions, users],
  );

  return (
    <section aria-label="रसिद खोज तथा फिल्टर" className="rounded-lg border border-border/80 bg-card p-3 shadow-sm">
      <div className="flex flex-wrap items-end gap-2 lg:flex-nowrap">
        <div className="min-w-[12rem] flex-[1.6_1_0%] space-y-1 lg:min-w-0">
          <label htmlFor="receipt-search" className="block truncate text-xs font-medium leading-tight">खोज</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="receipt-search"
              type="search"
              value={filters.search}
              onChange={(event) => onUpdate('search', event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onSearchCommit?.();
                }
              }}
              placeholder="रसिद नं. / सवारी नं. / धनी-संचालक नाम / फोन..."
              className="h-9 pl-9 text-xs"
            />
          </div>
        </div>
        <div className="min-w-[8.5rem] flex-[1_1_0%] space-y-1 lg:min-w-0">
          <label htmlFor="receipt-date-from" className="block truncate text-xs font-medium leading-tight">भु. मिति (बाट)</label>
          <NepaliDatePicker
            id="receipt-date-from"
            className="h-9 px-2.5 text-xs"
            value={fromLocalDateValue(filters.dateFrom)}
            onChange={(date) => onUpdate('dateFrom', toLocalDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>
        <div className="min-w-[8.5rem] flex-[1_1_0%] space-y-1 lg:min-w-0">
          <label htmlFor="receipt-date-to" className="block truncate text-xs font-medium leading-tight">भु. मिति (सम्म)</label>
          <NepaliDatePicker
            id="receipt-date-to"
            className="h-9 px-2.5 text-xs"
            value={fromLocalDateValue(filters.dateTo)}
            onChange={(date) => onUpdate('dateTo', toLocalDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>
        {showBranchFilter ? (
          <div className="min-w-[8rem] flex-[0.95_1_0%] space-y-1 lg:min-w-0">
            <label htmlFor="receipt-branch" className="block truncate text-xs font-medium leading-tight">शाखा</label>
            <Select value={filters.branch} onValueChange={(value) => onUpdate('branch', value)}>
              <SelectTrigger id="receipt-branch" className="h-9 px-2.5 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">सबै शाखा</SelectItem>
                {branchOptions.map((branch) => <SelectItem key={branch} value={branch}>{formatReceiptBranchOptionLabel(branch, branches)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {showUserFilter ? (
          <div className="min-w-[8rem] flex-[0.95_1_0%] space-y-1 lg:min-w-0">
            <label htmlFor="receipt-user" className="block truncate text-xs font-medium leading-tight">प्रयोगकर्ता</label>
            <Select value={filters.user} onValueChange={(value) => onUpdate('user', value)}>
              <SelectTrigger id="receipt-user" className="h-9 px-2.5 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">सबै प्रयोगकर्ता</SelectItem>
                {userOptions.map((user) => <SelectItem key={user} value={user}>{user}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="min-w-[7rem] flex-[0.8_1_0%] space-y-1 lg:min-w-0">
          <label htmlFor="receipt-status" className="block truncate text-xs font-medium leading-tight">स्थिति</label>
          <Select value={filters.status} onValueChange={(value) => onUpdate('status', value)}>
            <SelectTrigger id="receipt-status" className="h-9 px-2.5 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">सबै स्थिति</SelectItem>
              <SelectItem value="PAID">भुक्तानी</SelectItem>
              <SelectItem value="PENDING">बाँकी</SelectItem>
              <SelectItem value="CANCELLED">रद्द</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!isFiltered}
            onClick={onClear}
            className="h-9 gap-1.5 whitespace-nowrap px-2.5 text-xs text-muted-foreground"
          >
            <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
            फिल्टर हटाउनुहोस्
          </Button>
        </div>
      </div>
    </section>
  );
}