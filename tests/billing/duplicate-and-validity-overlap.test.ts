import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { formatCreateBillError } from '@/features/billing/hooks/useCreateBill';
import type { BillDetails } from '@/features/billing/model/bill.types';
import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import {
  findValidityPeriodOverlaps,
  getBillValidationMessages,
  getValidityOverlapMessages,
} from '@/features/billing/utils/bill-validation';
import { findDuplicateBillItems } from '@/features/billing/utils/duplicate-bill-check';
import { ApiError } from '@/lib/api/errors';
import { bikramSambatStringToGregorianIsoDate } from '@/utils/nepali-calender-dates/nepali-date';

function makeVehicle(overrides: Partial<BillingVehicle> = {}): BillingVehicle {
  return {
    id: 'V-B',
    tqmsVehicleId: 'V-B',
    tqmsVehicleTypeId: 'T1',
    vehicleNumber: 'KA-9-BA-0204',
    vehicleType: 'Truck',
    ownerName: 'New Owner',
    phone: '9800000002',
    smsPhone: '9800000002',
    ownerAddress: 'Hetauda',
    branch: 'Narayani',
    fiscalYear: '',
    billingDate: '',
    periodStart: '',
    periodEnd: '',
    billingMonths: 1,
    company: '',
    companyShare: '',
    rate: '',
    rateDate: '',
    previousPeriod: '',
    remainingPeriod: '',
    resourceContent: {},
    ...overrides,
  };
}

function makeDetails(overrides: Partial<BillDetails> = {}): BillDetails {
  return {
    branchId: 'BR-1',
    branchName: 'Narayani Branch',
    branchCode: 'NRN',
    branchAddress: 'Hetauda',
    branchPhone: '057-000000',
    branchContactPerson: 'Manager',
    allowManualReceiptAmountOverride: false,
    fiscalYear: 'FY8384',
    fiscalYearName: '2083/84',
    billingDate: '2083-10-01',
    periodStart: '2083-04-01',
    periodEnd: '2083-10-11',
    billingMonths: 6,
    ...overrides,
  };
}

const periodicLine: BillingLine = {
  id: 'RULE-PERIODIC',
  ruleId: 'RULE-PERIODIC',
  feeHeadId: 'FH-MONTHLY',
  title: 'स दु हितकोष सहयोग',
  amount: 2000,
  entity: 'Sangh',
  entityId: 'ENT-1',
  frequency: 'PERIODIC',
  period: 'MONTH',
  validity: 'END_OF_MONTH',
  billingMonths: 6,
};

const oneTimeFeeLine: BillingLine = {
  id: 'RULE-FINE',
  ruleId: 'RULE-FINE',
  feeHeadId: 'FH-FINE',
  title: 'नामसारी तथा नम्बर परिवर्तन',
  amount: 500,
  entity: 'Sangh',
  entityId: 'ENT-1',
  frequency: 'ONE_TIME',
  period: null,
  validity: 'SAME_DAY',
};

