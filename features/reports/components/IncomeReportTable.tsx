'use client';

import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DataTableColumnHeader, type SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import { TableCell, TableFooter, TableRow } from '@/components/ui/table';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import type { IncomeReportRow } from '@/features/reports/types/income-report';
import type { IncomeReportColumnId } from '@/features/reports/utils/income-report-columns';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';
import { convertADtoBS } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export type IncomeReportSortKey = keyof Pick<
  IncomeReportRow,
  'vehicleNumber' | 'vehicleType' | 'customerName' | 'customerPhone' | 'receiptNumber' | 'membershipIncome' | 'otherIncome' | 'receiptTotal' | 'billingMonths' | 'paymentMethod' | 'paymentDate' | 'periodStart' | 'periodEnd'
>;

export type IncomeReportSummaryTotals = {
  membershipIncome: number;
  otherIncome: number;
  receiptTotal: number;
};

const SUMMARY_COLUMN_IDS = new Set<keyof IncomeReportSummaryTotals>([
  'membershipIncome',
  'otherIncome',
  'receiptTotal',
]);

export function summarizeIncomeReportRows(rows: IncomeReportRow[]): IncomeReportSummaryTotals {
  return rows.reduce<IncomeReportSummaryTotals>(
    (totals, row) => ({
      membershipIncome: totals.membershipIncome + (Number.isFinite(row.membershipIncome) ? row.membershipIncome : 0),
      otherIncome: totals.otherIncome + (Number.isFinite(row.otherIncome) ? row.otherIncome : 0),
      receiptTotal: totals.receiptTotal + (Number.isFinite(row.receiptTotal) ? row.receiptTotal : 0),
    }),
    { membershipIncome: 0, otherIncome: 0, receiptTotal: 0 },
  );
}

function displayDate(value: string): string {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return toNepaliDigits(value.replaceAll('-', '/'));
  try {
    return toNepaliDigits(convertADtoBS(date).replaceAll('-', '/'));
  } catch {
    return toNepaliDigits(value.replaceAll('-', '/'));
  }
}

function heading(
  label: string,
  column: IncomeReportSortKey,
  sortColumn: IncomeReportSortKey,
  sortDirection: SortDirection,
  onSort: (column: IncomeReportSortKey, direction: SortDirection) => void,
) {
  return (
    <DataTableColumnHeader
      label={label}
      sortDirection={sortColumn === column ? sortDirection : null}
      onSortChange={(direction) => onSort(column, direction)}
    />
  );
}

type IncomeReportTableProps = {
  rows: IncomeReportRow[];
  allRows?: IncomeReportRow[];
  summaryTotals?: IncomeReportSummaryTotals;
  visibleColumns: IncomeReportColumnId[];
  sortColumn: IncomeReportSortKey;
  sortDirection: SortDirection;
  onSort: (column: IncomeReportSortKey, direction: SortDirection) => void;
  isLoading: boolean;
  searchQuery?: string;
  exactMatchRowIds?: ReadonlySet<string>;
};

function renderSummaryRow(
  label: string,
  totals: IncomeReportSummaryTotals,
  columns: DataTableColumn<IncomeReportRow>[],
  firstSummaryIndex: number,
  rowClassName: string,
) {
  return (
    <TableRow className={rowClassName}>
      <TableCell colSpan={firstSummaryIndex} className="font-semibold text-foreground">
        {label}
      </TableCell>
      {columns.slice(firstSummaryIndex).map((column) => {
        if (SUMMARY_COLUMN_IDS.has(column.id as keyof IncomeReportSummaryTotals)) {
          const amount = totals[column.id as keyof IncomeReportSummaryTotals];
          return (
            <TableCell key={column.id} className="whitespace-nowrap text-right font-semibold tabular-nums text-foreground">
              {toNepaliDigits(formatCurrency(amount))}
            </TableCell>
          );
        }
        return (
          <TableCell key={column.id} className="text-center text-muted-foreground">
            -
          </TableCell>
        );
      })}
    </TableRow>
  );
}

