import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { BranchMultiSelect } from '@/features/reports/components/BranchMultiSelect';
import { IncomeReportTable } from '@/features/reports/components/IncomeReportTable';
import { ReportFiltersCard } from '@/features/reports/components/ReportFiltersCard';
import {
  buildAmdaniExportRows,
  buildAmdaniExportRowsFromIncomeRows,
  createAmdaniReportTemplate,
  isMasikDurghatanaFeeTitle,
  resolveAmdaniRemarks,
} from '@/features/reports/templates/amdani-report.template';
import {
  createFeeHeadWiseReportTemplate,
  createMahasangReportTemplate,
  createVehicleCategoryReportTemplate,
  getFeeHeadWiseVatExcludedTotal,
} from '@/features/reports/templates/report-templates';
import { normalizeMahasangPostBody } from '@/features/reports/api/reports-v1.api';
import type { IncomeReportFilters, IncomeReportRow } from '@/features/reports/types/income-report';
import { sortFeeHeadReportRows } from '@/features/reports/utils/fee-head-report-sort';
import { DEFAULT_INCOME_REPORT_COLUMNS } from '@/features/reports/utils/income-report-columns';
import {
  resolveIncomeReportSortOnDateFilterChange,
  sortIncomeReportRows,
} from '@/features/reports/utils/income-report-filters';
import { filterMahasangReceipts } from '@/features/reports/utils/mahasang-report-filters';
import { resolveMemberTransactionOwners } from '@/features/reports/utils/member-transaction-report';
import { buildReportBranchOptions, buildReportUserOptions } from '@/features/reports/utils/report-filter-options';
import { normalizeServerVehicleCategoryRows } from '@/features/reports/utils/server-report-rows';
import { createQueryClient } from '@/lib/query/query-client';
import { generateReportExcelBytes } from '@/shared/report-export';
import { Role } from '@/types/auth';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

const sharedHeader = {
  organizationName: 'नारायणी यातायात व्यवसायी संघ',
  branchName: 'Main Branch',
  officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
  reportTitle: 'परीक्षण रिपोर्ट',
  reportDateRange: '२०८३/०८/०७',
  reportDateLine: '२०८३/०८/०७',
};

function makeIncomeRow(overrides: Partial<IncomeReportRow> = {}): IncomeReportRow {
  return {
    id: 'row-1',
    displayNumber: 1,
    receiptId: 'rec-1',
    billingType: 'MEMBERSHIP',
    receiptNumber: 'MAIN.10',
    paymentDate: '2026-11-23',
    billingDate: '2026-11-23',
    periodStart: '2026-11-23',
    periodEnd: '2026-12-22',
    billingMonths: 1,
    customerName: 'Owner Name',
    customerPhone: '9800000000',
    operatorName: '',
    vehicleNumber: 'BA-1-KHA-1111',
    finalDigits: '1111',
    vehicleType: 'Bus',
    branchId: 'b1',
    branchName: 'Main Branch',
    userName: 'admin',
    fiscalYear: '2083/84',
    paymentMethod: 'नगद',
    note: '',
    feeHeadId: 'fh-1',
    feeTitle: 'सदस्यता शुल्क',
    billingEntity: 'Narayani',
    amount: 1000,
    membershipIncome: 1000,
    otherIncome: 0,
    receiptTotal: 1000,
    status: 'PAID',
    ...overrides,
  };
}

