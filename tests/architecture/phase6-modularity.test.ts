import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { computeWorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';
import type { BillingVehicle } from '@/features/billing/model/types';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

const sampleVehicle: BillingVehicle = {
  id: 'v-1',
  tqmsVehicleId: '100',
  vehicleNumber: 'NA-6-KHA-1023',
  vehicleType: 'Bus',
  tqmsVehicleTypeId: 'tqms-bus',
  ownerName: 'Raju Thapa',
  phone: '9855057608',
  smsPhone: '9855057608',
  ownerAddress: 'Hetauda',
  branch: 'Main Branch',
  fiscalYear: '2083/84',
  billingDate: '2026-11-23',
  periodStart: '2026-11-23',
  periodEnd: '2027-02-22',
  billingMonths: 3,
  company: '',
  companyShare: '',
  rate: '',
  rateDate: '',
  previousPeriod: '',
  remainingPeriod: '',
  resourceContent: {},
};

const sampleEntities: BillingEntityRecord[] = [
  {
    id: 'ent-1',
    entity: 'Primary Entity',
    registrationNumber: '111',
    panNumber: '222',
    contactPerson: 'Admin',
    email: 'admin@example.org',
    phoneNumber: '057-520000',
    hotlineNumber: '',
    website: '',
    address: 'Hetauda',
    status: 'ACTIVE',
    isDefault: true,
  },
];

const sampleFeeHeads: FeeHead[] = [
  { id: 'fh-1', name: 'मासिक सेवा शुल्क', fiscalYear: null, status: 'ACTIVE', displayOrder: 1 },
  { id: 'fh-2', name: 'नवीकरण शुल्क', fiscalYear: null, status: 'ACTIVE', displayOrder: 2 },
];

const sampleRules: BillingRule[] = [
  {
    id: 'rule-monthly',
    feeHeadId: 'fh-1',
    fiscalYear: '2083/84',
    billingEntityId: 'ent-1',
    scope: 'VEHICLE_TYPE',
    vehicleCategoryId: 'cat-bus',
    frequency: 'PERIODIC',
    period: 'MONTH',
    validity: 'END_OF_MONTH',
    amount: 300,
    status: 'ACTIVE',
  },
  {
    id: 'rule-annual',
    feeHeadId: 'fh-2',
    fiscalYear: '2083/84',
    billingEntityId: 'ent-1',
    scope: 'COMMON',
    vehicleCategoryId: null,
    frequency: 'ONE_TIME',
    period: null,
    validity: 'SAME_DAY',
    amount: 500,
    status: 'ACTIVE',
  },
];

describe('Phase 6: Shared ColumnVisibilityMenu & Monolithic Component Decomposition', () => {
  test('all 4 column menus delegate to shared ColumnVisibilityMenu component', () => {
    const columnMenus = [
      ['features', 'members', 'components', 'MemberColumnMenu.tsx'],
      ['features', 'receipts', 'components', 'ReceiptColumnMenu.tsx'],
      ['features', 'reports', 'components', 'IncomeReportColumnMenu.tsx'],
      ['features', 'reports', 'components', 'MahasangReportColumnMenu.tsx'],
    ] as const;

    for (const segments of columnMenus) {
      const content = readWorkspaceFile(...segments);
      assert.ok(
        content.includes('ColumnVisibilityMenu<'),
        `${segments.join('/')} should delegate to shared ColumnVisibilityMenu`,
      );
      assert.ok(
        !content.includes('PopoverContent'),
        `${segments.join('/')} should not duplicate raw PopoverContent UI`,
      );
    }
  });

  test('computeWorkspaceBillingSummary derives monthly amounts, VAT, period strategy, and validation accurately', () => {
    const summary = computeWorkspaceBillingSummary({
      vehicle: sampleVehicle,
      mappedCategoryId: 'cat-bus',
      fiscalYear: '2083/84',
      billingMonths: 3,
      discount: 0,
      billingDetails: {
        branchId: 'br-1',
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        branchAddress: 'Hetauda',
        branchPhone: '057-520000',
        branchContactPerson: 'Admin',
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingMonths: 3,
        billingDate: '2026-11-23',
        periodStart: '2026-11-23',
        periodEnd: '2027-02-22',
        allowManualReceiptAmountOverride: false,
      },
      allFeeHeads: sampleFeeHeads,
      allRules: sampleRules,
      billingEntities: sampleEntities,
      manualItems: [],
      itemOverrides: {},
      selectedItemIds: new Set(['rule-monthly', 'rule-annual']),
      suppressedLinkedItemIds: new Set(),
      existingBills: [],
      linkedFeeRuleSettings: null,
      vatSettings: {
        enabled: true,
        rate: 13,
        billingEntityIds: ['ent-1'],
      },
      isLoadingRules: false,
      isLoadingLinkedFeeRules: false,
      linkedFeeRulesError: null,
      isLoadingVatSettings: false,
      vatSettingsError: null,
      isCheckingBlacklist: false,
      blacklistError: null,
      isBlacklisted: false,
    });

    assert.equal(summary.hasPeriodicBillingRule, true);
    assert.equal(summary.periodicRuleId, 'rule-monthly');
    assert.equal(summary.availableMonthlyPeriodicRuleIds.has('rule-monthly'), true);
    assert.equal(summary.periodEndStrategy, 'END_OF_MONTH');
    assert.equal(summary.ruleAmounts['rule-monthly'], 900);
    assert.equal(summary.ruleAmounts['rule-annual'], 500);
    assert.equal(summary.subtotal, 1400);
    assert.equal(summary.vat.vatApplicable, true);
    assert.equal(summary.vat.vatAmount, 182);
    assert.deepEqual(summary.saveValidationMessages, []);

    const unselectedSummary = computeWorkspaceBillingSummary({
      vehicle: sampleVehicle,
      mappedCategoryId: 'cat-bus',
      fiscalYear: '2083/84',
      billingMonths: 3,
      discount: 0,
      billingDetails: {
        branchId: 'br-1',
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        branchAddress: 'Hetauda',
        branchPhone: '057-520000',
        branchContactPerson: 'Admin',
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingMonths: 3,
        billingDate: '2026-11-23',
        periodStart: '2026-11-23',
        periodEnd: '2027-02-22',
        allowManualReceiptAmountOverride: false,
      },
      allFeeHeads: sampleFeeHeads,
      allRules: sampleRules,
      billingEntities: sampleEntities,
      manualItems: [],
      itemOverrides: {},
      selectedItemIds: new Set(),
      suppressedLinkedItemIds: new Set(),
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
    });
    assert.equal(unselectedSummary.includedItems.length, 0);
    assert.equal(unselectedSummary.subtotal, 0);
    assert.equal(unselectedSummary.availableMonthlyPeriodicRuleIds.has('rule-monthly'), true);
  });

  test('decomposed container components delegate UI subtrees to focused subcomponents', () => {
    const mahasangControl = readWorkspaceFile('features', 'settings', 'components', 'MahasangReportSettingsControl.tsx');
    assert.ok(mahasangControl.includes('MahasangVehicleTypePickerDialog'));

    const billingWorkspace = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
    assert.ok(billingWorkspace.includes('computeWorkspaceBillingSummary'));
    assert.ok(billingWorkspace.includes('BillingCheckoutPanel'));

    const billingRulesPage = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRulesPage.tsx');
    assert.ok(billingRulesPage.includes('BillingRulesFilterBar'));
    assert.ok(billingRulesPage.includes('BillingRulesDialogs'));
  });
});
