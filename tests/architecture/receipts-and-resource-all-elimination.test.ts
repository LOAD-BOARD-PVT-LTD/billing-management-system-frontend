import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildBillsListQueryParams } from '@/features/receipts/api/bills-list.api';
import { receiptsKeys } from '@/lib/query/query-keys';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Receipts single-page server pagination & Resource/all elimination guards', () => {
  test('buildBillsListQueryParams normalizes default page-1 and filtered/sorted query keys deterministically', () => {
    const defaultParams = buildBillsListQueryParams({
      page: 1,
      pageSize: 50,
      fiscalYear: '2083/84',
      search: undefined,
      branch: 'all',
      user: 'all',
      status: 'all',
      dateFrom: '',
      dateTo: '',
      sortBy: undefined,
      sortDir: undefined,
    });
    assert.deepEqual(defaultParams, {
      page: 1,
      pageSize: 50,
      fiscalYear: '2083/84',
    });
    assert.deepEqual(
      receiptsKeys.projectedList(defaultParams),
      ['bills', 'list', { page: 1, pageSize: 50, fiscalYear: '2083/84' }],
    );

    const sortedAndFilteredParams = buildBillsListQueryParams({
      page: 2,
      pageSize: 25,
      fiscalYear: '2083/84',
      search: 'CIT.101',
      branch: 'Pokhara',
      sortBy: 'totalAmount',
      sortDir: 'desc',
      includeFilterOptions: false,
    });
    assert.deepEqual(sortedAndFilteredParams, {
      page: 2,
      pageSize: 25,
      fiscalYear: '2083/84',
      branch: 'Pokhara',
      search: 'CIT.101',
      sortBy: 'totalAmount',
      sortDir: 'desc',
      includeFilterOptions: false,
    });

    const partialSortParams = buildBillsListQueryParams({
      page: 1,
      pageSize: 50,
      fiscalYear: 'all',
      sortBy: 'receiptNumber',
    });
    assert.deepEqual(partialSortParams, {
      page: 1,
      pageSize: 50,
    });
  });

  test('ReceiptList never auto-loads all pages on mount/sort/search and deduplicates filterOptions & Resource/all calls', () => {
    const receiptList = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptList.tsx');
    assert.equal(receiptList.includes('shouldLoadFullDataset'), false);
    assert.equal(receiptList.includes('fullDatasetQuery'), false);
    assert.equal(receiptList.includes('projectedSearchNeedsFallback'), false);
    assert.ok(receiptList.includes('sortBy: hasActiveSort ? sortColumn : undefined'));
    assert.ok(receiptList.includes('sortDir: hasActiveSort ? (sortDirection ?? undefined) : undefined'));
    assert.ok(receiptList.includes('needsSeparateFilterOptions'));
    assert.ok(receiptList.includes('useBranches({ requireCompleteDetails: false })'));
    assert.ok(receiptList.includes('enabled: showUserFilter && canReadReceipts'));
    assert.ok(receiptList.includes('resolveReceiptApiUserFilter(filters.user, users, serverUsers)'));

    const fetchAllMatches = receiptList.match(/fetchAllBillsList\(/gu) ?? [];
    assert.ok(fetchAllMatches.length >= 1, 'Expected fetchAllBillsList to remain available for manual Excel export');
    const exportStartIndex = receiptList.indexOf('const handleExportExcel = async () =>');
    assert.ok(exportStartIndex > 0);
    const beforeExport = receiptList.slice(0, exportStartIndex);
    assert.equal(
      beforeExport.includes('fetchAllBillsList('),
      false,
      'fetchAllBillsList must NEVER be invoked outside handleExportExcel',
    );
  });

  test('useDownloadReceipt and usePrintReceipt defer BillingEntityResource fallback until click', () => {
    const downloadHook = readWorkspaceFile('features', 'receipts', 'hooks', 'use-download-receipt.ts');
    const printHook = readWorkspaceFile('features', 'receipts', 'hooks', 'use-print-receipt.ts');
    assert.ok(downloadHook.includes('useBillingEntities({ enabled: false })'));
    assert.ok(printHook.includes('useBillingEntities({ enabled: false })'));
  });

  test('redundant read/UserResource/all, read_all/VehicleTypes, and VehicleResource stream callers are gated cleanly', () => {
    const reportHeader = readWorkspaceFile('features', 'reports', 'hooks', 'use-report-header-details.ts');
    assert.ok(reportHeader.includes('useBootstrapContext'));
    assert.ok(reportHeader.includes('enabled: !bootstrapLoading && !bootstrap && !hasKnownBranch'));

    const incomeReport = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    assert.ok(incomeReport.includes('useUsers({ enabled: shouldRunLegacy })'));

    const mahasangReport = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
    assert.ok(mahasangReport.includes('useUsers({ enabled: shouldRunLegacy })'));
    assert.ok(mahasangReport.includes('useVehicleTypes({ enabled: needsVehicleTypesFallback })'));

    const compliancePage = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.equal(compliancePage.includes('useTqmsVehicleTypes(true)'), false);
    assert.ok(compliancePage.includes('useTqmsVehicleTypes(needsTqmsVehicleTypes)'));
    assert.ok(compliancePage.includes('enabled: shouldRunLegacy && !authUser?.branchId?.trim() && !bootstrapBranchId'));

    const billingWorkspace = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
    assert.equal(billingWorkspace.includes('useVehicleTypes('), false);
    assert.ok(billingWorkspace.includes('useVehicleBlacklist({ enabled: Boolean(selectedVehicle) })'));
    assert.ok(billingWorkspace.includes('enabled: !bootstrapLoading && !bootstrap'));

    const generalBilling = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx');
    assert.ok(generalBilling.includes('enabled: !bootstrapLoading && !bootstrap && !authUser?.branchId?.trim()'));

    const fiscalYearMgmt = readWorkspaceFile('features', 'settings', 'components', 'FiscalYearManagement.tsx');
    assert.ok(fiscalYearMgmt.includes('enabled: !bootstrapLoading && !bootstrap && !authUser?.name?.trim()'));

    const mahasangSettings = readWorkspaceFile('features', 'settings', 'components', 'MahasangReportSettingsControl.tsx');
    assert.ok(mahasangSettings.includes('useMemberVehicleResourceList(needsLegacyMemberVehicles)'));

    const tqmsSync = readWorkspaceFile('features', 'settings', 'components', 'TqmsDataSyncControl.tsx');
    assert.ok(tqmsSync.includes('useVehiclesProjectedList('));
    assert.ok(tqmsSync.includes('useMemberVehicles(shouldRunLegacyVehicles)'));

    const memberTxnReport = readWorkspaceFile('features', 'reports', 'components', 'MemberTransactionReportPage.tsx');
    assert.equal(memberTxnReport.includes('useMembers('), false);
    assert.equal(memberTxnReport.includes('useVehicleBlacklist('), false);
  });
});
