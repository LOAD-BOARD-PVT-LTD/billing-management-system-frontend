import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  IncomeReportTable,
  summarizeIncomeReportRows,
} from '@/features/reports/components/IncomeReportTable';
import type { IncomeReportRow } from '@/features/reports/types/income-report';
import {
  DEFAULT_INCOME_REPORT_COLUMNS,
  type IncomeReportColumnId,
} from '@/features/reports/utils/income-report-columns';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

function makeIncomeRow(overrides: Partial<IncomeReportRow> = {}): IncomeReportRow {
  return {
    id: 'row-1',
    displayNumber: 1,
    receiptId: 'rec-1',
    billingType: 'MEMBERSHIP',
    receiptNumber: 'MAIN.615',
    paymentDate: '2026-11-29',
    billingDate: '2026-11-29',
    periodStart: '2026-11-29',
    periodEnd: '2026-12-29',
    billingMonths: 1,
    customerName: 'Ram Shrestha',
    customerPhone: '9800000000',
    operatorName: '',
    vehicleNumber: 'BA-1-KHA-1111',
    finalDigits: '1111',
    vehicleType: 'Bus',
    branchName: 'Main',
    userName: 'admin',
    fiscalYear: '2083/84',
    paymentMethod: 'नगद',
    note: '',
    feeHeadId: 'fee-1',
    feeTitle: 'मासिक शुल्क',
    billingEntity: 'Narayani',
    amount: 1007,
    membershipIncome: 1007,
    otherIncome: 0,
    receiptTotal: 1007,
    status: 'PAID',
    ...overrides,
  };
}

describe('IncomeReportTable footer totals', () => {
  const pageRows: IncomeReportRow[] = [
    makeIncomeRow({
      id: 'row-1',
      displayNumber: 1,
      receiptId: 'rec-1',
      membershipIncome: 1007,
      otherIncome: 0,
      receiptTotal: 1007,
    }),
    makeIncomeRow({
      id: 'row-2',
      displayNumber: 2,
      receiptId: 'rec-2',
      membershipIncome: 2000,
      otherIncome: 500,
      receiptTotal: 2500,
    }),
  ];

  const allRows: IncomeReportRow[] = [
    ...pageRows,
    makeIncomeRow({
      id: 'row-3',
      displayNumber: 3,
      receiptId: 'rec-3',
      membershipIncome: 3000,
      otherIncome: 250,
      receiptTotal: 3250,
    }),
  ];

  it('summarizeIncomeReportRows sums membershipIncome, otherIncome, and receiptTotal', () => {
    assert.deepEqual(summarizeIncomeReportRows(pageRows), {
      membershipIncome: 3007,
      otherIncome: 500,
      receiptTotal: 3507,
    });
    assert.deepEqual(summarizeIncomeReportRows(allRows), {
      membershipIncome: 6007,
      otherIncome: 750,
      receiptTotal: 6757,
    });
    assert.deepEqual(
      summarizeIncomeReportRows([
        makeIncomeRow({ membershipIncome: Number.NaN, otherIncome: 120, receiptTotal: 120 }),
      ]),
      {
        membershipIncome: 0,
        otherIncome: 120,
        receiptTotal: 120,
      },
    );
  });

  it('renders both page total and filtered grand total footer rows with Nepali digits and dashes', () => {
    const html = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: pageRows,
        allRows,
        visibleColumns: DEFAULT_INCOME_REPORT_COLUMNS,
        sortColumn: 'paymentDate',
        sortDirection: 'desc',
        onSort: () => undefined,
        isLoading: false,
      }),
    );

    assertContainsText(html, '<tfoot');
    assertContainsText(html, 'धनीको फोन');
    assertContainsText(html, '9800000000');
    assertContainsText(html, 'यस पृष्ठको जम्मा');
    assertContainsText(html, 'छानिएका सबै रेकर्डको जम्मा');
    assertContainsText(html, 'colSpan="7"');
    assertContainsText(html, toNepaliDigits(formatCurrency(3007)));
    assertContainsText(html, toNepaliDigits(formatCurrency(3507)));
    assertContainsText(html, toNepaliDigits(formatCurrency(6007)));
    assertContainsText(html, toNepaliDigits(formatCurrency(750)));
    assertContainsText(html, toNepaliDigits(formatCurrency(6757)));
    assertContainsText(html, '>-<');
  });

  it('adjusts footer colSpan when columns toggle and omits footer when all summary columns are hidden', () => {
    const reducedColumns: IncomeReportColumnId[] = [
      'vehicleNumber',
      'receiptNumber',
      'receiptTotal',
      'paymentDate',
    ];
    const reducedHtml = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: pageRows,
        allRows,
        visibleColumns: reducedColumns,
        sortColumn: 'paymentDate',
        sortDirection: 'desc',
        onSort: () => undefined,
        isLoading: false,
      }),
    );
    assertContainsText(reducedHtml, '<tfoot');
    assertContainsText(reducedHtml, 'colSpan="3"');

    const nonSummaryColumns: IncomeReportColumnId[] = [
      'vehicleNumber',
      'receiptNumber',
      'paymentDate',
    ];
    const hiddenFooterHtml = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: pageRows,
        allRows,
        visibleColumns: nonSummaryColumns,
        sortColumn: 'paymentDate',
        sortDirection: 'desc',
        onSort: () => undefined,
        isLoading: false,
      }),
    );
    assertExcludesText(hiddenFooterHtml, '<tfoot');
    assertExcludesText(hiddenFooterHtml, 'यस पृष्ठको जम्मा');
  });

  it('does not render footer rows while loading or when rows are empty', () => {
    const loadingHtml = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: pageRows,
        allRows,
        visibleColumns: DEFAULT_INCOME_REPORT_COLUMNS,
        sortColumn: 'paymentDate',
        sortDirection: 'desc',
        onSort: () => undefined,
        isLoading: true,
      }),
    );
    assertExcludesText(loadingHtml, '<tfoot');
    assertExcludesText(loadingHtml, 'यस पृष्ठको जम्मा');

    const emptyHtml = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: [],
        allRows: [],
        visibleColumns: DEFAULT_INCOME_REPORT_COLUMNS,
        sortColumn: 'paymentDate',
        sortDirection: 'desc',
        onSort: () => undefined,
        isLoading: false,
      }),
    );
    assertExcludesText(emptyHtml, '<tfoot');
    assertExcludesText(emptyHtml, 'यस पृष्ठको जम्मा');
  });
});