describe('Duplicate bill check Item 9 — reused plate isolation', () => {
  test('does not report false duplicate when candidate and existing bill have distinct non-empty vehicleIds on a reused plate', () => {
    const newBill = {
      vehicle: {
        id: 'V-B',
        vehicleNumber: 'KA-9-BA-0204',
        vehicleType: 'Truck',
        ownerName: 'New Owner B',
        phone: '9800000002',
        address: 'Hetauda',
      },
      branch: {
        id: 'BR-1',
        name: 'Narayani',
        BranchCode: 'NRN',
        address: 'Hetauda',
        phone: '057',
        contactPerson: 'Mgr',
      },
      fiscalYear: 'FY8384',
      periodStart: '2083-04-01',
      periodEnd: '2083-05-01',
      items: [
        {
          feeHeadId: 'FH-1',
          billingEntityId: 'ENT-1',
          billingEntity: 'Sangh',
          ruleId: 'R-1',
          amount: 1000,
          title: 'Membership Fee',
        },
      ],
    };

    const existingBills = [
      {
        id: 'BILL-A-1',
        receiptNumber: 'NRN.1',
        status: 'PAID',
        vehicleNumber: 'KA-9-BA-0204',
        currentVehicleNumber: 'KA-9-BA-0205',
        bill: {
          content: {
            ...newBill,
            fiscalYearName: '2083/84',
            billingDate: '2083-04-01',
            billingMonths: 1,
            subtotal: 1000,
            discount: 0,
            total: 1000,
            paymentMethod: 'नगद',
            note: '',
            vehicle: {
              ...newBill.vehicle,
              id: 'V-A',
              vehicleNumber: 'KA-9-BA-0204',
              ownerName: 'Original Owner A',
            },
          },
        },
      },
    ];

    assert.equal(findDuplicateBillItems(newBill, existingBills).length, 0);
  });

  test('still detects duplicate for same vehicleId after plate rename and for plate-only equivalence', () => {
    const baseBranch = {
      id: 'BR-1',
      name: 'Narayani',
      BranchCode: 'NRN',
      address: 'Hetauda',
      phone: '057',
      contactPerson: 'Mgr',
    };
    const baseItem = {
      feeHeadId: 'FH-1',
      billingEntityId: 'ENT-1',
      billingEntity: 'Sangh',
      ruleId: 'R-1',
      amount: 1000,
      title: 'Membership Fee',
    };

    const renamedVehicleBill = {
      vehicle: { id: 'V-A', vehicleNumber: 'KA-9-BA-0205', vehicleType: 'Truck', ownerName: 'Owner A', phone: '980', address: 'Hetauda' },
      branch: baseBranch,
      fiscalYear: 'FY8384',
      periodStart: '2083-04-01',
      periodEnd: '2083-05-01',
      items: [baseItem],
    };
    const priorBillSameVehicle = [
      {
        id: 'BILL-A-1',
        receiptNumber: 'NRN.1',
        status: 'PAID',
        bill: {
          content: {
            ...renamedVehicleBill,
            fiscalYearName: '2083/84',
            billingDate: '2083-04-01',
            billingMonths: 1,
            subtotal: 1000,
            discount: 0,
            total: 1000,
            paymentMethod: 'नगद',
            note: '',
            vehicle: { ...renamedVehicleBill.vehicle, id: 'V-A', vehicleNumber: 'KA-9-BA-0204' },
          },
        },
      },
    ];
    assert.equal(findDuplicateBillItems(renamedVehicleBill, priorBillSameVehicle).length, 1);

    // Without vehicleIds, falls back to canonical plate matching (Province-1 <-> Ko Pra)
    const noIdNewBill = {
      ...renamedVehicleBill,
      vehicle: { ...renamedVehicleBill.vehicle, id: '', vehicleNumber: 'Province-1-01-02-CHA-1234' },
    };
    const noIdExistingBill = [
      {
        id: 'BILL-P1',
        receiptNumber: 'KSH.1',
        status: 'PAID',
        bill: {
          content: {
            ...noIdNewBill,
            fiscalYearName: '2083/84',
            billingDate: '2083-04-01',
            billingMonths: 1,
            subtotal: 1000,
            discount: 0,
            total: 1000,
            paymentMethod: 'नगद',
            note: '',
            vehicle: { ...noIdNewBill.vehicle, id: '', vehicleNumber: 'Ko Pra 01-02-CHA-1234' },
          },
        },
      },
    ];
    assert.equal(findDuplicateBillItems(noIdNewBill, noIdExistingBill).length, 1);
  });
});

