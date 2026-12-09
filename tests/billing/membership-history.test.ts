import { test } from 'node:test';
import { createElement } from 'react';
import { MembershipHistory } from '@/features/billing/components/membership/MembershipHistory';
import { findDuplicateBillItems } from '@/features/billing/utils/duplicate-bill-check';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

function makeReceipt(id: string, billingDate: string, status: ReceiptStatus = 'PAID'): ReceiptRecord {
  const bill: SavedBill = {
    id,
    receiptNumber: id,
    createdAt: `${billingDate}T12:00:00.000Z`,
    content: {
      vehicle: {
        id: 'vehicle-1',
        vehicleNumber: 'BA-01-PA-1234',
        vehicleType: 'Truck',
        ownerName: 'Vehicle Owner',
        phone: '9800000000',
        address: 'Hetauda',
      },
      branch: {
        id: 'branch-1',
        name: 'Main Branch',
        BranchCode: 'MAIN',
        address: 'Hetauda',
        phone: '9800000000',
        contactPerson: 'Branch Contact',
      },
      fiscalYear: '2083/84',
      fiscalYearName: '2083/84',
      billingDate,
      periodStart: billingDate,
      periodEnd: billingDate,
      billingMonths: 0,
      items: [{
        feeHeadId: 'fee-1',
        title: `Fee for ${id}`,
        billingEntityId: 'entity-1',
        billingEntity: 'Billing Entity',
        ruleId: null,
        amount: 100,
      }],
      subtotal: 100,
      discount: 0,
      total: 100,
      paymentMethod: 'CASH',
      note: '',
    },
  };
  return {
    id,
    billingType: 'MEMBERSHIP',
    receiptNumber: id,
    fiscalYear: '2083/84',
    vehicleNumber: 'BA-01-PA-1234',
    finalDigits: '1234',
    customerName: 'Vehicle Owner',
    organizationName: 'Billing Entity',
    billingDate,
    paymentDate: billingDate,
    validUntil: billingDate,
    paymentMethod: 'CASH',
    status,
    totalAmount: 100,
    branchName: 'Main Branch',
    userName: 'cashier',
    bill,
    printedCopyCount: 0,
  };
}

test('membership history shows only the latest five non-voided bills', () => {
  const html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: 'vehicle-1',
    vehicleNumber: 'BA-01-PA-1234',
    records: [
      makeReceipt('OLD-RECEIPT', '2026-07-01'),
      makeReceipt('RECEIPT-2', '2026-07-02'),
      makeReceipt('RECEIPT-3', '2026-07-03'),
      makeReceipt('RECEIPT-4', '2026-07-04'),
      makeReceipt('RECEIPT-5', '2026-07-05'),
      makeReceipt('RECEIPT-6', '2026-07-06'),
      makeReceipt('RECEIPT-7', '2026-07-07'),
      makeReceipt('VOIDED-RECEIPT', '2026-07-08', 'CANCELLED'),
    ],
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));

  assertExcludesText(html, 'OLD-RECEIPT');
  assertExcludesText(html, 'VOIDED-RECEIPT');
  for (const id of ['RECEIPT-3', 'RECEIPT-4', 'RECEIPT-5', 'RECEIPT-6', 'RECEIPT-7']) {
    assertContainsText(html, id);
  }
});

test('membership history shows bills matched by vehicleNumber and linked rename-chain keys when vehicleId differs', () => {
  const buildLinkedBill = (
    id: string,
    receiptNumber: string,
    billingDate: string,
    paidAt: string,
    vehicleNumber: string,
    vehicleId: string,
    vehicleResourceId: string,
  ): ReceiptRecord => {
    const base = makeReceipt(id, billingDate);
    base.receiptNumber = receiptNumber;
    base.vehicleNumber = vehicleNumber;
    base.bill.receiptNumber = receiptNumber;
    base.bill.createdAt = paidAt;
    base.bill.content.paidAt = paidAt;
    base.bill.content.vehicleResourceId = vehicleResourceId;
    base.bill.content.cacheId = vehicleResourceId;
    base.bill.content.vehicle = {
      ...base.bill.content.vehicle,
      id: vehicleId,
      vehicleResourceId,
      cacheId: vehicleResourceId,
      vehicleNumber,
    };
    return base;
  };

  const records: ReceiptRecord[] = [
    buildLinkedBill('441', '05.441', '2026-12-08', '2026-12-08T05:59:12.454Z', 'KA-9-BA-0205', '36129', '13675'),
    buildLinkedBill('440', '05.440', '2026-12-08', '2026-12-08T05:57:21.365Z', 'KA-9-BA-0204', '36129', '13675'),
    buildLinkedBill('414', '05.414', '2026-12-06', '2026-12-06T09:00:00.000Z', 'KA-9-BA-0204', '36129', '13675'),
    buildLinkedBill('413', '05.413', '2026-12-06', '2026-12-06T08:00:00.000Z', 'KA-9-BA-0203', '36129', '13675'),
    buildLinkedBill('377', '05.377', '2026-12-04', '2026-12-04T09:00:00.000Z', 'KA-9-BA-0203', '36129', '13675'),
    buildLinkedBill('374', '05.374', '2026-12-04', '2026-12-04T08:00:00.000Z', 'KA-09-BA-0202', '36129', '13675'),
    buildLinkedBill('999', '05.999', '2026-12-08', '2026-12-08T10:00:00.000Z', 'BA-1-KHA-9999', '99999', '88888'),
  ];

  const html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36151',
    vehicleNumber: 'KA-9-BA-0204',
    records,
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));

  for (const receiptNo of ['05.441', '05.440', '05.414', '05.413', '05.377']) {
    assertContainsText(html, receiptNo);
  }
  assertExcludesText(html, '05.374');
  assertExcludesText(html, '05.999');

  const duplicates = findDuplicateBillItems(
    {
      vehicle: {
        id: '36151',
        vehicleNumber: 'KA-9-BA-0204',
        vehicleType: '22 dimensional',
        ownerName: 'akash company test',
        phone: '9874563210',
        address: 'Jhapa',
      },
      branch: records[1].bill.content.branch,
      fiscalYear: '2083/84',
      periodStart: '2026-12-08',
      periodEnd: '2026-12-08',
      items: records[1].bill.content.items,
    },
    [records[1]],
  );
  assertContainsText(duplicates[0]?.receiptNumber ?? '', '05.440');
});
