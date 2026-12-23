import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { getArrearsListRows, matchesArrearsBranch } from '@/features/vehicle/compliance/utils/arrears-list';

function vehicle(vehicleId: string, vehicleNumber: string): MemberVehicleDetails {
  const emptyPeriod = { startBs: '', startAd: '', expiryBs: '', expiryAd: '' };
  return {
    vehicleId,
    vehicleNumber,
    tqmsVehicleType: 'ट्रक',
    tqmsVehicleTypeId: 'type-1',
    ownerType: 'Main Owner',
    branch: 'शाखा',
    sanchalakName: 'संचालक',
    sawariDhaniName: 'धनी',
    ownerCount: 2,
    phone: '9800000000',
    address: '',
    identityNumber: '',
    isDisplaced: false,
    displacedReason: '',
    displacedAt: '',
    displacedBy: null,
    compliance: {
      insurance: emptyPeriod,
      bluebook: emptyPeriod,
      routePermit: emptyPeriod,
      checkPass: emptyPeriod,
    },
  };
}

function receipt(
  id: string,
  vehicleId: string,
  vehicleNumber: string,
  ruleId: string,
  billingDate: string,
  periodEnd: string,
  fiscalYear = 'fy-1',
): ReceiptRecord {
  return {
    id,
    billingType: 'MEMBERSHIP',
    receiptNumber: `R-${id}`,
    fiscalYear,
    vehicleNumber,
    finalDigits: '1234',
    customerName: 'धनी',
    organizationName: 'शाखा',
    billingDate,
    paymentDate: billingDate,
    validUntil: periodEnd,
    paymentMethod: 'cash',
    status: 'PAID',
    totalAmount: 100,
    branchName: 'शाखा',
    userName: 'प्रशासक',
    printedCopyCount: 0,
    bill: {
      id,
      receiptNumber: `R-${id}`,
      createdAt: `${billingDate}T10:00:00.000Z`,
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: vehicleId,
          vehicleNumber,
          vehicleType: 'ट्रक',
          ownerName: 'धनी',
          operatorName: 'संचालक',
          phone: '9800000000',
          address: '',
        },
        branch: { id: 'branch-1', name: 'शाखा', BranchCode: '01', address: '', phone: '', contactPerson: '' },
        fiscalYear,
        fiscalYearName: fiscalYear,
        billingDate,
        periodStart: '',
        periodEnd,
        billingMonths: 1,
        items: [{ feeHeadId: 'fee-1', title: 'सदस्यता', billingEntityId: '', billingEntity: '', ruleId, amount: 100 }],
        subtotal: 100,
        discount: 0,
        total: 100,
        paymentMethod: 'cash',
        note: '',
      },
    },
  };
}

