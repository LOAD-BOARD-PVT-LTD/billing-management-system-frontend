import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import { filterReceiptRecords } from '@/features/receipts/utils/receipt-search';
import {
  getEffectiveReceiptAmount,
  parseReceiptDateSortKey,
  sortReceiptRecords,
} from '@/features/receipts/utils/receipt-sort';

function makeReceipt(overrides: Partial<ReceiptRecord> & {
  id: string;
  receiptNumber?: string;
  billingType?: ReceiptRecord['billingType'];
  memberNumber?: string;
  vehicleId?: string;
  vehicleNumber?: string;
  finalDigits?: string;
  customerName?: string;
  operatorName?: string;
  fiscalYear?: string;
  billingDate?: string;
  validUntil?: string;
  paymentMethod?: string;
  status?: ReceiptStatus;
  totalAmount?: number;
  createdAt?: string;
}): ReceiptRecord {
  const billingType = overrides.billingType ?? 'MEMBERSHIP';
  const vehicleId = overrides.vehicleId ?? (billingType === 'GENERAL' ? '' : overrides.memberNumber ?? overrides.id);
  const memberNumber = overrides.memberNumber ?? (billingType === 'GENERAL' ? '' : vehicleId);
  const vehicleNumber = overrides.vehicleNumber ?? (billingType === 'GENERAL' ? '' : `GA-01-KA-${overrides.id}`);
  const finalDigits = overrides.finalDigits ?? (billingType === 'GENERAL' ? '' : overrides.id);
  const billingDate = overrides.billingDate ?? '2026-12-10';
  const validUntil = overrides.validUntil ?? '2027-01-10';
  const receiptNumber = overrides.receiptNumber ?? `MAIN.${overrides.id}`;

  return {
    id: overrides.id,
    billingType,
    customerPhone: overrides.customerPhone ?? '9800000000',
    customerPanNumber: overrides.customerPanNumber ?? '',
    receiptNumber,
    memberNumber,
    fiscalYear: overrides.fiscalYear ?? '2083/84',
    vehicleNumber,
    finalDigits,
    customerName: overrides.customerName ?? 'Test Owner',
    organizationName: overrides.organizationName ?? 'Narayani Sangh',
    billingDate,
    paymentDate: overrides.paymentDate ?? billingDate,
    validUntil,
    paymentMethod: overrides.paymentMethod ?? 'नगद',
    status: overrides.status ?? 'PAID',
    totalAmount: overrides.totalAmount ?? 500,
    branchName: overrides.branchName ?? 'Main Branch',
    userName: overrides.userName ?? 'Admin',
    printedCopyCount: overrides.printedCopyCount ?? 0,
    bill: {
      id: overrides.id,
      receiptNumber,
      createdAt: overrides.createdAt ?? `${billingDate}T10:00:00.000Z`,
      content: {
        billingType,
        vehicle: {
          id: vehicleId,
          vehicleNumber,
          ownerName: overrides.customerName ?? 'Test Owner',
          operatorName: overrides.operatorName,
          vehicleType: 'Truck',
          phone: '9800000000',
          address: 'Hetauda',
        },
        branch: {
          id: '1',
          name: overrides.branchName ?? 'Main Branch',
          BranchCode: 'MAIN',
          address: '',
          phone: '',
          contactPerson: '',
        },
        fiscalYear: overrides.fiscalYear ?? '2083/84',
        fiscalYearName: overrides.fiscalYear ?? '2083/84',
        billingDate,
        periodStart: billingDate,
        periodEnd: validUntil,
        billingMonths: 1,
        items: [],
        subtotal: overrides.totalAmount ?? 500,
        discount: 0,
        total: overrides.totalAmount ?? 500,
        paymentMethod: overrides.paymentMethod ?? 'नगद',
        note: '',
      },
    },
  };
}

