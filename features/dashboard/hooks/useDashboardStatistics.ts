'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchDashboardStatistics } from '@/features/dashboard/services/dashboard-statistics.service';
import { dashboardKeys } from '@/lib/query/query-keys';

export function useDashboardStatistics(fiscalYear?: string, enabled = true) {
  const query = useQuery({
    queryKey: dashboardKeys.statistics(fiscalYear),
    queryFn: ({ signal }) => fetchDashboardStatistics(fiscalYear, signal),
    enabled,
  });

  return {
    statistics: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error instanceof Error ? query.error.message : null,
    reload: () => query.refetch(),
  };
}