export function IncomeReportTable({
  rows,
  allRows,
  summaryTotals,
  visibleColumns,
  sortColumn,
  sortDirection,
  onSort,
  isLoading,
  searchQuery = '',
  exactMatchRowIds,
}: IncomeReportTableProps) {
  const allColumns: Record<IncomeReportColumnId, DataTableColumn<IncomeReportRow>> = {
    vehicleNumber: {
      id: 'vehicleNumber',
      header: heading('गाडी नं.', 'vehicleNumber', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="block max-w-40 break-words font-medium">
          <ReportHighlightText text={row.vehicleNumber || '—'} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-36',
    },
    vehicleType: {
      id: 'vehicleType',
      header: heading('सवारी प्रकार', 'vehicleType', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap">
          <ReportHighlightText text={row.vehicleType || '—'} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
    customerName: {
      id: 'customerName',
      header: heading('धनीको नाम', 'customerName', sortColumn, sortDirection, onSort),
      cell: (row) => {
        const lines = getMemberOwnerDisplayLines(row.customerName, row.operatorName);
        if (lines.length === 0) return '—';
        return (
          <div className="max-w-52 space-y-0.5">
            {lines.map((line) => (
              <p key={`${line.label}-${line.name}`} className="break-words text-xs leading-snug">
                {line.label ? <span className="text-muted-foreground">{line.label} </span> : null}
                <span className="font-medium">
                  <ReportHighlightText text={line.name} query={searchQuery} />
                  {line.suffix}
                </span>
              </p>
            ))}
          </div>
        );
      },
      headerClassName: 'min-w-44',
    },
    customerPhone: {
      id: 'customerPhone',
      header: heading('धनीको फोन', 'customerPhone', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          <ReportHighlightText text={row.customerPhone || '—'} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-32',
    },
    note: {
      id: 'note',
      header: 'कैफियत',
      cell: (row) => (
        <span className="block max-w-44 break-words text-xs">
          <ReportHighlightText text={row.note || '—'} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-32',
    },
    receiptNumber: {
      id: 'receiptNumber',
      header: heading('रसिद नं.', 'receiptNumber', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap font-medium">
          <ReportHighlightText text={toNepaliDigits(row.receiptNumber)} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
    membershipIncome: {
      id: 'membershipIncome',
      header: <div className="text-right">{heading('सदस्यताबाट', 'membershipIncome', sortColumn, sortDirection, onSort)}</div>,
      cell: (row) => (
        <span className="block whitespace-nowrap text-right tabular-nums">
          <ReportHighlightText text={toNepaliDigits(formatCurrency(row.membershipIncome))} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28 text-right',
      cellClassName: 'text-right',
    },
    otherIncome: {
      id: 'otherIncome',
      header: <div className="text-right">{heading('अन्य आम्दानी', 'otherIncome', sortColumn, sortDirection, onSort)}</div>,
      cell: (row) => (
        <span className="block whitespace-nowrap text-right tabular-nums">
          <ReportHighlightText text={toNepaliDigits(formatCurrency(row.otherIncome))} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28 text-right',
      cellClassName: 'text-right',
    },
    receiptTotal: {
      id: 'receiptTotal',
      header: <div className="text-right">{heading('जम्मा', 'receiptTotal', sortColumn, sortDirection, onSort)}</div>,
      cell: (row) => (
        <span className="block whitespace-nowrap text-right font-medium tabular-nums">
          <ReportHighlightText text={toNepaliDigits(formatCurrency(row.receiptTotal))} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28 text-right',
      cellClassName: 'text-right',
    },
    billingMonths: {
      id: 'billingMonths',
      header: heading('अवधि महिना', 'billingMonths', sortColumn, sortDirection, onSort),
      cell: (row) => <span className="block text-center tabular-nums">{row.billingMonths > 0 ? toNepaliDigits(row.billingMonths) : '—'}</span>,
      headerClassName: 'min-w-24 text-center',
      cellClassName: 'text-center',
    },
    paymentMethod: {
      id: 'paymentMethod',
      header: heading('भुक्तानी तरिका', 'paymentMethod', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap">
          <ReportHighlightText text={row.paymentMethod || '—'} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
    paymentDate: {
      id: 'paymentDate',
      header: heading('का. मिति', 'paymentDate', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap">
          <ReportHighlightText text={displayDate(row.paymentDate)} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
    periodStart: {
      id: 'periodStart',
      header: heading('देखि', 'periodStart', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap">
          <ReportHighlightText text={displayDate(row.periodStart)} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
    periodEnd: {
      id: 'periodEnd',
      header: heading('सम्म', 'periodEnd', sortColumn, sortDirection, onSort),
      cell: (row) => (
        <span className="whitespace-nowrap">
          <ReportHighlightText text={displayDate(row.periodEnd)} query={searchQuery} />
        </span>
      ),
      headerClassName: 'min-w-28',
    },
  };

  const columns: DataTableColumn<IncomeReportRow>[] = [
    { id: 'number', header: 'सि.नं.', cell: (row) => toNepaliDigits(row.displayNumber ?? '—'), headerClassName: 'w-14' },
    ...visibleColumns.map((id) => allColumns[id]),
  ];

  const pageTotals = summarizeIncomeReportRows(rows);
  const allTotals = summaryTotals ?? summarizeIncomeReportRows(allRows ?? rows);
  const firstSummaryIndex = columns.findIndex((column) =>
    SUMMARY_COLUMN_IDS.has(column.id as keyof IncomeReportSummaryTotals),
  );
  const footer = firstSummaryIndex > 0 ? (
    <TableFooter>
      {renderSummaryRow(
        'यस पृष्ठको जम्मा',
        pageTotals,
        columns,
        firstSummaryIndex,
        'bg-muted/50 font-semibold text-foreground hover:bg-muted/50',
      )}
      {renderSummaryRow(
        'छानिएका सबै रेकर्डको जम्मा',
        allTotals,
        columns,
        firstSummaryIndex,
        'bg-muted/30 font-semibold text-foreground hover:bg-muted/30',
      )}
    </TableFooter>
  ) : null;

  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(row) => row.receiptId}
      getRowClassName={(row) => (exactMatchRowIds?.has(row.receiptId) ? 'report-exact-row-blink' : undefined)}
      isLoading={isLoading}
      loadingLabel="आम्दानी विवरण लोड हुँदैछ..."
      ariaLabel="आम्दानी विवरण"
      emptyState={{ title: 'आम्दानी विवरण भेटिएन', description: 'फिल्टर परिवर्तन गरेर फेरि प्रयास गर्नुहोस्।' }}
      tableClassName="min-w-[1100px]"
      containerClassName="rounded-md border-border/80"
      footer={footer}
    />
  );
}
