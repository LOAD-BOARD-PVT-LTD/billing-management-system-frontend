'use client';

import { useEffect, useMemo, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { updateIncomeReportBillingTitle } from '@/components/common/layout/navigation/income-report-route';
import type { IncomeReportDateBasis, IncomeReportFilters } from '@/features/reports/types/income-report';
import {
  buildUpdatedIncomeReportSearchParams,
  INCOME_REPORT_FILTER_KEYS,
  isIncomeReportFiltered,
  readIncomeReportFilters,
} from '@/features/reports/utils/income-report-filters';

export function useIncomeReportFilters() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const hasCheckedInitialLoad = useRef(false);
  const filters = useMemo(
    () => readIncomeReportFilters(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  useEffect(() => {
    if (hasCheckedInitialLoad.current) return;
    hasCheckedInitialLoad.current = true;

    const navigationEntry = window.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigationEntry?.type !== 'reload') return;

    const next = new URLSearchParams(searchParams.toString());
    const hadReportFilters = INCOME_REPORT_FILTER_KEYS.some((key) => next.has(key));
    if (!hadReportFilters) return;

    INCOME_REPORT_FILTER_KEYS.forEach((key) => next.delete(key));
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  const updateFilter = (key: keyof IncomeReportFilters, value: string | IncomeReportDateBasis) => {
    const current = new URLSearchParams(searchParams.toString());
    if (key === 'feeHead') {
      current.delete('feeHead');
      const currentUrl = current.toString() ? `${pathname}?${current.toString()}` : pathname;
      router.replace(updateIncomeReportBillingTitle(currentUrl, value.trim() || 'all'), { scroll: false });
      return;
    }

    const next = buildUpdatedIncomeReportSearchParams(current, key, value);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams.toString());
    INCOME_REPORT_FILTER_KEYS.forEach((key) => next.delete(key));
    next.delete('billingTitle');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const isFiltered = isIncomeReportFiltered(new URLSearchParams(searchParams.toString()));

  return { filters, updateFilter, clearFilters, isFiltered };
}
