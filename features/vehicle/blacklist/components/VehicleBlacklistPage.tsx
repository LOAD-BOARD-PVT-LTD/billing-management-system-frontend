'use client';

import { useMemo, useState } from 'react';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { AlertCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import type { VehicleBlacklistCreateInput } from '@/features/vehicle/blacklist/components/VehicleBlacklistCreateForm';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { useVehicleBlacklist } from '@/features/vehicle/blacklist/hooks/useVehicleBlacklist';
import {
  filterBlacklistRecordsByMembership,
  isBillingMemberBlacklistRecord,
  type BlacklistMembershipFilter,
} from '@/features/vehicle/blacklist/utils/blacklist-history';
import { exportVehicleBlacklist } from '@/features/vehicle/blacklist/utils/vehicle-blacklist-export';
import { useTranslations } from '@/utils/translations';
import { VehicleBlacklistCreateForm } from './VehicleBlacklistCreateForm';
import { VehicleBlacklistDialogs } from './VehicleBlacklistDialogs';
import { VehicleBlacklistHeader } from './VehicleBlacklistHeader';
import { VehicleBlacklistSummary } from './VehicleBlacklistSummary';
import { VehicleBlacklistTable } from './VehicleBlacklistTable';
import { VehicleBlacklistToolbar } from './VehicleBlacklistToolbar';

const PAGE_SIZE_OPTIONS = [15, 25, 50, 100];

export function VehicleBlacklistPage() {
  const { t } = useTranslations();
  const { user } = useAuth();
  const { organization } = useOrganization();
  const { toast } = useToast();
  const { records, isLoading, isRefreshing, error, reload, createRecord, updateRecord, isSaving } = useVehicleBlacklist();
  const [search, setSearch] = useState('');
  const [membershipFilter, setMembershipFilter] = useState<BlacklistMembershipFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [detail, setDetail] = useState<VehicleBlacklistRecord | null>(null);
  const [removing, setRemoving] = useState<VehicleBlacklistRecord | null>(null);

  const activeRecords = useMemo(
    () => records.filter((record) => record.isBlacklisted),
    [records],
  );

  const membershipCounts = useMemo(() => {
    const member = activeRecords.filter(isBillingMemberBlacklistRecord).length;
    return {
      all: activeRecords.length,
      member,
      nonMember: activeRecords.length - member,
    };
  }, [activeRecords]);

  const filteredRecords = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return filterBlacklistRecordsByMembership(activeRecords, membershipFilter)
      .filter((record) => !normalizedSearch || [
        record.vehicleNumber,
        record.memberNumber ?? '',
        record.ownerName,
        record.phone,
        record.branch,
        record.blacklistedReason ?? '',
        record.blacklistRemovalReason ?? '',
        record.blacklistedBy ?? '',
        record.performedBy ?? '',
        record.blacklistSource ?? '',
        ...record.tags,
      ].join(' ').toLocaleLowerCase().includes(normalizedSearch))
      .sort((left, right) => (right.blacklistedAt ?? '').localeCompare(left.blacklistedAt ?? ''));
  }, [activeRecords, membershipFilter, search]);

  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRecords = filteredRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleCreate = async ({
    vehicle,
    blacklistedReason,
    tags,
  }: VehicleBlacklistCreateInput) => {
    await createRecord({
      vehicle,
      blacklistedReason,
      tags,
      at: new Date().toISOString(),
      performedBy: user?.email ?? null,
    });
    toast({ title: t('vehicleBlacklist.added') });
  };

  const handleRemove = async (record: VehicleBlacklistRecord, reason: string) => {
    await updateRecord({
      vehicleId: record.vehicleId,
      vehicleNumber: record.vehicleNumber,
      vehicleResourceId: record.vehicleResourceId || record.id,
      performedBy: user?.email ?? null,
      wasBlacklisted: record.isBlacklisted,
      expectedVersion: record.expectedVersion ?? null,
      metadata: {
        isBlacklisted: false,
        blacklistedReason: null,
        blacklistedAt: null,
        blacklistRemovalReason: reason,
        tags: record.tags,
      },
    });
    toast({ title: t('vehicleBlacklist.removed') });
    setRemoving(null);
  };

  return (
    <section className="space-y-5">
      <VehicleBlacklistHeader
        onAddClick={() => document.getElementById('vehicle-blacklist-create')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />

      <VehicleBlacklistCreateForm
        isSaving={isSaving}
        errorMessage={error}
        onSubmit={handleCreate}
      />

      <VehicleBlacklistSummary records={records} />

      <VehicleBlacklistToolbar
        search={search}
        canExport={filteredRecords.length > 0 && !isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => void reload()}
        onSearchChange={(value) => { setSearch(value); setPage(1); }}
        onExport={() => exportVehicleBlacklist(filteredRecords, organization.nameNepali)}
      />

      {error ? (
        <Card role="alert" className="border-destructive/30 bg-destructive/5 shadow-none hover:shadow-none">
          <CardContent className="flex items-start gap-2 p-4 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{error}</p>
          </CardContent>
        </Card>
      ) : null}

      <VehicleBlacklistTable
        records={pageRecords}
        isLoading={isLoading}
        membershipFilter={membershipFilter}
        membershipCounts={membershipCounts}
        onMembershipFilterChange={(filter) => {
          setMembershipFilter(filter);
          setPage(1);
        }}
        onView={setDetail}
        onRemove={(record) => setRemoving(record)}
      />

      <DataTablePagination
        page={currentPage}
        pageSize={pageSize}
        total={filteredRecords.length}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        labels={{
          ariaLabel: t('vehicleBlacklist.paginationLabel'),
        }}
      />

      <VehicleBlacklistDialogs
        detail={detail}
        removing={removing}
        isSaving={isSaving}
        onCloseDetail={() => setDetail(null)}
        onCloseRemove={() => setRemoving(null)}
        onConfirmRemove={handleRemove}
      />
    </section>
  );
}
