'use client';

import { useMemo } from 'react';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { mapIncomeReportRows } from '@/features/reports/services/income-report.service';

export function useIncomeReport(options?: { enabled?: boolean }) {
  const receipts = useReceipts(options);
  const rows = useMemo(() => mapIncomeReportRows(receipts.records), [receipts.records]);

  return {
    rows,
    receipts: receipts.records,
    isLoading: receipts.isLoading,
    isFetching: receipts.isFetching,
    error: receipts.error,
    reload: receipts.reload,
  };
}