describe('Receipt sorting and status filtering', () => {
  it('computes effective receipt amount as 0 for cancelled bills', () => {
    const cancelled = makeReceipt({ id: '394', status: 'CANCELLED', totalAmount: 7e71 });
    const paidZero = makeReceipt({ id: '407', status: 'PAID', totalAmount: 0 });
    const paidPositive = makeReceipt({ id: '589', status: 'PAID', totalAmount: 1119 });

    assert.equal(getEffectiveReceiptAmount(cancelled), 0);
    assert.equal(getEffectiveReceiptAmount(paidZero), 0);
    assert.equal(getEffectiveReceiptAmount(paidPositive), 1119);
  });

  it('sorts totalAmount asc with 0 PAID and all CANCELLED receipts at the top, and desc with highest PAID at the top', () => {
    const records = [
      makeReceipt({ id: '589', receiptNumber: '05.589', status: 'PAID', totalAmount: 1119 }),
      makeReceipt({ id: '563', receiptNumber: 'T02.563', status: 'CANCELLED', totalAmount: 57 }),
      makeReceipt({ id: '568', receiptNumber: '05.568', status: 'PAID', totalAmount: 6 }),
      makeReceipt({ id: '407', receiptNumber: 'LB-01.407', status: 'PAID', totalAmount: 0 }),
      makeReceipt({ id: '394', receiptNumber: '4.394', status: 'CANCELLED', totalAmount: 7e71 }),
      makeReceipt({ id: '537', receiptNumber: 'LB-01.537', status: 'CANCELLED', totalAmount: 1921 }),
      makeReceipt({ id: '395', receiptNumber: '05.395', status: 'PAID', totalAmount: 50 }),
    ];

    const ascIds = sortReceiptRecords(records, 'totalAmount', 'asc').map((r) => r.id);
    assert.deepEqual(ascIds.slice(0, 4), ['563', '537', '407', '394']);
    assert.deepEqual(ascIds.slice(4), ['568', '395', '589']);

    const descIds = sortReceiptRecords(records, 'totalAmount', 'desc').map((r) => r.id);
    assert.deepEqual(descIds.slice(0, 3), ['589', '395', '568']);
    assert.deepEqual(descIds.slice(3), ['563', '537', '407', '394']);
  });

  it('sorts status asc/desc cleanly and combines with status filtering', () => {
    const records = [
      makeReceipt({ id: '1', status: 'PAID' }),
      makeReceipt({ id: '2', status: 'CANCELLED', totalAmount: 500 }),
      makeReceipt({ id: '3', status: 'PENDING', totalAmount: 300 }),
      makeReceipt({ id: '4', status: 'CANCELLED', totalAmount: 800 }),
      makeReceipt({ id: '5', status: 'PAID', totalAmount: 900 }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'status', 'asc').map((r) => r.status),
      ['CANCELLED', 'CANCELLED', 'PENDING', 'PAID', 'PAID'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'status', 'desc').map((r) => r.status),
      ['PAID', 'PAID', 'PENDING', 'CANCELLED', 'CANCELLED'],
    );

    const cancelledOnly = filterReceiptRecords({
      records,
      fiscalYear: 'all',
      filters: { search: '', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'CANCELLED' },
    });
    assert.deepEqual(cancelledOnly.map((r) => r.id), ['2', '4']);

    const paidOnly = filterReceiptRecords({
      records,
      fiscalYear: 'all',
      filters: { search: '', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'PAID' },
    });
    assert.deepEqual(paidOnly.map((r) => r.id), ['1', '5']);

    const allStatuses = filterReceiptRecords({
      records,
      fiscalYear: 'all',
      filters: { search: '', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
    });
    assert.equal(allStatuses.length, 5);
  });

  it('parses and sorts paymentDate and validUntil chronologically with empty dates last', () => {
    assert.equal(parseReceiptDateSortKey('2026-12-01'), 20261201);
    assert.equal(parseReceiptDateSortKey('२०८३/०८/२८'), 20830828);
    assert.equal(parseReceiptDateSortKey(''), null);

    const records = [
      makeReceipt({ id: '1', billingDate: '2026-12-18', validUntil: '2027-07-16' }),
      makeReceipt({ id: '2', billingDate: '2026-11-22', validUntil: '' }),
      makeReceipt({ id: '3', billingDate: '2026-12-02', validUntil: '2026-09-15' }),
      makeReceipt({ id: '4', billingDate: '', validUntil: '2026-12-15' }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'paymentDate', 'asc').map((r) => r.id),
      ['2', '3', '1', '4'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'paymentDate', 'desc').map((r) => r.id),
      ['1', '3', '2', '4'],
    );

    assert.deepEqual(
      sortReceiptRecords(records, 'validUntil', 'asc').map((r) => r.id),
      ['3', '4', '1', '2'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'validUntil', 'desc').map((r) => r.id),
      ['1', '4', '3', '2'],
    );
  });

  it('sorts vehicleNumber naturally while keeping general/empty vehicles last', () => {
    const records = [
      makeReceipt({ id: '1', billingType: 'GENERAL', vehicleNumber: '' }),
      makeReceipt({ id: '2', vehicleNumber: 'State-7-F-KK-0988' }),
      makeReceipt({ id: '3', vehicleNumber: 'GA-12-GA-12' }),
      makeReceipt({ id: '4', vehicleNumber: 'GA-2-TA-0202' }),
      makeReceipt({ id: '5', vehicleNumber: 'BA-01-JHA-01' }),
      makeReceipt({ id: '6', vehicleNumber: 'Ba Pra-23-78-GA-0870' }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'vehicleNumber', 'asc').map((r) => r.id),
      ['6', '5', '4', '3', '2', '1'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'vehicleNumber', 'desc').map((r) => r.id),
      ['2', '3', '4', '5', '6', '1'],
    );
  });

  it('sorts finalDigits numerically with empty values last', () => {
    const records = [
      makeReceipt({ id: '1', billingType: 'GENERAL', finalDigits: '' }),
      makeReceipt({ id: '2', finalDigits: '9988' }),
      makeReceipt({ id: '3', finalDigits: '12' }),
      makeReceipt({ id: '4', finalDigits: '0870' }),
      makeReceipt({ id: '5', finalDigits: '56' }),
      makeReceipt({ id: '6', finalDigits: '०२००' }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'finalDigits', 'asc').map((r) => r.id),
      ['3', '5', '6', '4', '2', '1'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'finalDigits', 'desc').map((r) => r.id),
      ['2', '4', '6', '5', '3', '1'],
    );
  });

  it('sorts memberNumber numerically with general/empty values last', () => {
    const records = [
      makeReceipt({ id: '1', billingType: 'GENERAL', memberNumber: '' }),
      makeReceipt({ id: '2', memberNumber: '36226' }),
      makeReceipt({ id: '3', memberNumber: '290' }),
      makeReceipt({ id: '4', memberNumber: '30090' }),
      makeReceipt({ id: '5', memberNumber: '526' }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'memberNumber', 'asc').map((r) => r.id),
      ['3', '5', '4', '2', '1'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'memberNumber', 'desc').map((r) => r.id),
      ['2', '4', '5', '3', '1'],
    );
  });

  it('sorts receiptNumber by receipt sequence number cleanly in asc and desc order', () => {
    const records = [
      makeReceipt({ id: '589', receiptNumber: '05.589' }),
      makeReceipt({ id: '573', receiptNumber: 'DG.1' }),
      makeReceipt({ id: '587', receiptNumber: 'ONL-000101' }),
      makeReceipt({ id: '281', receiptNumber: 'MAIN.281' }),
      makeReceipt({ id: '584', receiptNumber: 'ONL-000906' }),
      makeReceipt({ id: '567', receiptNumber: 'T02.567' }),
      makeReceipt({ id: '574', receiptNumber: 'DG.2' }),
    ];

    assert.deepEqual(
      sortReceiptRecords(records, 'receiptNumber', 'asc').map((r) => r.receiptNumber),
      ['DG.1', 'DG.2', 'ONL-000101', 'MAIN.281', 'T02.567', '05.589', 'ONL-000906'],
    );
    assert.deepEqual(
      sortReceiptRecords(records, 'receiptNumber', 'desc').map((r) => r.receiptNumber),
      ['ONL-000906', '05.589', 'T02.567', 'MAIN.281', 'ONL-000101', 'DG.2', 'DG.1'],
    );
  });
});