describe('Milestone 4 ClickUp report fixes', () => {
  it('#4 & #22: supports chronological FIFO default when date filter active and sorts Income/FeeHeadWise cleanly', () => {
    const incomeRows = [
      makeIncomeRow({ id: 'r3', receiptId: '30', receiptNumber: 'MAIN.30', paymentDate: '2026-11-25' }),
      makeIncomeRow({ id: 'r2', receiptId: '12', receiptNumber: 'MAIN.12', paymentDate: '2026-11-23' }),
      makeIncomeRow({ id: 'r1', receiptId: '2', receiptNumber: 'MAIN.2', paymentDate: '2026-11-23' }),
    ];

    const fifoIncome = sortIncomeReportRows(incomeRows, 'paymentDate', 'asc');
    assert.deepEqual(
      fifoIncome.map((row) => row.receiptNumber),
      ['MAIN.2', 'MAIN.12', 'MAIN.30'],
    );

    const descIncome = sortIncomeReportRows(incomeRows, 'paymentDate', 'desc');
    assert.deepEqual(
      descIncome.map((row) => row.receiptNumber),
      ['MAIN.30', 'MAIN.12', 'MAIN.2'],
    );

    const feeHeadRows = [
      { receipt: { id: '30', billingDate: '2026-11-25', receiptNumber: 'MAIN.30' } },
      { receipt: { id: '12', billingDate: '2026-11-23', receiptNumber: 'MAIN.12' } },
      { receipt: { id: '2', billingDate: '2026-11-23', receiptNumber: 'MAIN.2' } },
    ];
    const fifoFeeHead = sortFeeHeadReportRows(feeHeadRows, null, { chronologicalFifo: true });
    assert.deepEqual(
      fifoFeeHead.map((row) => row.receipt.receiptNumber),
      ['MAIN.2', 'MAIN.12', 'MAIN.30'],
    );

    const incomeSource = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    assert.ok(incomeSource.includes("direction: hasDateFilter ? 'asc' : 'desc'"));
    assert.ok(incomeSource.includes('resolveIncomeReportSortOnDateFilterChange'));
    assert.ok(incomeSource.includes('const effectiveSortBy = sortState.manualOverride ? sortColumn : filters.dateBasis;'));
    assert.ok(incomeSource.includes('sortBy: effectiveSortBy'));
    assert.ok(incomeSource.includes("sortDir: sortDirection ?? 'asc'"));

    // Dynamic date filter activation switches cleared-date desc/manual sort back to chronological FIFO asc
    const clearedState = { column: 'receiptTotal' as const, direction: 'desc' as const, manualOverride: true };
    const activatedDateFilter = resolveIncomeReportSortOnDateFilterChange(
      clearedState,
      false,
      true,
      'paymentDate',
    );
    assert.deepEqual(activatedDateFilter, {
      column: 'paymentDate',
      direction: 'asc',
      manualOverride: false,
    });
    // Clearing date filter resets auto-FIFO back to desc unless user manually overrode after applying date filter
    const deactivatedAuto = resolveIncomeReportSortOnDateFilterChange(
      activatedDateFilter,
      true,
      false,
      'paymentDate',
    );
    assert.deepEqual(deactivatedAuto, {
      column: 'paymentDate',
      direction: 'desc',
      manualOverride: false,
    });
    const manualDuringDateFilter = { column: 'receiptNumber' as const, direction: 'desc' as const, manualOverride: true };
    assert.deepEqual(
      resolveIncomeReportSortOnDateFilterChange(manualDuringDateFilter, true, false, 'paymentDate'),
      manualDuringDateFilter,
    );

    const feeHeadSource = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(feeHeadSource.includes("direction: hasDateFilter ? 'asc' : 'desc'"));
    assert.ok(feeHeadSource.includes('sortFeeHeadReportRows('));
    assert.ok(feeHeadSource.includes('groupFeeHeadReportRowsByDate(pageRows, true)'));
    assert.ok(feeHeadSource.includes('manualReceiptSort'));
  });

  it('#35: supports multi-select branches in BranchMultiSelect, ReportFiltersCard, filterMahasangReceipts, and POST body', () => {
    const queryClient = createQueryClient();
    const renderBranches = (selected: string[]) => renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(BranchMultiSelect, {
          id: 'mahasang-branch',
          options: ['मुख्य शाखा', 'चितवन शाखा', 'वीरगञ्ज शाखा'],
          selected,
          onChange: () => {},
        }),
      ),
    );
    assertContainsText(renderBranches([]), 'सबै शाखा');
    assertContainsText(renderBranches(['चितवन शाखा']), 'चितवन शाखा');
    assertContainsText(renderBranches(['मुख्य शाखा', 'चितवन शाखा']), '२ शाखा छानिएको');

    const filters: IncomeReportFilters = {
      fiscalYear: '2083/84',
      branch: 'all',
      user: 'all',
      billType: 'all',
      feeHead: 'all',
      dateFrom: '',
      dateTo: '',
      dateBasis: 'paymentDate',
    };
    const cardHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ReportFiltersCard, {
          idPrefix: 'mahasang',
          filters,
          fiscalYears: ['2083/84'],
          branches: ['मुख्य शाखा', 'चितवन शाखा', 'वीरगञ्ज शाखा'],
          selectedBranches: ['चितवन शाखा', 'वीरगञ्ज शाखा'],
          onBranchesChange: () => {},
          feeHeads: [],
          isFiltered: true,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assertContainsText(cardHtml, '२ शाखा छानिएको');

    const r1 = createTestReceipt('1', { branchName: 'मुख्य शाखा' });
    const r2 = createTestReceipt('2', { branchName: 'चितवन शाखा' });
    const r3 = createTestReceipt('3', { branchName: 'वीरगञ्ज शाखा' });
    const filtered = filterMahasangReceipts([r1, r2, r3], {
      ...filters,
      vehicleTypes: [],
      branches: ['चितवन शाखा', 'वीरगञ्ज शाखा'],
    });
    assert.deepEqual(filtered.map((r) => r.id), ['2', '3']);

    assert.deepEqual(
      normalizeMahasangPostBody({ branches: [' चितवन शाखा ', 'वीरगञ्ज शाखा'], vehicleTypes: [] }),
      { branches: ['चितवन शाखा', 'वीरगञ्ज शाखा'], vehicleTypes: [] },
    );
    assert.equal(
      Object.prototype.hasOwnProperty.call(normalizeMahasangPostBody({ branches: [] }), 'branches'),
      false,
    );
  });

  it('#37: zeroes cancelled receipts in FeeHeadWise client/legacy calculation while staying compatible with live v1', () => {
    const cancelled = createTestReceipt('c-1', { status: 'CANCELLED', totalAmount: 2500 });
    assert.equal(getFeeHeadWiseVatExcludedTotal(cancelled), 0);

    const feeHeadSource = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(feeHeadSource.includes('isFeeHeadWiseHardExcluded'));
    assert.ok(feeHeadSource.includes('if (isFeeHeadWiseBillExcluded(receipt))'));
    assert.ok(feeHeadSource.includes('if (isFeeHeadWiseBillExcluded(receiptWithBranch))'));
  });

  it('#41: formats मासिक+दुर्घटना+शुल्क Kaifiyat as branchName + note in table, PDF, and Excel', async () => {
    assert.equal(isMasikDurghatanaFeeTitle('मासिक+दुर्घटना+शुल्क'), true);
    assert.equal(isMasikDurghatanaFeeTitle('मासिक दुर्घटना शुल्क'), true);
    assert.equal(isMasikDurghatanaFeeTitle('सदस्यता शुल्क'), false);

    assert.equal(
      resolveAmdaniRemarks({
        note: 'मंसिर महिनाको',
        branchName: 'चितवन शाखा',
        billingTitle: 'मासिक+दुर्घटना+शुल्क',
      }),
      'चितवन शाखा - मंसिर महिनाको',
    );
    assert.equal(
      resolveAmdaniRemarks({
        note: '',
        branchName: 'चितवन शाखा',
        billingTitle: 'मासिक दुर्घटना शुल्क',
      }),
      'चितवन शाखा',
    );
    // FE-24: non-masik-durghatana billingTitle ignores itemTitles so branch does not leak into सामान्य/other rows
    assert.equal(
      resolveAmdaniRemarks({
        note: '',
        branchName: 'चितवन शाखा',
        itemTitles: ['मासिक दुर्घटना शुल्क'],
      }),
      '-',
    );
    assert.equal(
      resolveAmdaniRemarks({
        note: 'नियमित टिप्पणी',
        branchName: 'चितवन शाखा',
        billingTitle: 'सदस्यता शुल्क',
      }),
      'नियमित टिप्पणी',
    );

    const r1 = createTestReceipt('41-1', { branchName: 'Birgunj' });
    r1.bill.content.note = 'टिप्पणी १';
    r1.bill.content.items = [
      { feeHeadId: 'fh-m', title: 'मासिक दुर्घटना शुल्क', billingEntityId: '1', billingEntity: 'E', ruleId: '1', amount: 1500 },
    ];
    const r2 = createTestReceipt('41-2', { branchName: 'Hetauda' });
    r2.bill.content.note = '';
    r2.bill.content.items = [
      { feeHeadId: 'fh-m', title: 'मासिक दुर्घटना शुल्क', billingEntityId: '1', billingEntity: 'E', ruleId: '1', amount: 1500 },
    ];
    const exportRows = buildAmdaniExportRows([r1, r2], undefined, { billingTitle: 'मासिक+दुर्घटना+शुल्क' });
    assert.equal(exportRows[0].remarks, 'Birgunj - टिप्पणी १');
    assert.equal(exportRows[1].remarks, 'Hetauda');

    const serverExportRows = buildAmdaniExportRowsFromIncomeRows(
      [makeIncomeRow({ branchName: 'Pathlaiya', note: 'बैंक जम्मा', feeTitle: 'मासिक दुर्घटना शुल्क' })],
      { billingTitle: 'मासिक दुर्घटना शुल्क' },
    );
    assert.equal(serverExportRows[0].remarks, 'Pathlaiya - बैंक जम्मा');
    const nonSpecialServerRows = buildAmdaniExportRowsFromIncomeRows(
      [makeIncomeRow({ branchName: 'Pathlaiya', note: 'बैंक जम्मा', feeTitle: 'सदस्यता शुल्क' })],
    );
    assert.equal(nonSpecialServerRows[0].remarks, 'बैंक जम्मा');

    const template = createAmdaniReportTemplate({ header: sharedHeader, filename: 'amdani-kaifiyat' });
    const excelXml = new TextDecoder().decode(generateReportExcelBytes(template, exportRows));
    assert.ok(excelXml.includes('Birgunj - टिप्पणी १'));
    assert.ok(excelXml.includes('Hetauda'));
  });

  it('#51: resolveMemberTransactionOwners prioritizes fresh tqmsOwners and memberVehicleOwners over stale receiptOwners', () => {
    // Owner changed in TQMS to 1 new owner while old receipt still had 2 old owners
    const updatedSingle = resolveMemberTransactionOwners({
      receiptOwnerName: 'Old Receipt Dhani',
      receiptOperatorName: 'Old Receipt Sanchalak',
      memberVehicleDhaniName: 'Old Cached Dhani',
      tqmsOwners: [{ Name: 'Updated TQMS Owner' }],
    });
    assert.equal(updatedSingle.hasMultipleOwners, false);
    assert.equal(updatedSingle.dhaniName, 'Updated TQMS Owner');
    assert.equal(updatedSingle.sanchalakName, '');

    // Owner changed in TQMS to 2 new owners
    const updatedTwo = resolveMemberTransactionOwners({
      receiptOwnerName: 'Old Receipt Dhani',
      receiptOperatorName: 'Old Receipt Sanchalak',
      tqmsOwners: [{ Name: 'New TQMS Sanchalak' }, { Name: 'New TQMS Dhani' }],
    });
    assert.equal(updatedTwo.hasMultipleOwners, true);
    assert.equal(updatedTwo.sanchalakName, 'New TQMS Sanchalak');
    assert.equal(updatedTwo.dhaniName, 'New TQMS Dhani');

    // No TQMS owners loaded yet -> updated MemberVehicle overrides stale receipt owners
    const updatedMemberVehicle = resolveMemberTransactionOwners({
      receiptOwnerName: 'Old Receipt Dhani',
      receiptOperatorName: 'Old Receipt Sanchalak',
      memberVehicleDhaniName: 'Fresh Member Vehicle Owner',
      tqmsOwners: null,
    });
    assert.equal(updatedMemberVehicle.hasMultipleOwners, false);
    assert.equal(updatedMemberVehicle.dhaniName, 'Fresh Member Vehicle Owner');
  });

  it('#54 & #61: merges systemBranches + serverBranches for Admin, merges serverUsers, and enforces User filter hiding', () => {
    const branches = buildReportBranchOptions({
      systemBranches: [
        { id: '1', code: 'MAIN', name: 'मुख्य शाखा', status: 'ACTIVE' },
        { id: '2', code: 'CHT', name: 'चितवन शाखा', status: 'ACTIVE' },
        { id: '3', code: 'BRG', name: 'वीरगञ्ज शाखा', status: 'ACTIVE' },
        { id: '4', code: 'OLD', name: 'बन्द शाखा', status: 'INACTIVE' },
      ],
      serverBranches: ['MAIN', 'चितवन शाखा'],
      authUser: { id: 'a1', email: 'admin@test.com', name: 'Admin', role: Role.Admin },
    });
    assert.deepEqual(branches, ['चितवन शाखा', 'बन्द शाखा', 'मुख्य शाखा', 'वीरगञ्ज शाखा']);

    const users = buildReportUserOptions({
      systemUsers: [
        { name: 'Admin User', email: 'admin@test.com', branchId: '1', branchName: 'मुख्य शाखा' },
      ],
      serverUsers: ['Branch Cashier', 'Admin User'],
      selectedBranch: 'all',
    });
    assert.deepEqual(users, ['Admin User', 'Branch Cashier']);

    const feeHeadSource = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(feeHeadSource.includes('showBranchFilter={canShowBranchFilter}'));
    assert.ok(feeHeadSource.includes('showUserFilter={canShowUserFilter}'));

    const vehicleCatSource = readWorkspaceFile('features', 'reports', 'components', 'VehicleCategoryReportPage.tsx');
    assert.ok(vehicleCatSource.includes('showBranchFilter={branchBehavior.showBranchFilter}'));

    const incomeSource = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    assert.ok(incomeSource.includes('showBranchFilter={branchBehavior.showBranchFilter}'));
    assert.ok(incomeSource.includes('showUserFilter={canShowUserFilter}'));

    const mahasangSource = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
    assert.ok(mahasangSource.includes('showBranchFilter={!branchScope.isAssignedBranchUser && showBranchFilter}'));
  });

  it('#65 & #70: includes English finalDigits in VehicleCategory exports, extracts nested route permit expiry, formats integer Excel columns, and renders server grand total in IncomeReportTable', () => {
    const vcTemplateDefaultFinalDigits = createVehicleCategoryReportTemplate({
      header: sharedHeader,
      visibleColumns: ['serial', 'vehicleNumber', 'route', 'routePermitExpiry', 'total', 'periodMonths'],
    });
    assert.deepEqual(
      vcTemplateDefaultFinalDigits.columns.map((c) => c.id),
      ['serial', 'vehicleNumber', 'finalDigits', 'route', 'routePermitExpiry', 'total', 'periodMonths'],
    );
    const vcTemplate = createVehicleCategoryReportTemplate({
      header: sharedHeader,
      visibleColumns: ['serial', 'vehicleNumber', 'route', 'routePermitExpiry', 'total', 'periodMonths'],
      includeFinalDigits: true,
    });
    assert.deepEqual(
      vcTemplate.columns.map((c) => c.id),
      ['serial', 'vehicleNumber', 'finalDigits', 'route', 'routePermitExpiry', 'total', 'periodMonths'],
    );
    const vcRow = {
      vehicleNumber: 'NA-6-KHA-0123',
      finalDigits: '०१२३',
      vehicleType: 'Truck',
      route: 'Hetauda - Birgunj',
      routePermitExpiry: '२०८४/०२/१०',
      ownerName: 'Owner',
      operatorName: '',
      note: '',
      receiptNumber: 'MAIN.1',
      membershipIncome: 1000,
      otherIncome: 0,
      total: 1000,
      periodMonths: 3,
      paymentMethod: 'नगद',
      billingDate: '2026-11-23',
      periodStart: '2026-11-23',
      periodEnd: '2027-02-23',
    };
    const finalDigitsCol = vcTemplate.columns.find((c) => c.id === 'finalDigits');
    assert.equal(finalDigitsCol?.pdfValue(vcRow, 0), '0123');
    assert.equal(finalDigitsCol?.excelValue?.(vcRow, 0), '0123');

    const vcExcelXml = new TextDecoder().decode(generateReportExcelBytes(vcTemplate, [vcRow]));
    assert.ok(vcExcelXml.includes('अन्तिम अङ्क'));
    assert.ok(vcExcelXml.includes('0123'));
    assert.match(vcExcelXml, /<c r="A\d+" t="n" s="14"><v>1<\/v><\/c>/u);
    assert.match(vcExcelXml, /<c r="G\d+" t="n" s="14"><v>3<\/v><\/c>/u);

    const normalizedVc = normalizeServerVehicleCategoryRows([
      {
        receiptId: 'vc-1',
        receiptNumber: 'MAIN.1',
        vehicleNumber: 'BA-1-KHA-1111',
        routePermit: { route: 'Kathmandu - Pokhara', expiryBs: '2084-01-15' },
      },
    ]);
    assert.equal(normalizedVc[0].route, 'Kathmandu - Pokhara');
    assert.equal(normalizedVc[0].routePermitExpiry, '२०८४/०१/१५');

    const fhTemplate = createFeeHeadWiseReportTemplate({
      header: sharedHeader,
      visibleFeeHeads: [],
      allFeeHeads: [],
    });
    assert.equal(fhTemplate.columns.find((c) => c.id === 'serial')?.excelNumFmt, 'integer');

    const mahasangTemplate = createMahasangReportTemplate({
      header: sharedHeader,
      visibleColumns: ['vehicleNumber', 'finalDigits', 'periodMonths'],
      columnLabels: {
        vehicleNumber: 'गाडी नं.',
        finalDigits: 'अन्तिम अङ्क',
        previousVehicleNumber: 'पुरानो गाडी नं.',
        vehicleType: 'सवारी प्रकार',
        ownerName: 'धनीको नाम',
        ownerPhone: 'धनीको फोन',
        note: 'कैफियत',
        receiptNumber: 'रसिद नं.',
        membershipIncome: 'सदस्यताबाट',
        otherIncome: 'अन्य आम्दानी',
        total: 'जम्मा',
        periodMonths: 'अवधि महिना',
        paymentMethod: 'भुक्तानी तरिका',
        billingDate: 'का. मिति',
        periodStart: 'देखि',
        periodEnd: 'सम्म',
      },
    });
    assert.equal(mahasangTemplate.columns.find((c) => c.id === 'serial')?.excelNumFmt, 'integer');
    assert.equal(mahasangTemplate.columns.find((c) => c.id === 'periodMonths')?.excelNumFmt, 'integer');

    const amdaniTemplate = createAmdaniReportTemplate({ header: sharedHeader, filename: 'amdani' });
    const amdaniFinalDigits = amdaniTemplate.columns.find((col) => col.id === 'finalDigits');
    assert.equal(Boolean(amdaniFinalDigits?.pdfHidden), false);
    assert.equal(amdaniTemplate.header.metaAlign, 'center');
    assert.equal(amdaniTemplate.columns.find((c) => c.id === 'transactionDate')?.align, 'center');
    assert.equal(amdaniTemplate.columns.find((c) => c.id === 'periodStart')?.align, 'center');
    assert.equal(amdaniTemplate.columns.find((c) => c.id === 'periodEnd')?.align, 'center');

    const tableHtml = renderComponentHtml(
      createElement(IncomeReportTable, {
        rows: [makeIncomeRow({ membershipIncome: 1000, otherIncome: 0, receiptTotal: 1000 })],
        summaryTotals: { membershipIncome: 5000, otherIncome: 1250, receiptTotal: 6250 },
        visibleColumns: DEFAULT_INCOME_REPORT_COLUMNS,
        sortColumn: 'paymentDate',
        sortDirection: 'asc',
        onSort: () => undefined,
        isLoading: false,
      }),
    );
    assertContainsText(tableHtml, toNepaliDigits(formatCurrency(1000)));
    assertContainsText(tableHtml, toNepaliDigits(formatCurrency(5000)));
    assertContainsText(tableHtml, toNepaliDigits(formatCurrency(1250)));
    assertContainsText(tableHtml, toNepaliDigits(formatCurrency(6250)));
  });
});
