import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  attachReceiptPdfToBill,
  createBill,
} from '@/features/billing/api/bill-resource.api';
import type { CreateBillInput } from '@/features/billing/model/bill.types';
import { parseTqmsVehicleSearchMatches } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import { getFocusedAmountDraft } from '@/features/billing/utils/amount-input';
import { findValidityPeriodOverlaps } from '@/features/billing/utils/bill-validation';
import { computeWorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import { formatReceiptCombinedRemarks } from '@/features/receipts/services/receipt-pdf-generator';
import { isOwnerIdentityReconciliationDiff } from '@/features/reconciliation/utils/reconciliation-helpers';
import { apiClient } from '@/lib/api/client';
import { createTestBillingVehicle, createTestReceipt } from '@/tests/helpers/fixtures';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('FE-01 to FE-14 regressions & conflict resolutions', () => {
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.post = originalPost;
    apiClient.put = originalPut;
  });

  test('FE-02: computeWorkspaceBillingSummary forwards activeSanghBranch and useCreateBill uses bootstrapBranchId fallback', () => {
    const vehicle = createTestBillingVehicle({
      id: 'veh-1',
      tqmsVehicleId: '101',
      vehicleNumber: 'BA 01 KHA 1234',
      branch: 'Kathmandu',
      resourceContent: {
        VehicleId: '101',
        VehicleNumber: 'BA 01 KHA 1234',
        VehicleType: 'Bus',
        Owners: [
          { Name: 'Owner One', Type: 'Main Owner', Phone: '9841234567', SanghBranch: 'Kathmandu' },
        ],
      },
    });
    const summaryWithDifferentSangh = computeWorkspaceBillingSummary({
      vehicle,
      mappedCategoryId: 'cat-1',
      fiscalYear: '2083/84',
      billingMonths: 1,
      discount: 0,
      billingDetails: {
        branchId: '1',
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        branchAddress: '',
        branchPhone: '',
        branchContactPerson: '',
        allowManualReceiptAmountOverride: false,
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-12-20',
        periodStart: '2026-12-20',
        periodEnd: '2027-01-19',
        billingMonths: 1,
      },
      allFeeHeads: [],
      allRules: [],
      billingEntities: [],
      manualItems: [],
      itemOverrides: {},
      selectedItemIds: new Set<string>(),
      suppressedLinkedItemIds: new Set<string>(),
      existingBills: [],
      linkedFeeRuleSettings: null,
      vatSettings: null,
      isLoadingRules: false,
      isLoadingLinkedFeeRules: false,
      linkedFeeRulesError: null,
      isLoadingVatSettings: false,
      vatSettingsError: null,
      isCheckingBlacklist: false,
      blacklistError: null,
      isBlacklisted: false,
      activeSanghBranch: 'Pokhara',
    });
    assert.ok(summaryWithDifferentSangh.saveValidationMessages.some((msg: string) => msg.includes('Pokhara')));

    const useCreateBillSource = readWorkspaceFile('features', 'billing', 'hooks', 'useCreateBill.ts');
    assert.ok(useCreateBillSource.includes('useBootstrapContext'));
    assert.ok(useCreateBillSource.includes('bootstrapBranchId'));
    assert.ok(useCreateBillSource.includes('effectiveAssignedBranchId'));
  });

  test('FE-03: BillingWorkspace defers VehicleOwnerSelectDialog until existingBills finishes loading and sorts newest-first', () => {
    const workspaceSource = readWorkspaceFile(
      'features',
      'billing',
      'components',
      'create-bill',
      'BillingWorkspace.tsx',
    );
    assert.ok(workspaceSource.includes('isLoadingExistingBills'));
    assert.ok(workspaceSource.includes('if (receipts === existingBills && isLoadingExistingBills)'));
    assert.ok(workspaceSource.includes('.sort(compareReceiptsNewestFirst)'));
  });

  test('FE-04: isOwnerIdentityReconciliationDiff ignores unchanged names without differing non-empty ownerIds', () => {
    const billingVehicle = createTestBillingVehicle({
      ownerName: 'Ram Bahadur',
      operatorName: 'Hari Thapa',
      resourceContent: {
        Owners: [
          { Name: 'Hari Thapa', Phone: '9800000000', Type: 'Operator', Email: 'old@example.com' },
          { Name: 'Ram Bahadur', Phone: '9841234567', Type: 'Main Owner' },
        ],
      },
    });
    const tqmsVehicleSameIdentity = createTestBillingVehicle({
      ownerName: 'Ram Bahadur',
      operatorName: 'Hari Thapa',
      resourceContent: {
        Owners: [
          { Name: 'Hari Thapa', Phone: '9800000000', Type: 'Operator', Email: 'new@example.com', OwnerId: 501 },
          { Name: 'Ram Bahadur', Phone: '9841234567', Type: 'Main Owner', OwnerId: 502 },
        ],
      },
    });

    assert.equal(
      isOwnerIdentityReconciliationDiff(
        { key: 'ownerIdentity', label: 'Owner Identity', billingValue: 'Ram Bahadur', tqmsValue: 'Ram Bahadur', isChanged: true },
        billingVehicle,
        tqmsVehicleSameIdentity,
      ),
      false,
    );
    assert.equal(
      isOwnerIdentityReconciliationDiff(
        { key: 'sanchalak', label: 'Sanchalak', billingValue: 'Hari Thapa', tqmsValue: 'Hari Thapa', isChanged: true },
        billingVehicle,
        tqmsVehicleSameIdentity,
      ),
      false,
    );

    const tqmsVehicleDifferentOwnerId = createTestBillingVehicle({
      ownerName: 'Ram Bahadur',
      operatorName: 'Hari Thapa',
      resourceContent: {
        Owners: [
          { Name: 'Hari Thapa', Phone: '9800000000', Type: 'Operator', OwnerId: 10 },
          { Name: 'Ram Bahadur', Phone: '9841234567', Type: 'Main Owner', OwnerId: 20 },
        ],
      },
    });
    billingVehicle.resourceContent = {
      Owners: [
        { Name: 'Hari Thapa', Phone: '9800000000', Type: 'Operator', OwnerId: 10 },
        { Name: 'Ram Bahadur', Phone: '9841234567', Type: 'Main Owner', OwnerId: 99 },
      ],
    };
    assert.equal(
      isOwnerIdentityReconciliationDiff(
        { key: 'ownerIdentity', label: 'Owner Identity', billingValue: 'Ram Bahadur', tqmsValue: 'Ram Bahadur', isChanged: true },
        billingVehicle,
        tqmsVehicleDifferentOwnerId,
      ),
      true,
    );
  });

  test('FE-05: useVehicleCategoryMapping falls back resolvedVehicleTypeId to vehicle.vehicleType when TQMS ID is absent', () => {
    const hookSource = readWorkspaceFile('features', 'billing', 'hooks', 'useVehicleCategoryMapping.ts');
    assert.ok(hookSource.includes("fallbackVehicleType !== 'सवारी प्रकार उपलब्ध छैन'"));
    assert.ok(hookSource.includes('const resolvedVehicleTypeId = vehicleTypeId'));
    assert.ok(hookSource.includes('|| tqmsType?.id'));
  });

  test('FE-06: parseTqmsVehicleSearchMatches synthesizes cache matches with previousVehicleNumber on empty tqms_results', () => {
    const matches = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [],
        cache_results: [
          {
            cache_id: 'c-401',
            VehicleId: '36099',
            VehicleNumber: 'NA-6-KHA-1111',
            VehicleType: 'Truck',
            Owners: [{ Name: 'Old Owner', Phone: '9841000000' }],
            tqmsSnapshot: {
              VehicleId: '36099',
              VehicleNumber: 'BA-1-KHA-2222',
              VehicleType: 'Truck',
              Owners: [{ Name: 'New Owner', Phone: '9841000000' }],
            },
          },
        ],
      },
    }, '1111');

    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.cacheId, 'c-401');
    assert.equal(matches[0]?.tqmsVehicle.vehicleNumber, 'BA-1-KHA-2222');
    assert.equal(matches[0]?.previousVehicleNumber, 'NA-6-KHA-1111');
    assert.equal(matches[0]?.isInTqms, true);
  });

  test('FE-07: TqmsMemberRegistryPage aligns projected SSR query key and useTqmsMemberRegistry prefers tenant sanghBranch', () => {
    const pageSource = readWorkspaceFile('features', 'vehicle', 'tqms', 'components', 'TqmsMemberRegistryPage.tsx');
    assert.ok(pageSource.includes("status: 'ACTIVE',"));
    assert.ok(pageSource.includes('vehicleResourceKeys.projectedList(projectedParams)'));
    assert.equal(pageSource.includes('setForceLegacyFallback'), false);

    const hookSource = readWorkspaceFile('features', 'vehicle', 'tqms', 'hooks', 'useTqmsMemberRegistry.ts');
    assert.ok(hookSource.includes('useOptionalTenantContext'));
    assert.ok(hookSource.includes('enabled: enabled && !tenantBranch'));
  });

  test('FE-08 & FE-12: Samanya uses टिप्पणी label, suppresses note in PDF remarks, and prefixes भुक्तानी प्रकार (...)', () => {
    const generalSource = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx');
    assert.ok(generalSource.includes('टिप्पणी (ऐच्छिक)'));

    const pdfGenSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
    assert.ok(pdfGenSource.includes("formatReceiptCombinedRemarks(bill.content.paymentMethod, isGeneralBill ? '' : bill.content.note)"));

    assert.equal(formatReceiptCombinedRemarks('Cash', ''), 'भुक्तानी प्रकार (नगद)');
    assert.equal(formatReceiptCombinedRemarks('नगद', 'टिप्पणी'), 'भुक्तानी प्रकार (नगद) | टिप्पणी');

    const printableSource = readWorkspaceFile('features', 'receipts', 'components', 'PrintableBillReceipt.tsx');
    assert.equal(printableSource.includes('setIsVoided(voided)'), false);
  });

  test('FE-09: BillingWorkspace clears stale item/month selections when switching fiscal years', () => {
    const workspaceSource = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
    assert.ok(workspaceSource.includes('handleFiscalYearChange'));
    assert.ok(workspaceSource.includes('setSelectedItemIds(new Set())'));
    assert.ok(workspaceSource.includes('setSuppressedLinkedItemIds(new Set())'));
    assert.ok(workspaceSource.includes('setItemOverrides({})'));
    assert.ok(workspaceSource.includes('setBillingMonths(1)'));
  });

  test('FE-10: VehicleCompliancePage enables projected API for rule-driven views paidExpired & monthlyPaid', () => {
    const pageSource = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.equal(pageSource.includes('&& !isRuleDrivenView'), false);
    assert.ok(pageSource.includes('isProjectedApiEnabled && !(isRuleDrivenView && !arrearsSettingsQuery.isLoading && listRuleDisabled)'));
  });

  test('FE-11: createBill, attachReceiptPdfToBill, and parseBillResource preserve server-assigned receiptNumber', async () => {
    let putBody: Record<string, unknown> | undefined;
    apiClient.post = async <T>(): Promise<T> => ({
      id: 901,
      resource_name: 'BillResource',
      inner_content: {
        receiptNumber: '0.1',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        billingDate: '2026-12-20',
        periodStart: '2026-12-20',
        periodEnd: '2027-01-19',
        billingMonths: 1,
        items: [],
        subtotal: 500,
        discount: 0,
        total: 500,
        paymentMethod: 'नगद',
        note: '',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
        vehicle: { id: 'v1', vehicleNumber: 'BA-1-PA-1111', vehicleType: 'Bus', ownerName: 'Ram', phone: '9800000000', address: '' },
      },
    } as T);
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    const vehicle = createTestBillingVehicle({ id: 'v1', vehicleNumber: 'BA-1-PA-1111' });
    const billInput: CreateBillInput = {
      billingType: 'MEMBERSHIP',
      vehicle,
      details: {
        branchId: '1',
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        branchAddress: '',
        branchPhone: '',
        branchContactPerson: '',
        allowManualReceiptAmountOverride: false,
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-12-20',
        periodStart: '2026-12-20',
        periodEnd: '2027-01-19',
        billingMonths: 1,
      },
      items: [],
      subtotal: 500,
      discount: 0,
      paymentMethod: 'नगद',
      note: '',
    };

    const created = await createBill(billInput);
    assert.equal(created.receiptNumber, '0.1');

    await attachReceiptPdfToBill(created, { id: 123, storedName: 'receipt.pdf', url: '/files/receipt.pdf' });
    assert.equal((putBody?.inner_content as Record<string, unknown>)?.receiptNumber, '0.1');

    const parsed = parseBillResource({
      id: 902,
      resource_name: 'BillResource',
      inner_content: {
        receiptNumber: 'ONL-000902',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        billingDate: '2026-12-20',
        items: [],
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: 'v1', vehicleNumber: 'BA-1-PA-1111' },
      },
    });
    assert.equal(parsed.receiptNumber, 'ONL-000902');
  });

  test('FE-13: BillingRuleForm, VehicleTypeRuleMatrix, and ReceiptRepairView clear 0 on focus via getFocusedAmountDraft', () => {
    assert.equal(getFocusedAmountDraft('0'), '');
    assert.equal(getFocusedAmountDraft('0.00'), '');
    assert.equal(getFocusedAmountDraft('1500'), '1500');

    for (const segments of [
      ['features', 'billing-rules', 'components', 'BillingRuleForm.tsx'],
      ['features', 'billing-rules', 'components', 'VehicleTypeRuleMatrix.tsx'],
      ['features', 'receipts', 'components', 'ReceiptRepairView.tsx'],
    ] as const) {
      const source = readWorkspaceFile(...segments);
      assert.ok(source.includes('getFocusedAmountDraft('), `${segments.join('/')} must use getFocusedAmountDraft on focus`);
    }
  });

  test('FE-14: findValidityPeriodOverlaps scopes overlap detection per shared feeHeadId', () => {
    const existingReceipt = createTestReceipt('10', {
      billingDate: '2026-07-17',
      validUntil: '2027-07-16',
    });
    existingReceipt.bill.content.vehicle.id = '101';
    existingReceipt.bill.content.periodStart = '2026-07-17';
    existingReceipt.bill.content.periodEnd = '2027-07-16';
    existingReceipt.bill.content.items = [
      {
        feeHeadId: 'fh-annual',
        title: 'वार्षिक सदस्यता',
        billingEntityId: '1',
        billingEntity: 'Sangh',
        ruleId: 'r1',
        amount: 2000,
        frequency: 'PERIODIC',
        period: 'FISCAL_YEAR',
      },
    ];

    const targetVehicle = { tqmsVehicleId: '101', vehicleNumber: 'NA-6-KHA-1023' };
    const validityDetails = { periodStart: '2026-08-01', periodEnd: '2026-08-31' };
    const unrelatedFeeHeadOverlaps = findValidityPeriodOverlaps({
      vehicle: targetVehicle,
      details: validityDetails,
      items: [{
        id: 'line-monthly',
        title: 'मासिक शुल्क',
        entity: 'Sangh',
        amount: 500,
        feeHeadId: 'fh-monthly',
        frequency: 'PERIODIC',
        period: 'MONTH',
      }],
      existingBills: [existingReceipt],
    });
    assert.equal(unrelatedFeeHeadOverlaps.length, 0);

    const sameFeeHeadOverlaps = findValidityPeriodOverlaps({
      vehicle: targetVehicle,
      details: validityDetails,
      items: [{
        id: 'line-annual',
        title: 'वार्षिक सदस्यता',
        entity: 'Sangh',
        amount: 2000,
        feeHeadId: 'fh-annual',
        frequency: 'PERIODIC',
        period: 'FISCAL_YEAR',
      }],
      existingBills: [existingReceipt],
    });
    assert.equal(sameFeeHeadOverlaps.length, 1);
  });
});
