'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  fetchDashboardOverview,
  type DashboardOverviewData,
} from '@/features/dashboard/api/dashboard-overview.api';
import { dashboardKeys } from '@/lib/query/query-keys';

export function useDashboardOverview(
  fiscalYear?: string,
  branch?: string,
  enabled = true,
  fullBreakdown = false,
) {
  return useQuery<DashboardOverviewData | null>({
    queryKey: dashboardKeys.overview(fiscalYear, branch, fullBreakdown),
    queryFn: ({ signal }) => fetchDashboardOverview(
      { fiscalYear, branch, ...(fullBreakdown ? { fullBreakdown: true } : {}) },
      signal,
    ),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
}
