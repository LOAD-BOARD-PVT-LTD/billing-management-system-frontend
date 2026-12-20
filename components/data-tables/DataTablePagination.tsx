'use client';

import { useId } from 'react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_PAGE_SIZE_OPTIONS,
} from '@/components/data-tables/pagination-constants';
import { cn } from '@/utils/cn';
import { toNepaliDigits } from '@/utils/numbers';

export { DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE_OPTIONS };

export function getPaginationMetrics(page: number, pageSize: number, total: number) {
  const safePageSize = Math.max(1, Math.floor(pageSize) || 1);
  const safeTotal = Math.max(0, Math.floor(total) || 0);
  const pageCount = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const firstItem = safeTotal === 0 ? 0 : (currentPage - 1) * safePageSize + 1;
  const lastItem = Math.min(currentPage * safePageSize, safeTotal);

  return {
    pageCount,
    currentPage,
    firstItem,
    lastItem,
    total: safeTotal,
    pageSize: safePageSize,
  };
}

export function resolvePageSizeOptions(
  pageSize: number,
  pageSizeOptions?: readonly number[],
): number[] {
  const safePageSize = Math.max(1, Math.floor(pageSize) || 1);
  const candidates = [...(pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS), safePageSize];
  const uniquePositive = new Set<number>();

  for (const option of candidates) {
    if (Number.isFinite(option) && Math.floor(option) > 0) {
      uniquePositive.add(Math.floor(option));
    }
  }

  return Array.from(uniquePositive).sort((a, b) => a - b);
}

export interface DataTablePaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  pageSizeSelectId?: string;
  className?: string;
  labels?: {
    ariaLabel?: string;
    recordsPerPage?: string;
    showing?: string;
    of?: string;
    page?: string;
    firstPage?: string;
    previousPage?: string;
    nextPage?: string;
    lastPage?: string;
  };
  formatNumber?: (value: number) => string;
}

export function DataTablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions,
  pageSizeSelectId,
  className,
  labels,
  formatNumber = toNepaliDigits,
}: DataTablePaginationProps) {
  const generatedId = useId();
  const selectId = pageSizeSelectId ?? `${generatedId}-page-size`;

  const {
    pageCount,
    currentPage,
    firstItem,
    lastItem,
    total: safeTotal,
    pageSize: safePageSize,
  } = getPaginationMetrics(page, pageSize, total);

  const resolvedPageSizeOptions = resolvePageSizeOptions(safePageSize, pageSizeOptions);

  const ariaLabel = labels?.ariaLabel ?? 'तालिका पृष्ठ नेभिगेसन';
  const recordsPerPageLabel = labels?.recordsPerPage ?? 'प्रति पेज रेकर्ड';
  const pageLabel = labels?.page ?? 'पृष्ठ';
  const firstPageLabel = labels?.firstPage ?? 'पहिलो';
  const previousPageLabel = labels?.previousPage ?? 'अघिल्लो';
  const nextPageLabel = labels?.nextPage ?? 'अर्को';
  const lastPageLabel = labels?.lastPage ?? 'अन्तिम';

  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-t border-border/70 px-3 py-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {onPageSizeChange ? (
          <>
            <label htmlFor={selectId}>{recordsPerPageLabel}</label>
            <Select
              value={String(safePageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger id={selectId} className="h-9 w-20 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {resolvedPageSizeOptions.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {formatNumber(size)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        ) : null}
        <span className={cn(onPageSizeChange && 'ml-2')} aria-live="polite">
          {formatNumber(firstItem)}–{formatNumber(lastItem)} / {formatNumber(safeTotal)}
        </span>
      </div>

      <nav
        className="flex flex-wrap items-center justify-end gap-1.5"
        aria-label={ariaLabel}
      >
        <span className="mr-1 text-xs text-muted-foreground">
          {pageLabel} {formatNumber(currentPage)} / {formatNumber(pageCount)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1 px-2.5"
          aria-label={firstPageLabel}
          disabled={currentPage <= 1}
          onClick={() => onPageChange(1)}
        >
          <span aria-hidden="true">«</span>
          <span className="hidden sm:inline">{firstPageLabel}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1 px-2.5"
          aria-label={previousPageLabel}
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          <span aria-hidden="true">‹</span>
          <span className="hidden sm:inline">{previousPageLabel}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1 px-2.5"
          aria-label={nextPageLabel}
          disabled={currentPage >= pageCount}
          onClick={() => onPageChange(currentPage + 1)}
        >
          <span className="hidden sm:inline">{nextPageLabel}</span>
          <span aria-hidden="true">›</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1 px-2.5"
          aria-label={lastPageLabel}
          disabled={currentPage >= pageCount}
          onClick={() => onPageChange(pageCount)}
        >
          <span className="hidden sm:inline">{lastPageLabel}</span>
          <span aria-hidden="true">»</span>
        </Button>
      </nav>
    </div>
  );
}
