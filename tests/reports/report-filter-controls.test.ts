import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { ReportFiltersCard } from '@/features/reports/components/ReportFiltersCard';
import { buildReportFiscalYearOptions } from '@/features/reports/utils/report-filter-options';
import { createQueryClient } from '@/lib/query/query-client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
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

  it('reads and updates user filter values in report URLs (FE-23)', () => {
    const params = new URLSearchParams('user=Other%20Branch%20User');
    const filters = readIncomeReportFilters(params, new Date(2026, 10, 28));
    const updated = buildUpdatedIncomeReportSearchParams(params, 'user', 'Other Branch User');

    assert.equal(filters.user, 'Other Branch User');
    assert.equal(isIncomeReportFiltered(params, new Date(2026, 10, 28)), true);
    assert.equal(updated.get('user'), 'Other Branch User');
  });

  it('uses full-width flexbox rows for report filters so fewer filters fill the container', () => {
    const incomeHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        createElement(IncomeReportFilters, {
          filters: readIncomeReportFilters(new URLSearchParams()),
          fiscalYears: ['2083/84'],
          branches: [],
          users: [],
          feeHeads: [],
          isFiltered: false,
          showBranchFilter: false,
          showUserFilter: false,
          showFeeHeadFilter: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assert.ok(incomeHtml.includes('flex flex-wrap items-end gap-2.5'));
    assert.ok(incomeHtml.includes('flex-1'));
    assert.equal(incomeHtml.includes('xl:grid-cols-8'), false);

    const cardHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: createQueryClient() },
        createElement(ReportFiltersCard, {
          idPrefix: 'test-report',
          filters: readIncomeReportFilters(new URLSearchParams()),
          fiscalYears: ['2083/84'],
          branches: [],
          feeHeads: [],
          showBranchFilter: false,
          isFiltered: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assert.ok(cardHtml.includes('flex flex-wrap items-end gap-2.5'));
    assert.ok(cardHtml.includes('flex-1'));
    assert.equal(cardHtml.includes('lg:grid-cols-7'), false);
  });

  it('populates fiscal years from bootstrapFiscalYears without requiring BillingRuleResource', () => {
    const options = buildReportFiscalYearOptions({
      bootstrapFiscalYears: ['2083/84', '2082/83', '2081/82'],
      fiscalYears: [],
      receipts: [],
    });
    assert.deepEqual(options, ['2081/82', '2082/83', '2083/84']);
  });

  it('gates useBillingRules behind legacy fallback and permission checks on all report pages', () => {
    const reportPages = [
      'FeeHeadWiseReportPage.tsx',
      'IncomeReportPage.tsx',
      'MahasangReportPage.tsx',
      'VehicleCategoryReportPage.tsx',
    ] as const;

    for (const fileName of reportPages) {
      const source = readWorkspaceFile('features', 'reports', 'components', fileName);
      assert.equal(source.includes('useBillingRules()'), false, `${fileName} must not call useBillingRules() unconditionally`);
      assert.ok(source.includes("useCan('BillingRuleResource', 'READ')"), `${fileName} must check BillingRuleResource:READ permission`);
      assert.ok(source.includes('useBillingRules({ enabled:'), `${fileName} must gate useBillingRules with enabled`);
    }
  });
});
