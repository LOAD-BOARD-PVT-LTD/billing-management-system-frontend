'use client';

import { useCallback } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  buildBillsListQueryParams,
  fetchBillResourceById,
  fetchBillsList,
  type BillsListPage,
  type BillsListQueryParams,
} from '@/features/receipts/api/bills-list.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { receiptsKeys } from '@/lib/query/query-keys';

export function useBillsList(
  params: BillsListQueryParams = {},
  enabled = true,
) {
  const normalizedParams = buildBillsListQueryParams(params);
  return useQuery<BillsListPage | null>({
    queryKey: receiptsKeys.projectedList(normalizedParams),
    queryFn: ({ signal }) => fetchBillsList(normalizedParams, signal),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useBillsFilterOptions(
  fiscalYear?: string,
  enabled = true,
) {
  const normalizedFiscalYear = fiscalYear && fiscalYear !== 'all' ? fiscalYear : undefined;
  return useQuery<BillsListPage | null>({
    queryKey: receiptsKeys.projectedList({
      scope: 'filterOptions',
      fiscalYear: normalizedFiscalYear ?? 'all',
    }),
    queryFn: ({ signal }) => fetchBillsList(
      {
        page: 1,
        pageSize: 1,
        fiscalYear: normalizedFiscalYear,
        includeFilterOptions: true,
      },
      signal,
    ),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useBillDetailPrefetch() {
  const prefetchBill = useCallback((billId: string | number) => {
    void billId;
  }, []);

  const ensureFullReceipt = useCallback(
    async (receipt: ReceiptRecord): Promise<ReceiptRecord> => {
      if (receipt.resourceContent && receipt.bill.content.items.length > 0) {
        return receipt;
      }
      return fetchBillResourceById(receipt.id);
    },
    [],
  );

  return {
    prefetchBill,
    ensureFullReceipt,
  };
}
