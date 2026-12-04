'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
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

const CLIENT_REPORT_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useReportFilterOptions(enabled = true) {
  return useQuery({
    queryKey: reportsKeys.filterOptions(),
    queryFn: ({ signal }) => fetchReportFilterOptions(signal),
    enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
  });
}

export function useServerIncomeReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.income(params),
    queryFn: ({ signal }) => fetchServerIncomeReport(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useServerFeeHeadReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.feeHeadWise(params),
    queryFn: ({ signal }) => fetchServerFeeHeadReport(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useServerVehicleCategoryReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.vehicleCategory(params),
    queryFn: ({ signal }) => fetchServerVehicleCategoryReport(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useServerMahasangReport(params: ServerReportQueryParams = {}, enabled = true) {
  return useQuery({
    queryKey: reportsKeys.mahasang(params),
    queryFn: ({ signal }) => fetchServerMahasangReport(params, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
    placeholderData: keepPreviousData,
  });
}

export function useMemberTransactionVehicleSearch(query: string, enabled = true) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: reportsKeys.memberSearch(trimmed),
    queryFn: ({ signal }) => searchMemberTransactionVehicles(trimmed, signal),
    enabled: enabled && trimmed.length >= 2,
    staleTime: 30 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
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
    staleTime: 60 * 1000,
    gcTime: CLIENT_REPORT_GC_TIME,
    placeholderData: keepPreviousData,
  });
}
