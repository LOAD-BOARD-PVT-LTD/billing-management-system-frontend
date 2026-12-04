'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchBillLogs } from '@/features/billing/api/bills-v1.api';
import { billsV1Keys } from '@/lib/query/query-keys';

const CLIENT_BILL_LOGS_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useBillLogs(billId?: string | number, enabled = true) {
  return useQuery({
    queryKey: billsV1Keys.logs(billId),
    queryFn: ({ signal }) => fetchBillLogs(billId, signal),
    enabled,
    staleTime: 30 * 1000,
    gcTime: CLIENT_BILL_LOGS_GC_TIME,
  });
}
