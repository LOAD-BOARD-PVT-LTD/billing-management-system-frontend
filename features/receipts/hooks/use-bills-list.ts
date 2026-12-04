'use client';

import { useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  fetchBillResourceById,
  fetchBillsList,
  type BillsListPage,
  type BillsListQueryParams,
} from '@/features/receipts/api/bills-list.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { receiptsKeys } from '@/lib/query/query-keys';

const BILLS_LIST_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useBillsList(
  params: BillsListQueryParams = {},
  enabled = true,
) {
  return useQuery<BillsListPage | null>({
    queryKey: receiptsKeys.projectedList(params),
    queryFn: ({ signal }) => fetchBillsList(params, signal),
    enabled,
    staleTime: 30 * 1000,
    gcTime: BILLS_LIST_GC_TIME,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useBillDetailPrefetch() {
  const queryClient = useQueryClient();

  const prefetchBill = useCallback(
    (billId: string | number) => {
      const normalized = String(billId).trim();
      if (!normalized) return;
      void queryClient.prefetchQuery({
        queryKey: receiptsKeys.detail(normalized),
        queryFn: ({ signal }) => fetchBillResourceById(normalized, signal),
        staleTime: 5 * 60 * 1000,
        gcTime: BILLS_LIST_GC_TIME,
      });
    },
    [queryClient],
  );

  const ensureFullReceipt = useCallback(
    async (receipt: ReceiptRecord): Promise<ReceiptRecord> => {
      if (receipt.resourceContent) {
        return receipt;
      }
      const cached = queryClient.getQueryData<ReceiptRecord>(receiptsKeys.detail(receipt.id));
      if (cached?.resourceContent) {
        return cached;
      }
      return queryClient.fetchQuery({
        queryKey: receiptsKeys.detail(receipt.id),
        queryFn: ({ signal }) => fetchBillResourceById(receipt.id, signal),
        staleTime: 5 * 60 * 1000,
        gcTime: BILLS_LIST_GC_TIME,
      });
    },
    [queryClient],
  );

  return {
    prefetchBill,
    ensureFullReceipt,
  };
}
