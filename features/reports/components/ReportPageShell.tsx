'use client';

import type { ReactNode } from 'react';
import { ReportHeader } from '@/features/reports/components/ReportHeader';
import type { ReportHeaderDetails } from '@/features/reports/types/report-header';

type ReportPageShellProps = {
  badgeLabel?: string;
  title: string;
  description: string;
  details: ReportHeaderDetails;
  detailsError?: string;
  includeHeaderDetails: boolean;
  onIncludeHeaderDetailsChange: (include: boolean) => void;
  children?: ReactNode;
};

export function ReportPageShell({
  badgeLabel = 'प्रतिवेदन',
  title,
  description,
  details,
  detailsError,
  includeHeaderDetails,
  onIncludeHeaderDetailsChange,
  children,
}: ReportPageShellProps) {
  return (
    <header className="rounded-xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-slate-50 p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800">{badgeLabel}</span>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        </div>
        <ReportHeader
          details={details}
          detailsError={detailsError}
          includeInExport={includeHeaderDetails}
          onIncludeInExportChange={onIncludeHeaderDetailsChange}
        />
      </div>
      {children ? (
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-sky-100 pt-3">
          {children}
        </div>
      ) : null}
    </header>
  );
}
