import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeeHeadBillingItems } from '@/features/billing/utils/build-fee-head-billing-items';
import { getVehicleApplicableBillingRules } from '@/features/billing/utils/vehicle-applicable-billing-rules';
import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';

test('includes common rules and only vehicle-type rules configured for the selected category', () => {
  const rules: BillingRule[] = [
    {
      id: 'common',
      feeHeadId: 'fee-common',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 100,
      status: 'ACTIVE',
    },
    {
      id: 'selected-category',
      feeHeadId: 'fee-selected',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'VEHICLE_TYPE',
      vehicleCategoryId: 'category-1',
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 200,
      status: 'ACTIVE',
    },
    {
      id: 'other-category',
      feeHeadId: 'fee-other',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'VEHICLE_TYPE',
      vehicleCategoryId: 'category-2',
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 300,
      status: 'ACTIVE',
    },
  ];

  assert.deepEqual(
    getVehicleApplicableBillingRules(rules, 'category-1').map((rule) => rule.id),
    ['common', 'selected-category'],
  );
});

test('builds a zero-amount row for fee heads without an applicable rule, in configured order', () => {
  const feeHeads: FeeHead[] = [
    { id: 'fee-2', fiscalYear: 'year-1', name: 'Sirsak Two', status: 'ACTIVE', displayOrder: 1 },
    { id: 'fee-1', fiscalYear: 'year-1', name: 'Sirsak One', status: 'ACTIVE', displayOrder: 0 },
  ];
  const rules: BillingRule[] = [{
    id: 'rule-2',
    feeHeadId: 'fee-2',
    fiscalYear: 'year-1',
    billingEntityId: 'entity-1',
    scope: 'VEHICLE_TYPE',
    vehicleCategoryId: 'vehicle-1',
    frequency: 'ONE_TIME',
    period: 'MONTH',
    validity: 'SAME_DAY',
    amount: 250,
    status: 'ACTIVE',
  }];
  const items = buildFeeHeadBillingItems(feeHeads, rules, [{
    id: 'entity-1',
    entity: 'Billing entity',
    registrationNumber: '',
    panNumber: '',
    contactPerson: '',
    email: '',
    phoneNumber: '',
    hotlineNumber: '',
    website: '',
    address: '',
    status: 'ACTIVE',
    isDefault: false,
  }], {});

  assert.deepEqual(items.map((item) => item.title), ['Sirsak One', 'Sirsak Two']);
  assert.equal(items[0].amount, 0);
  assert.equal(items[0].isUnconfigured, true);
  assert.equal(items[0].feeHeadId, 'fee-1');
  assert.equal(items[1].amount, 250);
  assert.equal(items[1].ruleId, 'rule-2');
});

test('uses independent month counts for monthly fee rules', () => {
  const feeHeads: FeeHead[] = [
    { id: 'fee-1', fiscalYear: 'year-1', name: 'Monthly One', status: 'ACTIVE', displayOrder: 0 },
    { id: 'fee-2', fiscalYear: 'year-1', name: 'Monthly Two', status: 'ACTIVE', displayOrder: 1 },
  ];
  const rules: BillingRule[] = [
    {
      id: 'rule-1',
      feeHeadId: 'fee-1',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'PERIODIC',
      period: 'MONTH',
      validity: 'SAME_DAY',
      amount: 100,
      status: 'ACTIVE',
    },
    {
      id: 'rule-2',
      feeHeadId: 'fee-2',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'PERIODIC',
      period: 'MONTH',
      validity: 'SAME_DAY',
      amount: 100,
      status: 'ACTIVE',
    },
  ];
  const items = buildFeeHeadBillingItems(
    feeHeads,
    rules,
    [],
    { 'rule-2': { billingMonths: 5 } },
    2,
  );

  assert.deepEqual(items.map(({ billingMonths, amount }) => ({ billingMonths, amount })), [
    { billingMonths: 2, amount: 200 },
    { billingMonths: 5, amount: 500 },
  ]);
});

test('falls back to active default billing entity when rule billingEntityId is missing or inactive and preserves rule entity binding', () => {
  const feeHeads: FeeHead[] = [
    { id: 'fee-1', fiscalYear: 'year-1', name: 'Late Fee', status: 'ACTIVE', displayOrder: 0 },
    { id: 'fee-2', fiscalYear: 'year-1', name: 'Renewal Fee', status: 'ACTIVE', displayOrder: 1 },
  ];
  const rules: BillingRule[] = [
    {
      id: 'rule-orphaned',
      feeHeadId: 'fee-1',
      fiscalYear: 'year-1',
      billingEntityId: '4',
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 700,
      status: 'ACTIVE',
    },
    {
      id: 'rule-inactive',
      feeHeadId: 'fee-2',
      fiscalYear: 'year-1',
      billingEntityId: '99',
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 500,
      status: 'ACTIVE',
    },
  ];
  const billingEntities = [
    {
      id: '99',
      entity: 'Old Inactive Entity',
      registrationNumber: '',
      panNumber: '',
      contactPerson: '',
      email: '',
      phoneNumber: '',
      hotlineNumber: '',
      website: '',
      address: '',
      status: 'INACTIVE' as const,
      isDefault: false,
    },
    {
      id: '10',
      entity: 'Narayani Default Entity',
      registrationNumber: '',
      panNumber: '',
      contactPerson: '',
      email: '',
      phoneNumber: '',
      hotlineNumber: '',
      website: '',
      address: '',
      status: 'ACTIVE' as const,
      isDefault: true,
    },
    {
      id: '12',
      entity: 'Secondary Active Entity',
      registrationNumber: '',
      panNumber: '',
      contactPerson: '',
      email: '',
      phoneNumber: '',
      hotlineNumber: '',
      website: '',
      address: '',
      status: 'ACTIVE' as const,
      isDefault: false,
    },
  ];

  const items = buildFeeHeadBillingItems(feeHeads, rules, billingEntities, {
    'rule-inactive': { entityId: '12', entity: 'Secondary Active Entity' },
  });

  assert.equal(items[0].entityId, '10');
  assert.equal(items[0].entity, 'Narayani Default Entity');
  assert.equal(items[1].entityId, '10');
  assert.equal(items[1].entity, 'Narayani Default Entity');

  const withoutEntities = buildFeeHeadBillingItems([feeHeads[0]], [rules[0]], [], {});
  assert.equal(withoutEntities[0].entityId, '4');
  assert.equal(withoutEntities[0].entity, '');
});