describe('arrears and expiry list rows', () => {
  test('finds never-billed vehicles using normalized vehicle numbers', () => {
    const rows = getArrearsListRows({
      view: 'neverBilled',
      vehicles: [vehicle('tqms-1', 'BA 1 KHA 1234'), vehicle('tqms-2', 'BA 2 KHA 5678')],
      receipts: [receipt('1', 'billing-1', 'BA-1-KHA-1234', 'rule-1', '2026-01-01', '')],
      paidExpiredRuleId: '',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
    });

    assert.deepEqual(rows.map((row) => row.vehicleNumber), ['BA 2 KHA 5678']);
  });

  test('uses the configured billing rule and expired period for paid-expired rows', () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const expiredDate = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const rows = getArrearsListRows({
      view: 'paidExpired',
      vehicles: [vehicle('v-1', 'BA-1-KHA-1234')],
      receipts: [
        receipt('1', 'v-1', 'BA-1-KHA-1234', 'selected-rule', '2026-01-01', expiredDate),
        receipt('2', 'v-2', 'BA-2-KHA-5678', 'other-rule', '2026-01-01', expiredDate),
        receipt('3', 'v-1', 'BA-1-KHA-1234', 'selected-rule', '2026-02-01', '2099-12-31'),
      ],
      paidExpiredRuleId: 'selected-rule',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
    });

    assert.deepEqual(rows, []);
  });

  test('limits monthly-paid rows to the configured rule and fiscal year', () => {
    const rows = getArrearsListRows({
      view: 'monthlyPaid',
      vehicles: [],
      receipts: [
        receipt('1', 'v-1', 'BA-1-KHA-1234', 'monthly-rule', '2026-01-01', '', 'fy-1'),
        receipt('2', 'v-2', 'BA-2-KHA-5678', 'monthly-rule', '2026-01-02', '', 'fy-2'),
      ],
      paidExpiredRuleId: '',
      monthlyFiscalYear: 'fy-1',
      monthlyRuleId: 'monthly-rule',
    });

    assert.deepEqual(rows.map((row) => row.receiptNumber), ['R-1']);
  });

  test('limits monthly-paid rows by the configured fee head even when billing rules differ', () => {
    const first = receipt('1', 'v-1', 'BA-1-KHA-1234', 'vehicle-rule-1', '2026-01-01', '', 'fy-1');
    const second = receipt('2', 'v-2', 'BA-2-KHA-5678', 'vehicle-rule-2', '2026-01-02', '', 'fy-1');
    const otherYear = receipt('3', 'v-3', 'BA-3-KHA-9012', 'vehicle-rule-1', '2026-01-03', '', 'fy-2');
    const withFeeHead = (record: ReceiptRecord, feeHeadId: string): ReceiptRecord => ({
      ...record,
      bill: {
        ...record.bill,
        content: {
          ...record.bill.content,
          items: record.bill.content.items.map((item) => ({ ...item, feeHeadId })),
        },
      },
    });

    const rows = getArrearsListRows({
      view: 'monthlyPaid',
      vehicles: [],
      receipts: [
        withFeeHead(first, 'monthly-fee-head'),
        withFeeHead(second, 'other-fee-head'),
        withFeeHead(otherYear, 'monthly-fee-head'),
      ],
      paidExpiredRuleId: '',
      monthlyFiscalYear: 'fy-1',
      monthlyFeeHeadId: 'monthly-fee-head',
    });

    assert.deepEqual(rows.map((row) => row.receiptNumber), ['R-1']);
  });

  test('uses billing branch from receipts rather than TQMS SanghBranch across views', () => {
    const tqmsVehicle = { ...vehicle('v-1', 'BA-1-KHA-1234'), branch: 'Loadboard sthaniya' };
    const unbilledVehicle = { ...vehicle('v-2', 'BA-2-KHA-5678'), branch: 'Loadboard sthaniya' };
    const membershipReceipt = {
      ...receipt('1', 'v-1', 'BA-1-KHA-1234', 'rule-1', '2026-01-01', ''),
      branchName: 'Main Branch',
      bill: {
        ...receipt('1', 'v-1', 'BA-1-KHA-1234', 'rule-1', '2026-01-01', '').bill,
        content: {
          ...receipt('1', 'v-1', 'BA-1-KHA-1234', 'rule-1', '2026-01-01', '').bill.content,
          branch: { id: 'branch-1', name: 'Main Branch', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
        },
      },
    };

    const membershipRows = getArrearsListRows({
      view: 'membership',
      vehicles: [tqmsVehicle, unbilledVehicle],
      receipts: [membershipReceipt],
      paidExpiredRuleId: '',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
      branchFilter: 'Loadboard sthaniya',
    });
    assert.equal(membershipRows[0]?.branch, 'Main Branch');

    const neverBilledRows = getArrearsListRows({
      view: 'neverBilled',
      vehicles: [tqmsVehicle, unbilledVehicle],
      receipts: [membershipReceipt],
      paidExpiredRuleId: '',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
      branchFilter: 'Loadboard sthaniya',
    });
    assert.equal(neverBilledRows.length, 1);
    assert.equal(neverBilledRows[0]?.branch, '');

    const insuranceRows = getArrearsListRows({
      view: 'insurance',
      vehicles: [tqmsVehicle, unbilledVehicle],
      receipts: [membershipReceipt],
      paidExpiredRuleId: '',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
      branchFilter: 'Loadboard sthaniya',
    });
    assert.equal(insuranceRows.find((row) => row.vehicle?.vehicleId === 'v-1')?.branch, 'Main Branch');
    assert.equal(insuranceRows.find((row) => row.vehicle?.vehicleId === 'v-2')?.branch, '');
  });

  test('matchesArrearsBranch performs exact case-insensitive trimmed matching', () => {
    assert.equal(matchesArrearsBranch('', 'all'), true);
    assert.equal(matchesArrearsBranch('Main Branch', ' main branch '), true);
    assert.equal(matchesArrearsBranch('मुख्य कार्यालय हेटौंडा', 'हेटौंडा'), false);
    assert.equal(matchesArrearsBranch('Loadboard sthaniya', 'Main Branch'), false);
  });

  test('neverBilled excludes vehicles billed under another branch or previous plate (#20)', () => {
    const renamedVehicle = {
      ...vehicle('tqms-new', 'State-2-H1-OO-4545'),
      previousVehicleIds: ['tqms-old'],
      previousVehicleNumbers: ['State-2-H1-OO-4500'],
      branch: 'Branch A',
    };
    const trulyNeverBilled = {
      ...vehicle('tqms-unbilled', 'BA-99-KHA-9999'),
      branch: 'Branch A',
    };
    const otherBranchReceipt = receipt('10', 'tqms-old', 'State-2-H1-OO-4500', 'rule-1', '2026-01-01', '');
    otherBranchReceipt.branchName = 'Branch B';
    otherBranchReceipt.bill.content.branch.name = 'Branch B';

    const rows = getArrearsListRows({
      view: 'neverBilled',
      vehicles: [renamedVehicle, trulyNeverBilled],
      receipts: [otherBranchReceipt],
      paidExpiredRuleId: '',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
      branchFilter: 'Branch A',
    });

    assert.deepEqual(rows.map((row) => row.vehicleNumber), ['BA-99-KHA-9999']);
  });
});
