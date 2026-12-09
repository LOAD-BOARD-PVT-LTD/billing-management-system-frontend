import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildBillResourceContent } from '@/features/billing/api/bill-resource.api';
import { computeWorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import { findDuplicateBillItems } from '@/features/billing/utils/duplicate-bill-check';
import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';
import { createTestBillingVehicle, createTestReceipt } from '@/tests/helpers/fixtures';

describe('ONE_TIME + END_OF_FISCAL_YEAR billing rule workflow', () => {
  const feeHeads: FeeHead[] = [
    {
      id: 'fh-annual',
      name: 'वार्षिक सदस्यता शुल्क',
      fiscalYear: '2083/84',
      status: 'ACTIVE',
      displayOrder: 1,
    },
    {
      id: 'fh-monthly',
      name: 'मासिक सेवा शुल्क',
      fiscalYear: '2083/84',
      status: 'ACTIVE',
      displayOrder: 2,
    },
  ];

  const rules: BillingRule[] = [
    {
      id: 'rule-annual',
      feeHeadId: 'fh-annual',
      fiscalYear: '2083/84',
      billingEntityId: 'ent-1',
      scope: 'VEHICLE_TYPE',
      vehicleCategoryId: 'cat-1',
      frequency: 'ONE_TIME',
      period: 'FISCAL_YEAR',
      validity: 'END_OF_FISCAL_YEAR',
      amount: 1500,
      status: 'ACTIVE',
    },
    {
      id: 'rule-monthly',
      feeHeadId: 'fh-monthly',
      fiscalYear: '2083/84',
      billingEntityId: 'ent-1',
      scope: 'VEHICLE_TYPE',
      vehicleCategoryId: 'cat-1',
      frequency: 'PERIODIC',
      period: 'MONTH',
      validity: 'SAME_DAY',
      amount: 300,
      status: 'ACTIVE',
    },
  ];

  const makeReceiptForFeeHead = (
    id: string,
    options: {
      fiscalYear: string;
      status: 'PAID' | 'CANCELLED';
      feeHeadId: string;
      title: string;
      billingEntityId?: string;
      ruleId?: string;
    },
  ) => {
    const receipt = createTestReceipt(id, {
      vehicleNumber: 'BA-1-KHA-3001',
      fiscalYear: options.fiscalYear,
      status: options.status,
    });
    receipt.bill.content.vehicle.id = '3001';
    receipt.bill.content.items[0] = {
      ...receipt.bill.content.items[0],
      feeHeadId: options.feeHeadId,
      title: options.title,
      ...(options.billingEntityId ? { billingEntityId: options.billingEntityId } : {}),
      ...(options.ruleId ? { ruleId: options.ruleId } : {}),
    };
    return receipt;
  };

  test('locks periodEnd to fiscal year end when only ONE_TIME END_OF_FISCAL_YEAR is selected, unlocks when PERIODIC is also selected, and tracks prior FY payments', () => {
    const vehicle = createTestBillingVehicle({ tqmsVehicleId: '3001', vehicleNumber: 'BA-1-KHA-3001' });
    const paidReceipt = makeReceiptForFeeHead('r-1', {
      fiscalYear: '2083/84',
      status: 'PAID',
      feeHeadId: 'fh-annual',
      title: 'वार्षिक सदस्यता शुल्क',
    });

    const cancelledReceipt = makeReceiptForFeeHead('r-2', {
      fiscalYear: '2083/84',
      status: 'CANCELLED',
      feeHeadId: 'fh-monthly',
      title: 'मासिक सेवा शुल्क',
    });

    const baseInput = {
      vehicle,
      mappedCategoryId: 'cat-1',
      fiscalYear: '2083/84',
      billingMonths: 1,
      discount: 0,
      billingDetails: null,
      allFeeHeads: feeHeads,
      allRules: rules,
      billingEntities: [
        {
          id: 'ent-1',
          entity: 'Main Sangh',
          registrationNumber: '1',
          panNumber: '1',
          contactPerson: 'Admin',
          email: 'a@b.c',
          phoneNumber: '9800',
          hotlineNumber: '',
          website: '',
          address: 'Ktm',
          status: 'ACTIVE' as const,
          isDefault: true,
        },
      ],
      manualItems: [],
      itemOverrides: {},
      selectedItemIds: new Set(['rule-annual']),
      suppressedLinkedItemIds: new Set<string>(),
      existingBills: [paidReceipt, cancelledReceipt],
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
    };

    const annualOnlySummary = computeWorkspaceBillingSummary(baseInput);
    assert.equal(annualOnlySummary.periodEndStrategy, 'FISCAL_YEAR_END');
    assert.equal(annualOnlySummary.shouldLockPeriodEndToFiscalYearEnd, true);
    assert.equal(annualOnlySummary.paidFiscalYearFeeHeadIds.has('fh-annual'), true);
    assert.equal(annualOnlySummary.paidFiscalYearFeeHeadIds.has('fh-monthly'), false);
    assert.equal(annualOnlySummary.items[0].frequency, 'ONE_TIME');
    assert.equal(annualOnlySummary.items[0].validity, 'END_OF_FISCAL_YEAR');

    const mixedSummary = computeWorkspaceBillingSummary({
      ...baseInput,
      selectedItemIds: new Set(['rule-annual', 'rule-monthly']),
    });
    assert.equal(mixedSummary.shouldLockPeriodEndToFiscalYearEnd, false);
  });

  test('detects duplicate ONE_TIME END_OF_FISCAL_YEAR fee in the same fiscal year even on different periodStart dates, while ignoring CANCELLED bills and different fiscal years', () => {
    const newBill = {
      vehicle: { id: '3001', vehicleNumber: 'BA-1-KHA-3001', vehicleType: 'Bus', ownerName: 'Ram', phone: '980', address: 'Ktm' },
      branch: { id: 'B1', name: 'Kathmandu', BranchCode: 'KTM', address: 'Ktm', phone: '01', contactPerson: 'Mgr' },
      fiscalYear: '2083/84',
      periodStart: '2026-12-08',
      periodEnd: '2027-07-16',
      items: [
        {
          feeHeadId: 'fh-annual',
          billingEntityId: 'ent-1',
          billingEntity: 'Main Sangh',
          ruleId: 'rule-annual',
          amount: 1500,
          title: 'वार्षिक सदस्यता शुल्क',
          frequency: 'ONE_TIME' as const,
          period: 'FISCAL_YEAR' as const,
          validity: 'END_OF_FISCAL_YEAR' as const,
          validUntil: '2027-07-16',
        },
      ],
    };

    const existingPaidDifferentStart = makeReceiptForFeeHead('bill-paid', {
      fiscalYear: '2083/84',
      status: 'PAID',
      feeHeadId: 'fh-annual',
      title: 'वार्षिक सदस्यता शुल्क',
      billingEntityId: 'ent-1',
      ruleId: 'rule-annual',
    });
    existingPaidDifferentStart.bill.content.periodStart = '2026-07-17';
    existingPaidDifferentStart.bill.content.periodEnd = '2027-07-16';
    existingPaidDifferentStart.bill.content.items[0].frequency = 'ONE_TIME';
    existingPaidDifferentStart.bill.content.items[0].period = 'FISCAL_YEAR';
    existingPaidDifferentStart.bill.content.items[0].validity = 'END_OF_FISCAL_YEAR';

    assert.equal(findDuplicateBillItems(newBill, [existingPaidDifferentStart]).length, 1);

    const cancelledBill = makeReceiptForFeeHead('bill-cancelled', {
      fiscalYear: '2083/84',
      status: 'CANCELLED',
      feeHeadId: 'fh-annual',
      title: 'वार्षिक सदस्यता शुल्क',
      billingEntityId: 'ent-1',
      ruleId: 'rule-annual',
    });
    assert.equal(findDuplicateBillItems(newBill, [cancelledBill]).length, 0);

    const otherFiscalYearBill = makeReceiptForFeeHead('bill-other-fy', {
      fiscalYear: '2082/83',
      status: 'PAID',
      feeHeadId: 'fh-annual',
      title: 'वार्षिक सदस्यता शुल्क',
      billingEntityId: 'ent-1',
      ruleId: 'rule-annual',
    });
    assert.equal(findDuplicateBillItems(newBill, [otherFiscalYearBill]).length, 0);
  });

  test('buildBillResourceContent preserves ONE_TIME END_OF_FISCAL_YEAR metadata and validUntil on serialized items', () => {
    const payload = buildBillResourceContent({
      billingType: 'MEMBERSHIP',
      vehicle: createTestBillingVehicle({ tqmsVehicleId: '3001', vehicleNumber: 'BA-1-KHA-3001' }),
      details: {
        branchId: 'B1',
        branchName: 'Kathmandu',
        branchCode: 'KTM',
        branchAddress: 'Ktm',
        branchPhone: '01',
        branchContactPerson: 'Mgr',
        allowManualReceiptAmountOverride: false,
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-12-08',
        periodStart: '2026-12-08',
        periodEnd: '2027-07-16',
        billingMonths: 0,
      },
      items: [
        {
          id: 'rule-annual',
          ruleId: 'rule-annual',
          feeHeadId: 'fh-annual',
          title: 'वार्षिक सदस्यता शुल्क',
          amount: 1500,
          entity: 'Main Sangh',
          entityId: 'ent-1',
          frequency: 'ONE_TIME',
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
          validUntil: '2027-07-16',
        },
      ],
      subtotal: 1500,
      discount: 0,
      paymentMethod: 'नगद',
      note: '',
    });

    assert.equal(payload.items[0].frequency, 'ONE_TIME');
    assert.equal(payload.items[0].period, 'FISCAL_YEAR');
    assert.equal(payload.items[0].validity, 'END_OF_FISCAL_YEAR');
    assert.equal(payload.items[0].validUntil, '2027-07-16');
  });
});
