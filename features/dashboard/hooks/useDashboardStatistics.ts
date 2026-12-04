'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchDashboardStatistics } from '@/features/dashboard/services/dashboard-statistics.service';
import { dashboardKeys } from '@/lib/query/query-keys';

const DASHBOARD_STATS_GC_TIME = typeof window === 'undefined' ? Infinity : 15 * 60 * 1000;

export function useDashboardStatistics(fiscalYear?: string, enabled = true) {
  const query = useQuery({
    queryKey: dashboardKeys.statistics(fiscalYear),
    queryFn: ({ signal }) => fetchDashboardStatistics(fiscalYear, signal),
    enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: DASHBOARD_STATS_GC_TIME,
  });

  return {
    statistics: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
  };
}
