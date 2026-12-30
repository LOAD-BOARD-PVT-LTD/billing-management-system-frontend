'use client';

import { useMemo } from 'react';
import { Eye, Flag, Shield, ShieldOff, X } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  formatVehicleTagLabel,
  type VehicleEditableTags,
  type VehicleManagementTag,
} from '@/features/billing/api/vehicle-resource.api';
import { MemberRowTagPopover } from '@/features/members/components/MemberRowTagPopover';
import type { MemberListRecord } from '@/features/members/model/member';
import { MemberStatusBadge } from '@/features/members/components/MemberStatusBadge';
import type { MemberColumnId } from '@/features/members/utils/member-table-columns';
import { formatDocumentNepaliDate } from '@/shared/document-generation/utils/format-date';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';

type MembersTableProps = {
  records: MemberListRecord[];
  isLoading: boolean;
  isSaving: boolean;
  displacedTaggingEnabled: boolean;
  error: string | null;
  page: number;
  pageSize: number;
  total: number;
  visibleColumns: MemberColumnId[];
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  onView: (record: MemberListRecord) => void;
  onTagDisplaced: (record: MemberListRecord) => void;
  onRemoveDisplaced: (record: MemberListRecord) => void;
  onTagBlacklist: (record: MemberListRecord) => void;
  onRemoveBlacklist?: (record: MemberListRecord) => void;
  onLoadTags?: (record: MemberListRecord) => Promise<VehicleEditableTags>;
  onSaveTags?: (
    record: MemberListRecord,
    next: { managementTags: VehicleManagementTag[]; customTags: string[] },
  ) => Promise<VehicleEditableTags>;
  onQuickRemoveTag?: (record: MemberListRecord, tagToRemove: string) => Promise<void>;
  onOpenBlacklist: () => void;
  onRetry: () => void;
};

