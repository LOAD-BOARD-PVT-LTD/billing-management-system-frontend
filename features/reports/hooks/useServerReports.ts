'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  extractServerReportRowId,
  fetchReportFilterOptions,
  fetchServerFeeHeadReport,
  fetchServerIncomeReport,
  fetchServerMahasangReport,
  fetchServerMemberTransactions,
  fetchServerVehicleCategoryReport,
  searchMemberTransactionVehicles,
  type ServerReportQueryParams,
} from '@/features/reports/api/reports-v1.api';
import { reportsKeys } from '@/lib/query/query-keys';

export function useReportFilterOptions(
  enabled = true,
  reportType?: string,
  fiscalYear?: string,
  branch?: string,
) {
  const normalizedReportType = reportType?.trim() || undefined;
  const normalizedFiscalYear = fiscalYear?.trim() || undefined;
  const rawBranch = branch?.trim();
  const normalizedBranch = rawBranch && rawBranch !== 'all' ? rawBranch : undefined;
  return useQuery({
    queryKey: reportsKeys.filterOptions(normalizedReportType, normalizedFiscalYear, normalizedBranch),
    queryFn: ({ signal }) => fetchReportFilterOptions(
      signal,
      normalizedReportType || normalizedFiscalYear || normalizedBranch
        ? {
            ...(normalizedReportType ? { reportType: normalizedReportType } : {}),
            ...(normalizedFiscalYear ? { fiscalYear: normalizedFiscalYear } : {}),
            ...(normalizedBranch ? { branch: normalizedBranch } : {}),
          }
        : undefined,
    ),
    enabled,
  });
}

export function useServerIncomeReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.income(params),
    queryFn: ({ signal }) => fetchServerIncomeReport(params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

async function fetchAllPaginatedServerReport(
  fetchPage: (params?: ServerReportQueryParams, signal?: AbortSignal) => Promise<ReturnType<typeof fetchServerFeeHeadReport> extends Promise<infer T> ? T : never>,
  params: ServerReportQueryParams,
  signal?: AbortSignal,
) {
  const firstPage = await fetchPage(params, signal);
  if (firstPage.rows.length === 0) {
    return firstPage;
  }
  const allRows: typeof firstPage.rows = [];
  const seenRowIds = new Set<string>();
  for (const row of firstPage.rows) {
    const rowId = extractServerReportRowId(row);
    if (rowId !== null) {
      if (seenRowIds.has(rowId)) continue;
      seenRowIds.add(rowId);
    }
    allRows.push(row);
  }
  if (allRows.length >= firstPage.total) {
    return { ...firstPage, rows: allRows };
  }
  const basePage = params.page ?? 1;
  const pageSize = params.pageSize ?? firstPage.pageSize;
  for (let offset = 1; offset < 100 && allRows.length < firstPage.total; offset += 1) {
    const targetPage = basePage + offset;
    const nextPage = await fetchPage({ ...params, page: targetPage, pageSize }, signal);
    if (nextPage.rows.length === 0 || nextPage.page < targetPage) break;
    let addedCount = 0;
    for (const row of nextPage.rows) {
      const rowId = extractServerReportRowId(row);
      if (rowId !== null) {
        if (seenRowIds.has(rowId)) continue;
        seenRowIds.add(rowId);
      }
      allRows.push(row);
      addedCount += 1;
    }
    if (addedCount === 0) break;
  }
  return { ...firstPage, rows: allRows };
}

export function useServerFeeHeadReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.feeHeadWise(params),
    queryFn: ({ signal }) => fetchAllPaginatedServerReport(fetchServerFeeHeadReport, params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useServerVehicleCategoryReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.vehicleCategory(params),
    queryFn: ({ signal }) => fetchAllPaginatedServerReport(fetchServerVehicleCategoryReport, params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useServerMahasangReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.mahasang(params),
    queryFn: ({ signal }) => fetchAllPaginatedServerReport(fetchServerMahasangReport, params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useMemberTransactionVehicleSearch(query: string, enabled = true) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: reportsKeys.memberSearch(trimmed),
    queryFn: ({ signal }) => searchMemberTransactionVehicles(trimmed, signal),
    enabled: enabled && trimmed.length >= 2,
  });
}

export function useServerMemberTransactions(
  vehicleNumber: string,
  params: ServerReportQueryParams = {},
  enabled = true,
) {
  const trimmed = vehicleNumber.trim();
  return useQuery({
    queryKey: reportsKeys.memberTransactions(trimmed, params),
    queryFn: ({ signal }) => fetchServerMemberTransactions(trimmed, params, signal),
    enabled: enabled && Boolean(trimmed),
    placeholderData: keepPreviousData,
  });
}
