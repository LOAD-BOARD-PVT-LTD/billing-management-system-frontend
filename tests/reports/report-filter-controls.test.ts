import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { createQueryClient } from '@/lib/query/query-client';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { isIncomeReportFiltered, readIncomeReportFilters, buildUpdatedIncomeReportSearchParams } from '@/features/reports/utils/income-report-filters';

describe('report filter controls', () => {
  it('renders only the five requested controls for title-wise reports', () => {
    const html = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        createElement(IncomeReportFilters, {
          filters: readIncomeReportFilters(new URLSearchParams()),
          fiscalYears: ['2083/84'],
          branches: ['मुख्य शाखा'],
          users: ['Branch User'],
          feeHeads: [{ value: 'fee-1', label: 'सदस्यता' }],
          isFiltered: false,
          showBranchFilter: false,
          showUserFilter: false,
          showFeeHeadFilter: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );

    for (const label of ['वित्तीय वर्ष', 'बिलिङ प्रकार', 'बाट मिति', 'सम्म मिति', 'मिति आधार']) {
      assertContainsText(html, label);
    }
    assertExcludesText(html, 'शाखा');
    assertExcludesText(html, 'प्रयोगकर्ता');
    assertExcludesText(html, 'आम्दानी शीर्षक');
  });

  it('renders the शाखा selector on आम्दानी reports when enabled', () => {
    const html = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        createElement(IncomeReportFilters, {
          filters: { ...readIncomeReportFilters(new URLSearchParams()), branch: 'all' },
          fiscalYears: ['2083/84'],
          branches: ['मुख्य शाखा', 'चितवन शाखा'],
          users: [],
          feeHeads: [],
          isFiltered: false,
          showBranchFilter: true,
          showUserFilter: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );

    assertContainsText(html, 'शाखा');
    assert.equal(html.includes('id="income-branch"'), true);
    assertExcludesText(html, 'प्रयोगकर्ता');
  });

  it('ignores legacy user filter values in report URLs', () => {
    const params = new URLSearchParams('user=Other%20Branch%20User');
    const filters = readIncomeReportFilters(params, new Date(2026, 10, 28));
    const updated = buildUpdatedIncomeReportSearchParams(params, 'user', 'Other Branch User');

    assert.equal(filters.user, 'all');
    assert.equal(isIncomeReportFiltered(params, new Date(2026, 10, 28)), false);
    assert.equal(updated.has('user'), false);
  });
});
