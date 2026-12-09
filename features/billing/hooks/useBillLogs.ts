'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchBillLogs } from '@/features/billing/api/bills-v1.api';
import { billsV1Keys } from '@/lib/query/query-keys';

export function useBillLogs(billId?: string | number, enabled = true) {
  return useQuery({
    queryKey: billsV1Keys.logs(billId),
    queryFn: ({ signal }) => fetchBillLogs(billId, signal),
    enabled,
  });
}
