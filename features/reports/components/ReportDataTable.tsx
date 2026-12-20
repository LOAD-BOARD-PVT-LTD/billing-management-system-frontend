'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { matchReportRow } from '@/features/reports/utils/report-search';
import { toNepaliDigits } from '@/utils/numbers';

type ReportDataTableProps<TRow> = {
  rows: TRow[];
  columns: DataTableColumn<TRow>[];
  searchableText: (row: TRow) => string;
  searchFields?: (row: TRow) => readonly (string | number | null | undefined)[];
  getRowId: (row: TRow) => string;
  isLoading: boolean;
  loadingLabel: string;
  emptyTitle: string;
  emptyDescription: string;
  searchLabel?: string;
  searchId?: string;
  search?: string;
  onSearchChange?: (search: string) => void;
  toolbarPrefix?: ReactNode;
  toolbarActions?: ReactNode;
  pageSize?: number;
  pageSizeOptions?: readonly number[];
};

export function ReportDataTable<TRow>({
  rows,
  columns,
  searchableText,
  searchFields,
  getRowId,
  isLoading,
  loadingLabel,
  emptyTitle,
  emptyDescription,
  searchLabel = 'विवरण खोज्नुहोस्',
  searchId = 'report-data-table-search',
  search: controlledSearch,
  onSearchChange,
  toolbarPrefix,
  toolbarActions,
  pageSize = DEFAULT_PAGE_SIZE,
  pageSizeOptions,
}: ReportDataTableProps<TRow>) {
  const [internalSearch, setInternalSearch] = useState('');
  const [page, setPage] = useState(1);
  const [activePageSize, setActivePageSize] = useState(pageSize);
  const search = controlledSearch ?? internalSearch;
  const handleSearchChange = (value: string) => {
    if (onSearchChange) {
      onSearchChange(value);
    } else {
      setInternalSearch(value);
    }
    setPage(1);
  };

  const { filteredRows, exactMatchIds } = useMemo(() => {
    if (!search.trim()) {
      return { filteredRows: rows, exactMatchIds: new Set<string>() };
    }
    const nextRows: TRow[] = [];
    const nextExactIds = new Set<string>();
    for (const row of rows) {
      const fields = searchFields ? searchFields(row) : [searchableText(row)];
      const result = matchReportRow(fields, search);
      if (!result.matched) continue;
      nextRows.push(row);
      if (result.isExactMatch) {
        nextExactIds.add(getRowId(row));
      }
    }
    return { filteredRows: nextRows, exactMatchIds: nextExactIds };
  }, [getRowId, rows, search, searchFields, searchableText]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / activePageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filteredRows
    .slice((currentPage - 1) * activePageSize, currentPage * activePageSize)
    .map((row, index) => ({ row, reportIndex: (currentPage - 1) * activePageSize + index + 1 }));
  const numberedColumns: DataTableColumn<(typeof pageRows)[number]>[] = [
    {
      id: 'report-row-number',
      header: 'सि.नं.',
      cell: (entry) => toNepaliDigits(entry.reportIndex),
      headerClassName: 'w-14 text-center',
      cellClassName: 'text-center tabular-nums',
    },
    ...columns.map((column) => ({
      ...column,
      cell: (entry: (typeof pageRows)[number]) => column.cell(entry.row),
    })),
  ];

  return (
    <div className="space-y-2">
      {(toolbarPrefix || toolbarActions) ? (
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          {toolbarPrefix ? <div className="min-w-0 shrink-0">{toolbarPrefix}</div> : null}
          <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
            <ReportSearchBar
              id={searchId}
              value={search}
              onChange={handleSearchChange}
              placeholder={searchLabel}
              ariaLabel={searchLabel}
              totalCount={filteredRows.length}
              exactMatchCount={exactMatchIds.size}
              isLoading={isLoading}
            />
            {toolbarActions ? <div className="shrink-0">{toolbarActions}</div> : null}
          </div>
        </div>
      ) : (
        <ReportSearchBar
          id={searchId}
          value={search}
          onChange={handleSearchChange}
          placeholder={searchLabel}
          ariaLabel={searchLabel}
          totalCount={filteredRows.length}
          exactMatchCount={exactMatchIds.size}
          isLoading={isLoading}
        />
      )}
      <DataTable
        columns={numberedColumns}
        data={pageRows}
        getRowId={(entry) => getRowId(entry.row)}
        getRowClassName={(entry) => (exactMatchIds.has(getRowId(entry.row)) ? 'report-exact-row-blink' : undefined)}
        isLoading={isLoading}
        loadingLabel={loadingLabel}
        emptyState={{ title: emptyTitle, description: emptyDescription }}
        tableClassName="min-w-[900px]"
        containerClassName="rounded-md border-border/80"
      />
      <DataTablePagination
        page={currentPage}
        pageSize={activePageSize}
        total={filteredRows.length}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setActivePageSize(size);
          setPage(1);
        }}
        pageSizeOptions={pageSizeOptions}
        labels={{ ariaLabel: 'रिपोर्ट तालिका पृष्ठहरू' }}
      />
    </div>
  );
}
