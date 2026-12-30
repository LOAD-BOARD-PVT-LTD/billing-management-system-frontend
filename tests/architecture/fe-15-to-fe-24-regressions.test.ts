import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  DEFAULT_USER_PERMISSION_CATALOG,
} from '@/features/administration/users/components/UserPermissionConfigPanel';
import { evaluatePermission, normalizePermissionsResponse } from '@/features/permissions';
import { fetchAllBillsList, normalizeBillsListPayload } from '@/features/receipts/api/bills-list.api';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import {
  canMutateReceiptInBranch,
  resolveReceiptActionPermissions,
} from '@/features/receipts/utils/receipt-permissions';
import { createReceiptsExportTemplate } from '@/features/receipts/utils/receipt-export';
import { normalizeReceiptApiSearchQuery } from '@/features/receipts/utils/receipt-search';
import { ReconciliationDecisionOptions } from '@/features/reconciliation/components/ReconciliationDecisionOptions';
import { mapEvaluateResponseToLookupResult } from '@/features/reconciliation/hooks/useVehicleReconciliation';
import { parseEvaluateReconciliationResponse } from '@/features/reconciliation/schemas/reconciliation-v2.schema';
import {
  buildAmdaniExportRows,
  resolveAmdaniRemarks,
} from '@/features/reports/templates/amdani-report.template';
import {
  groupFeeHeadReportRowsByDate,
  sortFeeHeadReportRows,
} from '@/features/reports/utils/fee-head-report-sort';
import { buildUpdatedIncomeReportSearchParams } from '@/features/reports/utils/income-report-filters';
import { resolveReportBranchScope } from '@/features/reports/utils/report-branch-scope';
import { buildReportBranchOptions, buildReportUserOptions } from '@/features/reports/utils/report-filter-options';
import { buildMahasangRows } from '@/features/reports/utils/summary-reports';
import { apiClient } from '@/lib/api/client';
import { generateReportExcelBytes } from '@/shared/report-export';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('FE-15 to FE-24 regressions & conflict resolutions', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  test('FE-15: bills-list/resource normalize VOID/DELETED/AMENDED/ROLLED_BACK to CANCELLED, strip Devanagari FY prefix, and paginate past short pages', async () => {
    for (const rawStatus of ['VOID', 'DELETED', 'AMENDED', 'ROLLED_BACK', 'CANCELLED']) {
      const normalizedPage = normalizeBillsListPayload({
        rows: [{ id: '1', receiptNumber: 'MAIN.1', status: rawStatus }],
        total: 1,
        page: 1,
        pageSize: 20,
      });
      assert.equal(normalizedPage?.rows[0]?.status, 'CANCELLED');

      const parsedResource = parseBillResource({
        id: 1,
        resource_name: 'BillResource',
        inner_content: {
          status: rawStatus,
          fiscalYear: '2083/84',
          billingDate: '2026-12-20',
          items: [],
          branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
          vehicle: { id: 'v1', vehicleNumber: 'BA-1-KA-1111' },
        },
      });
      assert.equal(parsedResource.status, 'CANCELLED');
    }

    assert.equal(normalizeReceiptApiSearchQuery('२०८३/८४-बिग.४७२'), 'बिग.472');

    const requestedPages: number[] = [];
    apiClient.get = async <T>(url: string): Promise<T> => {
      const parsed = new URL(url, 'http://localhost');
      const pageNum = Number(parsed.searchParams.get('page') ?? '1');
      requestedPages.push(pageNum);
      if (pageNum === 1) {
        return {
          rows: [{ id: '1', receiptNumber: 'MAIN.1', status: 'PAID' }], // short page (< pageSize 200)
          total: 201,
          page: 1,
          pageSize: 200,
        } as T;
      }
      return {
        rows: [{ id: '2', receiptNumber: 'MAIN.2', status: 'PAID' }],
        total: 201,
        page: 2,
        pageSize: 200,
      } as T;
    };

    const allRows = await fetchAllBillsList({});
    assert.deepEqual(requestedPages, [1, 2]);
    assert.deepEqual(allRows.map((r) => r.id), ['1', '2']);
  });

  test('FE-16 (C4): Receipts Excel export omits duplicate misaligned कुल रकम summary footer while preserving aligned totalsRow', () => {
    const template = createReceiptsExportTemplate(['receiptNumber', 'vehicleNumber', 'totalAmount'], '2083/84');
    const receipts = [createTestReceipt('1', { totalAmount: 1500 })];
    const xml = new TextDecoder().decode(generateReportExcelBytes(template, receipts));

    assert.ok(xml.includes('जम्मा रसिद: १ वटा'));
    assert.ok(xml.includes('जम्मा'));
    const summaryFooterItems = template.summaryFooter?.(receipts) ?? [];
    assert.equal(summaryFooterItems.some((item) => item.label === 'कुल रकम'), false);
  });

  test('FE-18 (C1): Operator/Cashier cannot mutate others receipts, ALL_BRANCHES override is view-only, and UserPermissionConfigPanel clears write/SMS on ALL_BRANCHES', () => {
    const defaultUser = normalizePermissionsResponse(null, {
      role: 'User',
      tenantId: 't1',
      branchId: '1',
    });
    assert.equal(evaluatePermission(defaultUser, { resource: 'BillResource', action: 'READ' }), true);

    const operatorReceipt = createTestReceipt('11', { branchName: 'Main Branch' });
    operatorReceipt.bill.content.branch.id = '1';
    operatorReceipt.bill.content.createdBy = { id: '99', name: 'Other Staff', username: 'other@test.com' };

    const operatorWithRepair = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        role: 'Operator',
        status: 'ACTIVE',
        hasUserOverride: true,
        branchScope: 'OWN_BRANCH',
        branchIds: ['1'],
        allow: { BillResource: ['CREATE', 'READ', 'UPDATE', 'REPAIR_INVOICE', 'VOID', 'DELETE'] },
      },
      { role: 'Operator', branchId: '1' },
    );
    const otherUserAccess = resolveReceiptActionPermissions({
      receipt: operatorReceipt,
      permissions: operatorWithRepair,
      user: { id: '20', email: 'op@test.com', name: 'Op One', role: 'Operator', branchId: '1' },
      branches: [{ id: '1', code: 'MAIN', name: 'Main Branch' }],
    });
    assert.equal(otherUserAccess.canRead, true);
    assert.equal(otherUserAccess.canUpdate, false);
    assert.equal(otherUserAccess.canVoid, false);
    assert.equal(otherUserAccess.canDelete, false);

    assert.equal(
      canMutateReceiptInBranch(
        operatorReceipt,
        operatorWithRepair,
        { role: 'Operator', branchId: '2' },
        [{ id: '1', code: 'MAIN', name: 'Main Branch' }],
      ),
      false,
    );

    const panelSource = readWorkspaceFile(
      'features',
      'administration',
      'users',
      'components',
      'UserPermissionConfigPanel.tsx',
    );
    assert.ok(panelSource.includes('!isAdminOrSuperAdminRole(selectedRole)'));
    assert.ok(panelSource.includes("isOrgScopeNonAdminViewOnly && item.key === 'SettingResource:MANAGE_SMS'"));
  });

  test('FE-19: VehicleResource:RECONCILE is in catalog and ReconciliationDecisionOptions disables UPDATE_TQMS when canReconcile is false', () => {
    const vehicleRes = DEFAULT_USER_PERMISSION_CATALOG.find((r) => r.resource === 'VehicleResource');
    assert.ok(vehicleRes?.actions.includes('RECONCILE'));

    const disabledHtml = renderComponentHtml(
      createElement(ReconciliationDecisionOptions, {
        selectedOption: 'UPDATE_TQMS',
        canReconcile: false,
        onSelect: () => {},
      }),
    );
    assertContainsText(disabledHtml, 'aria-disabled="true"');

    const enabledHtml = renderComponentHtml(
      createElement(ReconciliationDecisionOptions, {
        selectedOption: 'KEEP_BILLING',
        canReconcile: true,
        onSelect: () => {},
      }),
    );
    assertContainsText(enabledHtml, 'aria-pressed="true"');

    const viewSource = readWorkspaceFile(
      'features',
      'reconciliation',
      'components',
      'VehicleReconciliationView.tsx',
    );
    assert.ok(viewSource.includes("if (option === 'UPDATE_TQMS' && !canReconcile)"));
    assert.ok(viewSource.includes('VehicleResource:RECONCILE'));
  });

  test('FE-19: mapEvaluateResponseToLookupResult preserves evaluation.permissions.canReconcile and BillingWorkspace consumes it', () => {
    const evaluation = parseEvaluateReconciliationResponse({
      success: true,
      status: 'RECONCILIATION_REQUIRED',
      vehicleResourceId: 'vr-1',
      version: 3,
      tqmsFingerprint: 'fp-1',
      permissions: {
        canReconcile: false,
        canConfirmNumberChange: true,
        canChangeOwner: false,
        missingPermissions: ['VehicleResource:RECONCILE'],
      },
      diffs: [
        { key: 'ownerName', label: 'धनीको नाम', billingValue: 'Old', tqmsValue: 'New', isChanged: true },
      ],
      billingVehicle: { vehicleNumber: 'BA-1-KA-1111', ownerName: 'Old', tqmsVehicleId: '10' },
      tqmsVehicle: { vehicleNumber: 'BA-1-KA-1111', ownerName: 'New', tqmsVehicleId: '10' },
    });
    const lookup = mapEvaluateResponseToLookupResult(evaluation);
    const v2 = lookup.v2 as Record<string, unknown> | undefined;
    const resolvedCanReconcile = typeof v2?.canReconcile === 'boolean'
      ? v2.canReconcile
      : (v2?.permissions as Record<string, unknown> | undefined)?.canReconcile;
    assert.equal(resolvedCanReconcile, false);

    const workspaceSource = readWorkspaceFile(
      'features',
      'billing',
      'components',
      'create-bill',
      'BillingWorkspace.tsx',
    );
    assert.ok(
      workspaceSource.includes('reconciliationData.v2?.canReconcile')
      || workspaceSource.includes('reconciliationData.v2?.permissions'),
    );
  });

  test('FE-20: use-url-query-state uses custom url-query-change sync, GlobalSearch gates admin groups, and SidebarNav suppresses fallback while loading', () => {
    const urlHookSource = readWorkspaceFile('hooks', 'use-url-query-state.ts');
    assert.equal(urlHookSource.includes("import { usePathname, useSearchParams }"), false);
    assert.equal(urlHookSource.includes("import { useSearchParams }"), false);
    assert.ok(urlHookSource.includes('url-query-change'));

    const globalSearchSource = readWorkspaceFile('components', 'common', 'GlobalSearch.tsx');
    assert.ok(globalSearchSource.includes("setDebouncedSearch('')"));
    assert.ok(globalSearchSource.includes('closeAndReset()'));
    assert.ok(globalSearchSource.includes("canAccessRoute('/dashboard/billing-rules', permissions)"));

    const sidebarSource = readWorkspaceFile('components', 'common', 'layout', 'SidebarNav.tsx');
    assert.ok(sidebarSource.includes('isLoading: permissionsLoading'));
    assert.ok(sidebarSource.includes('!permissionsLoading'));
  });

  test('FE-21 (C5): cross-FY date update relaxes pinned fiscalYear to all and Mahasangh clamps GENERAL/1-day/merged periodMonths', () => {
    const refDate = new Date(2026, 10, 28); // FY 2083/84
    const updated = buildUpdatedIncomeReportSearchParams(
      new URLSearchParams(),
      'dateFrom',
      '2025-10-01', // FY 2082/83
      refDate,
    );
    assert.equal(updated.get('fiscalYear'), 'all');

    const oneTimeMembership = createTestReceipt('g1', {
      billingType: 'MEMBERSHIP',
      vehicleNumber: 'NA-6-KHA-1001',
      billingDate: '2026-11-10',
      totalAmount: 500,
    });
    oneTimeMembership.bill.content.vehicle.id = 'v-ot';
    oneTimeMembership.bill.content.vehicle.vehicleNumber = 'NA-6-KHA-1001';
    oneTimeMembership.bill.content.billingMonths = 1;
    oneTimeMembership.bill.content.periodStart = '2026-11-10';
    oneTimeMembership.bill.content.periodEnd = '2026-11-10';
    oneTimeMembership.bill.content.items = [
      {
        feeHeadId: 'fh-1',
        title: 'One Time',
        billingEntityId: '1',
        billingEntity: 'Sangh',
        ruleId: 'r1',
        amount: 500,
        frequency: 'ONE_TIME',
      },
    ];

    const oneDayMembership = createTestReceipt('m1', {
      billingType: 'MEMBERSHIP',
      vehicleNumber: 'NA-6-KHA-1002',
      billingDate: '2026-11-11',
      totalAmount: 1000,
    });
    oneDayMembership.bill.content.vehicle.id = 'v-1d';
    oneDayMembership.bill.content.vehicle.vehicleNumber = 'NA-6-KHA-1002';
    oneDayMembership.bill.content.billingMonths = 1;
    oneDayMembership.bill.content.periodStart = '2026-11-11';
    oneDayMembership.bill.content.periodEnd = '2026-11-11';

    const twoMonthA = createTestReceipt('m2', {
      billingType: 'MEMBERSHIP',
      billingDate: '2026-08-01',
      totalAmount: 2000,
    });
    twoMonthA.bill.content.vehicle.id = 'v-agg';
    twoMonthA.bill.content.vehicle.vehicleNumber = 'NA-6-KHA-5555';
    twoMonthA.bill.content.billingMonths = 2;
    twoMonthA.bill.content.periodStart = '2026-08-01';
    twoMonthA.bill.content.periodEnd = '2026-09-30';

    const twoMonthB = createTestReceipt('m3', {
      billingType: 'MEMBERSHIP',
      billingDate: '2026-08-01',
      totalAmount: 2000,
    });
    twoMonthB.bill.content.vehicle.id = 'v-agg';
    twoMonthB.bill.content.vehicle.vehicleNumber = 'NA-6-KHA-5555';
    twoMonthB.bill.content.billingMonths = 2;
    twoMonthB.bill.content.periodStart = '2026-08-01';
    twoMonthB.bill.content.periodEnd = '2026-09-30';

    const mahasangRows = buildMahasangRows([oneTimeMembership, oneDayMembership, twoMonthA, twoMonthB], [], {
      aggregateByVehicle: true,
    });
    const oneTimeRow = mahasangRows.find((r) => r.receiptNumber === 'MAIN.g1');
    const oneDayRow = mahasangRows.find((r) => r.receiptNumber === 'MAIN.m1');
    const mergedRow = mahasangRows.find((r) => r.vehicleNumber === 'NA-6-KHA-5555');

    assert.equal(oneTimeRow?.periodMonths, 0);
    assert.equal(oneDayRow?.periodMonths, 0);
    assert.equal(mergedRow?.periodMonths, 3); // clamped to 3 BS calendar months, not summed 2+2=4

    const mahasangSource = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
    assert.ok(mahasangSource.includes('buildMahasangFilterOptions'));
    assert.ok(mahasangSource.includes('mahasangSettings.settings'));
  });

  test('FE-22: sortFeeHeadReportRows respects manualReceiptSort globally and groupFeeHeadReportRowsByDate preserves order', () => {
    const rows = [
      { receipt: { id: '1', billingDate: '2026-11-20', receiptNumber: 'MAIN.30' } },
      { receipt: { id: '2', billingDate: '2026-11-25', receiptNumber: 'MAIN.5' } },
      { receipt: { id: '3', billingDate: '2026-11-22', receiptNumber: 'MAIN.12' } },
    ];
    const manualAsc = sortFeeHeadReportRows(rows, 'asc', { manualReceiptSort: true });
    assert.deepEqual(manualAsc.map((r) => r.receipt.receiptNumber), ['MAIN.5', 'MAIN.12', 'MAIN.30']);

    const groups = groupFeeHeadReportRowsByDate(manualAsc, true);
    assert.deepEqual(groups.map((g) => g.date), ['2026-11-25', '2026-11-22', '2026-11-20']);
  });

  test('FE-23: report-branch-scope enforces branch lock for Operator/Cashier, and report-filter-options preserves INACTIVE branches & serverUsers', () => {
    const opPermissions = normalizePermissionsResponse(
      { schemaVersion: '1.0', role: 'Operator', status: 'ACTIVE', branchIds: ['6'], allow: { ReportResource: ['READ'] } },
      { role: 'Operator', branchId: '6' },
    );
    const scope = resolveReportBranchScope({
      user: { id: '9', name: 'Op', email: 'op@test.com', role: 'Operator', branchId: '6' },
      permissions: opPermissions,
      branches: [{ id: '6', code: 'LAL', name: 'Lalitpur' }],
      isReady: true,
    });
    assert.equal(scope.isAssignedBranchUser, true);
    assert.equal(scope.branchName, 'Lalitpur');

    const branchOpts = buildReportBranchOptions({
      systemBranches: [
        { id: '1', code: 'A', name: 'Active Branch', status: 'ACTIVE' },
        { id: '2', code: 'I', name: 'Inactive Branch', status: 'INACTIVE' },
      ],
      authUser: { id: '1', name: 'Super', email: 's@test.com', role: 'SuperAdmin' },
    });
    assert.deepEqual(branchOpts, ['Active Branch', 'Inactive Branch']);

    const scopedUsers = buildReportUserOptions({
      systemUsers: [],
      serverUsers: ['Cashier A', 'Cashier B'],
      selectedBranch: 'Active Branch',
    });
    assert.deepEqual(scopedUsers, ['Cashier A', 'Cashier B']);
  });

  test('FE-24: Amdani zero-amounts non-PAID bills, prevents branch leak from itemTitles, and gates phone hydration on missing key', () => {
    assert.equal(
      resolveAmdaniRemarks({ note: 'Note', branchName: 'Birgunj', itemTitles: ['मासिक दुर्घटना शुल्क'] }),
      'Note',
    );
    const cancelled = createTestReceipt('c1', { status: 'CANCELLED', totalAmount: 2500 });
    const exportRows = buildAmdaniExportRows([cancelled]);
    assert.equal(exportRows[0]?.totalAmount, 0);
    assert.equal(exportRows[0]?.membershipAmount, 0);
    assert.equal(exportRows[0]?.otherAmount, 0);

    const incomeSource = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    assert.ok(incomeSource.includes('hasServerCustomerPhoneField'));
    assert.ok(incomeSource.includes('!tableSearch.trim() || matchIncomeReportRow(row, tableSearch).matched'));
  });
});
