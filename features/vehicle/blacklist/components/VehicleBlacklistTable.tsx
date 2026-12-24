'use client';

import { Eye, ShieldOff } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import {
  formatBlacklistBsDate,
  isBillingMemberBlacklistRecord,
  type BlacklistMembershipFilter,
} from '@/features/vehicle/blacklist/utils/blacklist-history';
import { useTranslations } from '@/utils/translations';
import { toNepaliDigits } from '@/utils/numbers';

type VehicleBlacklistTableProps = {
  records: VehicleBlacklistRecord[];
  isLoading: boolean;
  membershipFilter: BlacklistMembershipFilter;
  membershipCounts: {
    all: number;
    member: number;
    nonMember: number;
  };
  onMembershipFilterChange: (filter: BlacklistMembershipFilter) => void;
  onView: (record: VehicleBlacklistRecord) => void;
  onRemove: (record: VehicleBlacklistRecord) => void;
};

export function VehicleBlacklistTable({
  records,
  isLoading,
  membershipFilter,
  membershipCounts,
  onMembershipFilterChange,
  onView,
  onRemove,
}: VehicleBlacklistTableProps) {
  const { t } = useTranslations();

  const filterOptions: Array<{
    value: BlacklistMembershipFilter;
    label: string;
    count: number;
  }> = [
    { value: 'all', label: 'सबै', count: membershipCounts.all },
    { value: 'member', label: 'सदस्य कालोसूची', count: membershipCounts.member },
    { value: 'non-member', label: 'गैर-सदस्य कालोसूची', count: membershipCounts.nonMember },
  ];

  const columns: DataTableColumn<VehicleBlacklistRecord>[] = [
    {
      id: 'vehicleNumber',
      header: 'सवारी नं.',
      cell: (record) => <span className="font-semibold">{record.vehicleNumber || '—'}</span>,
      headerClassName: 'min-w-36',
    },
    {
      id: 'owner',
      header: 'धनीको नाम',
      cell: (record) => (
        <div className="min-w-36">
          <p>{record.ownerName || '—'}</p>
          <p className="text-xs text-muted-foreground">{record.phone || '—'}</p>
        </div>
      ),
      headerClassName: 'min-w-40',
    },
    {
      id: 'vehicleType',
      header: 'सवारी प्रकार',
      cell: (record) => record.vehicleType || '—',
      headerClassName: 'min-w-40',
    },
    {
      id: 'branch',
      header: t('vehicleBlacklist.branchLabel'),
      cell: (record) => record.branch || '—',
      headerClassName: 'min-w-32',
    },
    {
      id: 'membership',
      header: 'Billing सदस्यता सम्बन्ध',
      cell: (record) => {
        const isMember = isBillingMemberBlacklistRecord(record);
        return (
          <div className="space-y-0.5">
            <Badge variant={isMember ? 'secondary' : 'outline'} className="whitespace-nowrap">
              {isMember
                ? t('vehicleBlacklist.membershipBillingMember')
                : t('vehicleBlacklist.membershipNoBilling')}
            </Badge>
            {isMember && record.memberNumber ? (
              <p className="text-[11px] text-muted-foreground">{record.memberNumber}</p>
            ) : null}
          </div>
        );
      },
      headerClassName: 'min-w-48',
    },
    {
      id: 'status',
      header: 'स्थिति',
      cell: (record) => (
        <Badge variant={record.isBlacklisted ? 'destructive' : 'secondary'}>
          {record.isBlacklisted
            ? t('vehicleBlacklist.blacklistedStatus')
            : t('vehicleBlacklist.removedStatus')}
        </Badge>
      ),
      headerClassName: 'min-w-28',
    },
    {
      id: 'updatedAt',
      header: t('vehicleBlacklist.updatedLabel'),
      cell: (record) => formatBlacklistBsDate(record.blacklistedAt),
      headerClassName: 'min-w-36',
    },
    {
      id: 'performedBy',
      header: t('vehicleBlacklist.performedByLabel'),
      cell: (record) => {
        const actor = record.blacklistedBy || record.performedBy;
        return actor ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="max-w-48 truncate" tabIndex={0}>{actor}</span>
            </TooltipTrigger>
            <TooltipContent side="top">{actor}</TooltipContent>
          </Tooltip>
        ) : <span className="text-muted-foreground">—</span>;
      },
      headerClassName: 'min-w-44',
    },
    {
      id: 'reason',
      header: t('vehicleBlacklist.reasonLabel'),
      cell: (record) => (
        <div className="min-w-40 max-w-64 space-y-0.5">
          <p className="line-clamp-2">{record.blacklistedReason || '—'}</p>
          {record.blacklistRemovalReason ? (
            <p className="line-clamp-2 text-xs text-muted-foreground">
              हटाइएको कारण: {record.blacklistRemovalReason}
            </p>
          ) : null}
        </div>
      ),
      headerClassName: 'min-w-44',
    },
    {
      id: 'actions',
      header: 'कार्य',
      cell: (record) => (
        <TooltipProvider delayDuration={200}>
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <TableActionIconButton aria-label={t('vehicleBlacklist.viewAction')} onClick={() => onView(record)}>
                  <Eye className="size-4" aria-hidden="true" />
                </TableActionIconButton>
              </TooltipTrigger>
              <TooltipContent side="top">{t('vehicleBlacklist.viewAction')}</TooltipContent>
            </Tooltip>
            {record.isBlacklisted ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <TableActionIconButton
                    tone="destructive"
                    aria-label={t('vehicleBlacklist.removeAction')}
                    onClick={() => onRemove(record)}
                  >
                    <ShieldOff className="size-4" aria-hidden="true" />
                  </TableActionIconButton>
                </TooltipTrigger>
                <TooltipContent side="top">{t('vehicleBlacklist.removeAction')}</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </TooltipProvider>
      ),
      headerClassName: 'min-w-28',
    },
  ];

  return (
    <Card className="overflow-hidden rounded-xl shadow-sm hover:shadow-sm">
      <CardHeader className="flex flex-col gap-3 border-b bg-muted/40 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <CardTitle className="text-base">{t('vehicleBlacklist.listTitle')}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {t('vehicleBlacklist.listDescription', { count: toNepaliDigits(records.length) })}
          </p>
        </div>
        <div
          role="group"
          aria-label="कालोसूची सदस्यता फिल्टर"
          className="inline-flex flex-wrap items-center gap-1.5"
        >
          {filterOptions.map((option) => {
            const active = membershipFilter === option.value;
            return (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                aria-pressed={active}
                onClick={() => onMembershipFilterChange(option.value)}
                className="h-8 gap-1.5 px-3 text-xs"
              >
                <span>{option.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
                    active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {toNepaliDigits(option.count)}
                </span>
              </Button>
            );
          })}
        </div>
      </CardHeader>
      <CardContent className="p-3">
        <DataTable
          columns={columns}
          data={records}
          getRowId={(record) => record.id}
          isLoading={isLoading}
          loadingLabel={t('vehicleBlacklist.loading')}
          ariaLabel={t('vehicleBlacklist.listTitle')}
          emptyState={{ title: t('vehicleBlacklist.emptyState') }}
        />
      </CardContent>
    </Card>
  );
}