export function MembersTable({
  records,
  isLoading,
  isSaving,
  error,
  page,
  pageSize,
  total,
  visibleColumns,
  onPageChange,
  onPageSizeChange,
  displacedTaggingEnabled,
  onView,
  onTagDisplaced,
  onRemoveDisplaced,
  onTagBlacklist,
  onRemoveBlacklist,
  onLoadTags,
  onSaveTags,
  onQuickRemoveTag,
  onOpenBlacklist,
  onRetry,
}: MembersTableProps) {
  const actionsColumn = useMemo<DataTableColumn<MemberListRecord>>(() => ({
    id: 'actions',
    header: 'कार्य',
    headerClassName: 'min-w-36',
    cell: (record) => (
      <TooltipProvider delayDuration={200}>
        <div className="flex items-center gap-1">
          <ActionTooltipButton
            label="सदस्य विवरण हेर्नुहोस्"
            onClick={() => onView(record)}
          >
            <Eye className="size-4" aria-hidden="true" />
          </ActionTooltipButton>
          <MemberRowTagPopover
            record={record}
            displacedTaggingEnabled={displacedTaggingEnabled}
            isSaving={isSaving}
            onLoadTags={onLoadTags}
            onSaveTags={onSaveTags}
            onTagDisplaced={onTagDisplaced}
            onRemoveDisplaced={onRemoveDisplaced}
            onTagBlacklist={onTagBlacklist}
            onRemoveBlacklist={onRemoveBlacklist}
            onOpenBlacklist={onOpenBlacklist}
          />
          {displacedTaggingEnabled ? (
            <ActionTooltipButton
              label={record.isDisplaced ? 'विस्थापित ट्याग हटाउनुहोस्' : 'विस्थापित सदस्यको रूपमा चिन्ह लगाउनुहोस्'}
              className={record.isDisplaced
                ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 hover:text-amber-800'
                : undefined}
              onClick={() => record.isDisplaced ? onRemoveDisplaced(record) : onTagDisplaced(record)}
              disabled={isSaving}
            >
              <Flag className={`size-4 ${record.isDisplaced ? 'fill-current' : ''}`} aria-hidden="true" />
            </ActionTooltipButton>
          ) : null}
          <ActionTooltipButton
            label={record.isBlacklisted
              ? (onRemoveBlacklist ? 'कालोसूची हटाउनुहोस्' : 'कालोसूची व्यवस्थापन हेर्नुहोस्')
              : 'सवारीलाई कालोसूचीमा राख्नुहोस्'}
            onClick={() => {
              if (record.isBlacklisted) {
                if (onRemoveBlacklist) {
                  onRemoveBlacklist(record);
                } else {
                  onOpenBlacklist();
                }
              } else {
                onTagBlacklist(record);
              }
            }}
            disabled={isSaving}
          >
            {record.isBlacklisted
              ? <Shield className="size-4 fill-current" aria-hidden="true" />
              : <ShieldOff className="size-4" aria-hidden="true" />}
          </ActionTooltipButton>
        </div>
      </TooltipProvider>
    ),
  }), [
    displacedTaggingEnabled,
    isSaving,
    onLoadTags,
    onOpenBlacklist,
    onRemoveBlacklist,
    onRemoveDisplaced,
    onSaveTags,
    onTagBlacklist,
    onTagDisplaced,
    onView,
  ]);

  const allColumns = useMemo<Record<MemberColumnId, DataTableColumn<MemberListRecord>>>(() => ({
    vehicleId: {
      id: 'vehicleId',
      header: 'सदस्य नं.',
      headerClassName: 'min-w-32',
      cell: (record) => <span className="font-semibold">{record.memberNumber}</span>,
    },
    member: {
      id: 'member',
      header: 'नाम',
      headerClassName: 'min-w-44',
      cellClassName: 'max-w-56',
      cell: (record) => {
        const primaryOwner = record.sawariDhaniName || record.ownerName;
        const distinctSanchalak = record.sanchalakName
          && (record.ownerCount > 1 || record.sanchalakName.trim() !== primaryOwner.trim())
          ? record.sanchalakName
          : '';
        const ownerLines = getMemberOwnerDisplayLines(primaryOwner, distinctSanchalak);
        const distinctPaperOwner = record.paperOwnerName
          && record.paperOwnerName.trim() !== primaryOwner.trim()
          && record.paperOwnerName.trim() !== distinctSanchalak.trim()
          ? record.paperOwnerName.trim()
          : '';
        return (
          <div className="max-w-56 space-y-0.5">
            {ownerLines.map((line) => (
              <p key={`${line.label}-${line.name}`} className="whitespace-normal text-xs">
                {line.label ? <span className="text-muted-foreground">{line.label}</span> : null}
                {line.label ? ' ' : ''}<span className="break-words font-medium [overflow-wrap:anywhere]">{line.name}{line.suffix}</span>
              </p>
            ))}
            {distinctPaperOwner ? (
              <p className="whitespace-normal text-[11px] text-muted-foreground">
                कागजी धनी: <span className="break-words font-medium text-foreground [overflow-wrap:anywhere]">{distinctPaperOwner}</span>
              </p>
            ) : null}
          </div>
        );
      },
    },
    vehicle: {
      id: 'vehicle',
      header: 'सवारी नं.',
      headerClassName: 'min-w-40',
      cell: (record) => (
        <div>
          <p className="font-semibold">{record.vehicleNumber || '—'}</p>
          <p className="text-xs text-muted-foreground">{record.tqmsVehicleType || '—'}</p>
        </div>
      ),
    },
    vehicleType: {
      id: 'vehicleType',
      header: 'सवारी प्रकार',
      headerClassName: 'min-w-32',
      cell: (record) => record.vehicleType || 'म्याप गरिएको प्रकार छैन',
    },
    status: {
      id: 'status',
      header: 'स्थिति',
      cell: (record) => (
        <MemberStatusBadge
          status={record.status}
          billingStatus={record.billingStatus}
          isDisplaced={record.isDisplaced}
          isBlacklisted={record.isBlacklisted}
        />
      ),
    },
    tags: {
      id: 'tags',
      header: 'ट्याग',
      headerClassName: 'min-w-36',
      cell: (record) => {
        const tags = record.tags ?? [];
        if (tags.length === 0) {
          return <span className="text-xs text-muted-foreground">—</span>;
        }
        return (
          <div className="flex max-w-52 flex-wrap gap-1">
            {tags.map((tag) => {
              const label = formatVehicleTagLabel(tag);
              return (
                <Badge key={tag} variant="outline" className="gap-1 bg-muted/40 text-[11px] font-normal">
                  <span className="max-w-32 truncate" title={label}>{label}</span>
                  {onQuickRemoveTag ? (
                    <button
                      type="button"
                      aria-label={`${label} ट्याग हटाउनुहोस्`}
                      disabled={isSaving}
                      onClick={() => void onQuickRemoveTag(record, tag)}
                      className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </Badge>
              );
            })}
          </div>
        );
      },
    },
    lastPayment: {
      id: 'lastPayment',
      header: 'समाप्ति मिति',
      headerClassName: 'min-w-44',
      cell: (record) => {
        const fiscalLabel = formatFiscalYearForDisplay(record.fiscalYearName || record.fiscalYear);
        const formattedBillingDate = record.billingDate
          ? toNepaliDigits(formatDocumentNepaliDate(record.billingDate).replaceAll('/', '-'))
          : '';
        const formattedPeriodStart = record.periodStart
          ? toNepaliDigits(formatDocumentNepaliDate(record.periodStart).replaceAll('/', '-'))
          : '';
        const hasReceiptDetails = Boolean(
          record.billNumber || formattedBillingDate || formattedPeriodStart || record.billIssuer,
        );
        return (
          <div className="space-y-0.5">
            <p className="font-medium">{formatExpiryMonthYear(record.expiryDate)}</p>
            <p className="text-xs text-muted-foreground">
              {record.expiryDate
                ? toNepaliDigits(formatDocumentNepaliDate(record.expiryDate).replaceAll('/', '-'))
                : '—'}
            </p>
            <p className="text-xs text-muted-foreground">{fiscalLabel || '—'}</p>
            {hasReceiptDetails ? (
              <div className="mt-1 space-y-0.5 border-t border-border/60 pt-1 text-[11px] text-muted-foreground">
                {record.billNumber ? <p>बिल नं.: <span className="font-medium text-foreground">{record.billNumber}</span></p> : null}
                {formattedBillingDate ? <p>मिति: {formattedBillingDate}</p> : null}
                {formattedPeriodStart ? <p>देखि: {formattedPeriodStart}</p> : null}
                {record.billIssuer ? <p>जारी गर्ने: {record.billIssuer}</p> : null}
              </div>
            ) : null}
          </div>
        );
      },
    },
    phone: {
      id: 'phone',
      header: 'फोन नं.',
      headerClassName: 'min-w-32',
      cell: (record) => record.phone || '—',
    },
    email: {
      id: 'email',
      header: 'इमेल',
      headerClassName: 'min-w-40',
      cell: (record) => record.email || '—',
    },
    address: {
      id: 'address',
      header: 'ठेगाना',
      headerClassName: 'min-w-40',
      cell: (record) => record.address || '—',
    },
    branchName: {
      id: 'branchName',
      header: 'शाखा',
      headerClassName: 'min-w-32',
      cell: (record) => record.branchName || '—',
    },
    registrationDate: {
      id: 'registrationDate',
      header: 'दर्ता मिति',
      headerClassName: 'min-w-32',
      cell: (record) => (
        record.registrationDate
          ? toNepaliDigits(formatDocumentNepaliDate(record.registrationDate).replaceAll('/', '-'))
          : '—'
      ),
    },
    actions: actionsColumn,
  }), [actionsColumn, isSaving, onQuickRemoveTag]);

  const columns = useMemo(
    () => visibleColumns.map((id) => allColumns[id]).filter(Boolean),
    [allColumns, visibleColumns],
  );

  return (
    <CardContent className="p-3">
      {error ? (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>फेरि प्रयास गर्नुहोस्</Button>
        </div>
      ) : null}
      <DataTable
        columns={columns}
        data={records}
        getRowId={(record) => record.vehicleId}
        isLoading={isLoading}
        loadingLabel="सदस्य सूची लोड हुँदैछ..."
        ariaLabel="सदस्य सूची"
        emptyState={{ title: 'कुनै सदस्य भेटिएन' }}
      />
      <DataTablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        labels={{
          ariaLabel: 'सदस्य सूची पृष्ठ नेभिगेसन',
        }}
        className="mt-3"
      />
    </CardContent>
  );
}

function ActionTooltipButton({
  label,
  className,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  className?: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <TableActionIconButton
            aria-label={label}
            title={label}
            className={className}
            onClick={onClick}
            disabled={disabled}
          >
            {children}
          </TableActionIconButton>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

function formatExpiryMonthYear(value: string): string {
  const nepaliDate = formatDocumentNepaliDate(value);
  const [year, month] = nepaliDate.split('/');
  const monthNumber = Number(month?.replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit))));
  if (!year || !month || !Number.isFinite(monthNumber)) return nepaliDate || '—';
  const monthNames = ['', 'बैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कार्तिक', 'मंसिर', 'पुष', 'माघ', 'फागुन', 'चैत'];
  const monthName = monthNames[monthNumber];
  return monthName ? `${monthName} ${year}` : nepaliDate;
}
