import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { ReportFiltersCard } from '@/features/reports/components/ReportFiltersCard';
import {
  buildUpdatedIncomeReportSearchParams,
  CLEARED_DATE_FILTER_PARAM,
  getDefaultReportDate,
  isIncomeReportFiltered,
  readIncomeReportFilters,
} from '@/features/reports/utils/income-report-filters';
import { createQueryClient } from '@/lib/query/query-client';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';
import { formatBikramSambatDate } from '@/utils/nepali-calender-dates/nepali-date';
import { toNepaliDigits } from '@/utils/numbers';

describe('Report filter default date selection (today)', () => {
  const fixedToday = new Date(2026, 10, 27, 12, 0, 0); // 2026-11-27

  it('defaults both dateFrom and dateTo to today automatically when no date params exist', () => {
    const params = new URLSearchParams();
    const filters = readIncomeReportFilters(params, fixedToday);

    assert.equal(filters.dateFrom, '2026-11-27');
    assert.equal(filters.dateTo, '2026-11-27');
    assert.equal(isIncomeReportFiltered(params, fixedToday), false);
  });

  it('respects custom dateFrom/dateTo query parameters and marks report as filtered', () => {
    const params = new URLSearchParams('dateFrom=2026-11-01&dateTo=2026-11-20');
    const filters = readIncomeReportFilters(params, fixedToday);

    assert.equal(filters.dateFrom, '2026-11-01');
    assert.equal(filters.dateTo, '2026-11-20');
    assert.equal(isIncomeReportFiltered(params, fixedToday), true);
  });

  it('allows clearing a date filter via CLEARED_DATE_FILTER_PARAM and resets cleanly back to today', () => {
    const clearedFrom = buildUpdatedIncomeReportSearchParams(
      new URLSearchParams(),
      'dateFrom',
      '',
      fixedToday,
    );
    assert.equal(clearedFrom.get('dateFrom'), CLEARED_DATE_FILTER_PARAM);
    assert.equal(readIncomeReportFilters(clearedFrom, fixedToday).dateFrom, '');
    assert.equal(readIncomeReportFilters(clearedFrom, fixedToday).dateTo, '2026-11-27');
    assert.equal(isIncomeReportFiltered(clearedFrom, fixedToday), true);

    const resetToToday = buildUpdatedIncomeReportSearchParams(
      clearedFrom,
      'dateFrom',
      getDefaultReportDate(fixedToday),
      fixedToday,
    );
    assert.equal(resetToToday.get('dateFrom'), null);
    assert.equal(readIncomeReportFilters(resetToToday, fixedToday).dateFrom, '2026-11-27');
    assert.equal(isIncomeReportFiltered(resetToToday, fixedToday), false);
  });

  it('renders today BS calendar date in both ReportFiltersCard and IncomeReportFilters when using default filters', () => {
    const defaultFilters = readIncomeReportFilters(new URLSearchParams(), fixedToday);
    const expectedBsDisplay = toNepaliDigits(formatBikramSambatDate(fixedToday).replace(/-/g, '/'));
    const queryClient = createQueryClient();

    const cardHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ReportFiltersCard, {
          idPrefix: 'mahasang',
          filters: defaultFilters,
          fiscalYears: ['2083/84'],
          branches: ['मुख्य कार्यालय'],
          feeHeads: [],
          vehicleTypes: ['Bus'],
          selectedVehicleTypes: [],
          onVehicleTypesChange: () => {},
          isFiltered: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assertContainsText(cardHtml, expectedBsDisplay);
    assertExcludesText(cardHtml, 'मिति छान्नुहोस्');

    const incomeHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(IncomeReportFilters, {
          filters: defaultFilters,
          fiscalYears: ['2083/84'],
          branches: ['मुख्य कार्यालय'],
          users: ['Admin'],
          feeHeads: [],
          isFiltered: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assertContainsText(incomeHtml, expectedBsDisplay);
    assertExcludesText(incomeHtml, 'मिति छान्नुहोस्');
  });
});
