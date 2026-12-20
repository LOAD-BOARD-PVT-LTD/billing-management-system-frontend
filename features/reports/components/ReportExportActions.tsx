'use client';

import { FileDown, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

type ReportExportActionsProps = {
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onExportCsv: () => void;
  onExportPdf?: () => void;
  exportDisabled: boolean;
  isExportingPdf?: boolean;
};

export function ReportExportActions({
  onRefresh,
  isRefreshing = false,
  onExportCsv,
  onExportPdf,
  exportDisabled,
  isExportingPdf = false,
}: ReportExportActionsProps) {
  return (
    <>
      {onRefresh ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 w-7 bg-white p-0"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="ताजा गर्नुहोस्"
          aria-label="ताजा गर्नुहोस्"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 gap-1 bg-white px-2 text-[11px]"
        onClick={onExportCsv}
        disabled={exportDisabled}
        title="Excel मा निर्यात"
        aria-label="Excel मा निर्यात"
      >
        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        <span>Excel</span>
      </Button>
      {onExportPdf ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1 bg-white px-2 text-[11px]"
          onClick={onExportPdf}
          disabled={exportDisabled || isExportingPdf}
          loading={isExportingPdf}
          title="PDF मा निर्यात"
          aria-label="PDF मा निर्यात"
        >
          <FileDown className="h-3.5 w-3.5 text-rose-700" aria-hidden="true" />
          <span>PDF</span>
        </Button>
      ) : null}
    </>
  );
}