describe('Validity overlap hard block (2084/04/01 vs 2083/10/11)', () => {
  const vehicleA = makeVehicle({ id: 'V-A', tqmsVehicleId: 'V-A', vehicleNumber: 'KA-9-BA-0204' });
  const paidThrough20840401 = {
    id: 'BILL-PAID-1',
    receiptNumber: 'NRN.88',
    status: 'PAID',
    validUntil: '2084/04/01',
    vehicleNumber: 'KA-9-BA-0204',
    bill: {
      content: {
        billingType: 'MEMBERSHIP' as const,
        vehicle: {
          id: 'V-A',
          vehicleNumber: 'KA-9-BA-0204',
          vehicleType: 'Truck',
          ownerName: 'Owner A',
          phone: '9800000001',
          address: 'Hetauda',
        },
        periodStart: '2083/04/01',
        periodEnd: '2084/04/01',
        billingMonths: 12,
        items: [
          {
            feeHeadId: 'FH-MONTHLY',
            title: 'स दु हितकोष सहयोग',
            billingEntityId: 'ENT-1',
            billingEntity: 'Sangh',
            ruleId: 'RULE-PERIODIC',
            amount: 24000,
            frequency: 'PERIODIC' as const,
            period: 'MONTH' as const,
            validity: 'END_OF_MONTH' as const,
            billingMonths: 12,
            validUntil: '2084/04/01',
          },
        ],
      },
    },
  };

  test('hard-blocks periodic fee when periodEnd (2083/10/11) <= existingValidUntil (2084/04/01)', () => {
    const overlaps = findValidityPeriodOverlaps({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/04/01', periodEnd: '2083/10/11' }),
      items: [periodicLine],
      existingBills: [paidThrough20840401],
    });
    assert.equal(overlaps.length, 1);
    assert.equal(overlaps[0]?.receiptNumber, 'NRN.88');
    assert.equal(overlaps[0]?.existingValidUntil, '2084/04/01');
    assert.equal(overlaps[0]?.attemptedPeriodEnd, '2083/10/11');

    const messages = getBillValidationMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/04/01', periodEnd: '2083/10/11' }),
      items: [periodicLine],
      activeBillingEntityIds: new Set(['ENT-1']),
      subtotal: 2000,
      discount: 0,
      isLoadingRules: false,
      isLoadingLinkedFeeRules: false,
      linkedFeeRulesError: null,
      hasPeriodicBillingRule: true,
      billingMonths: 6,
      ruleAmounts: { 'RULE-PERIODIC': 2000 },
      isCheckingBlacklist: false,
      blacklistError: null,
      isBlacklisted: false,
      existingBills: [paidThrough20840401],
    });
    assert.ok(messages.some((msg) => msg.includes('VALIDITY_PERIOD_OVERLAP') && msg.includes('2084/04/01') && msg.includes('2083/10/11')));
  });

  test('blocks partial overlap and mixed AD/BS dates, allows contiguous renewal after 2084/04/01', () => {
    const partialOverlap = getValidityOverlapMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/10/01', periodEnd: '2084/06/01' }),
      items: [periodicLine],
      existingBills: [paidThrough20840401],
    });
    assert.equal(partialOverlap.length, 1);

    const existingAdBill = {
      ...paidThrough20840401,
      validUntil: bikramSambatStringToGregorianIsoDate('2084-04-01'),
      bill: {
        content: {
          ...paidThrough20840401.bill.content,
          periodStart: bikramSambatStringToGregorianIsoDate('2083-04-01'),
          periodEnd: bikramSambatStringToGregorianIsoDate('2084-04-01'),
          items: [
            {
              ...paidThrough20840401.bill.content.items[0],
              validUntil: bikramSambatStringToGregorianIsoDate('2084-04-01'),
            },
          ],
        },
      },
    };
    const mixedBsAd = getValidityOverlapMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/04/01', periodEnd: '2083/10/11' }),
      items: [periodicLine],
      existingBills: [existingAdBill],
    });
    assert.equal(mixedBsAd.length, 1);

    const contiguous = getValidityOverlapMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2084/04/01', periodEnd: '2084/05/01' }),
      items: [periodicLine],
      existingBills: [paidThrough20840401],
    });
    assert.deepEqual(contiguous, []);
  });

  test('allows non-periodic one-time fees, ignores cancelled bills, and isolates reused plates by vehicleId', () => {
    const oneTimeAllowed = getValidityOverlapMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/10/11', periodEnd: '2083/10/11' }),
      items: [oneTimeFeeLine],
      existingBills: [paidThrough20840401],
    });
    assert.deepEqual(oneTimeAllowed, []);

    const cancelledIgnored = getValidityOverlapMessages({
      vehicle: vehicleA,
      details: makeDetails({ periodStart: '2083/04/01', periodEnd: '2083/10/11' }),
      items: [periodicLine],
      existingBills: [{ ...paidThrough20840401, status: 'CANCELLED' }],
    });
    assert.deepEqual(cancelledIgnored, []);

    const vehicleB = makeVehicle({ id: 'V-B', tqmsVehicleId: 'V-B', vehicleNumber: 'KA-9-BA-0204' });
    const reusedPlateAllowed = getValidityOverlapMessages({
      vehicle: vehicleB,
      details: makeDetails({ periodStart: '2083/04/01', periodEnd: '2083/10/11' }),
      items: [periodicLine],
      existingBills: [paidThrough20840401],
    });
    assert.deepEqual(reusedPlateAllowed, []);
  });

  test('formatCreateBillError formats backend 409 VALIDITY_PERIOD_OVERLAP cleanly', () => {
    const formatted = formatCreateBillError(
      new ApiError(
        'Request failed (409)',
        409,
        JSON.stringify({
          code: 'VALIDITY_PERIOD_OVERLAP',
          detail: 'Existing validUntil 2084-04-01 overlaps 2083-10-11',
        }),
      ),
    );
    assert.ok(formatted);
    assert.ok(formatted.includes('VALIDITY_PERIOD_OVERLAP'));
    assert.ok(formatted.includes('2084-04-01'));
  });
});
