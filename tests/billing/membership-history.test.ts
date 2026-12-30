import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import {
  MembershipHistory,
  buildVehicleMemberReportHref,
  buildVehicleReceiptsHref,
} from '@/features/billing/components/membership/MembershipHistory';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import { findDuplicateBillItems } from '@/features/billing/utils/duplicate-bill-check';
import { getCoveredLinkedFeeHeadIds } from '@/features/billing/utils/resolve-linked-billing-rules';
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

  // C6 (FE-01): distinct non-empty vehicleId ('36151' vs '36129') on a reused plate must NOT show old vehicle's bills
  const isolatedHtml = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36151',
    vehicleNumber: 'KA-9-BA-0204',
    records,
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));
  assertContainsText(isolatedHtml, 'यस सवारीको अघिल्लो बिल भेटिएन।');
  for (const receiptNo of ['05.441', '05.440', '05.414', '05.413', '05.377']) {
    assertExcludesText(isolatedHtml, receiptNo);
  }

  // Same vehicleId ('36129') across linked rename chain displays all 5 latest bills
  const html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36129',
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
  // Item 9: distinct non-empty vehicleIds ('36151' vs '36129') on a reused plate must NOT false-duplicate.
  assert.equal(duplicates.length, 0);

  const sameVehicleDuplicates = findDuplicateBillItems(
    {
      vehicle: {
        id: '36129',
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
  assertContainsText(sameVehicleDuplicates[0]?.receiptNumber ?? '', '05.440');
});

test('KA-09-PHA-9010 by-vehicle payload preserves currentVehicleNumber, recovers malformed billingDate, and displays latest 5 active bills', () => {
  const rawByVehicleRows = [
    {
      id: 345,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'CANCELLED',
        billingDate: '2026-12-03',
        paidAt: '2026-12-03T04:34:58.829Z',
        fiscalYear: '2083/84',
        billingType: 'MEMBERSHIP',
        branch: { id: '8', name: 'Checking Test', BranchCode: 'T01' },
        vehicle: { id: '36059', vehicleNumber: 'KA-09-PHA-9008', vehicleResourceId: '13136', ownerName: 'Basanti Devi Khatri' },
        items: [{ title: 'बिलम्ब बापत', amount: 700, ruleId: '136', feeHeadId: '135', billingEntityId: '10' }],
        total: 700,
      },
      external_content: null,
    },
    {
      id: 170,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'CANCELLED',
        billingDate: '2026-10-28',
        paidAt: '2026-11-19T08:18:17.568Z',
        fiscalYear: '2082/83',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: 'VH-101', vehicleNumber: 'KA-09-PHA-9009', ownerName: 'NIKESH MAINALI' },
        items: [{ title: 'Sadahitkosh Sulka', amount: 2000, ruleId: 'FEE-01', feeHeadId: 'FEE-01', billingEntityId: '1' }],
        total: 2000,
      },
      external_content: { createdTime: '2026-11-19T08:18:17Z' },
    },
    {
      id: 168,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'PAID',
        billingDate: '<ac',
        paidAt: '2026-11-19T08:18:00.000Z',
        fiscalYear: '2082/2083',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36039', vehicleNumber: 'KA-09-PHA-9009', ownerName: 'NIKESH MAINALI' },
        items: [{ title: 'Sadahitkosh Sulka', amount: 2000, ruleId: 'FEE-01', feeHeadId: '148', billingEntityId: '1' }],
        total: 2000,
      },
      external_content: { createdTime: '2026-11-19T08:18:00Z' },
    },
    {
      id: 105,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        billingDate: '2026-11-16',
        fiscalYear: '2082/2083',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36040', vehicleNumber: 'KA-09-PHA-9008', ownerName: 'Namuna bhandari' },
        items: [{ title: 'Membership Fee', amount: 23, feeHeadId: '101', billingEntityId: '1' }],
        total: 23,
      },
      external_content: null,
    },
    {
      id: 103,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'PAID',
        billingDate: '2026-11-16',
        fiscalYear: '2082/2083',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36039', vehicleNumber: 'NA-50-PHA-3690', ownerName: 'मान राज मोक्तान' },
        items: [{ title: 'Sadahitkosh Sulka', amount: 2000, ruleId: 'FEE-01', feeHeadId: '148', billingEntityId: '1' }],
        total: 2000,
      },
      external_content: null,
    },
    {
      id: 99,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        billingDate: '2026-11-13',
        fiscalYear: '2082/83',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36040', vehicleNumber: 'KA-09-PHA-9008', ownerName: 'Namuna bhandari' },
        items: [{ title: 'Annual Fee', amount: 11, feeHeadId: '102', billingEntityId: '1' }],
        total: 11,
      },
      external_content: null,
    },
    {
      id: 98,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        billingDate: '2026-11-13',
        fiscalYear: '2082/2083',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36040', vehicleNumber: 'KA-09-PHA-9009', ownerName: 'Namuna bhandari' },
        items: [{ title: 'Late Fee', amount: 90, feeHeadId: '103', billingEntityId: '1' }],
        total: 90,
      },
      external_content: null,
    },
    {
      id: 97,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'CANCELLED',
        billingDate: '2026-11-13',
        fiscalYear: '2082/83',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36040', vehicleNumber: 'KA-09-PHA-9009', ownerName: 'Namuna bhandari' },
        items: [{ title: 'Voided', amount: 1130, feeHeadId: '104', billingEntityId: '1' }],
        total: 1130,
      },
      external_content: null,
    },
    {
      id: 95,
      resource_name: 'BillResource',
      currentVehicleNumber: 'KA-09-PHA-9010',
      inner_content: {
        status: 'PAID',
        billingDate: '<ac',
        paidAt: '2026-11-12T08:00:00.000Z',
        fiscalYear: '2082/2083',
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        vehicle: { id: '36039', vehicleNumber: 'KA-09-PHA-9009', ownerName: 'nabina didi' },
        items: [{ title: 'Older Paid 95', amount: 2000, ruleId: 'FEE-01', feeHeadId: '148', billingEntityId: '1' }],
        total: 2000,
      },
      external_content: { createdTime: '2026-11-12T08:00:00Z' },
    },
  ];

  const records = rawByVehicleRows.map(parseBillResource);
  const record168 = records.find((item) => item.id === '168');
  assert.equal(record168?.currentVehicleNumber, 'KA-09-PHA-9010');
  assert.equal(record168?.billingDate, '2026-11-19');

  // C6 (FE-01): vehicleId '36059' does not inherit active bills owned by distinct vehicleIds ('36039', '36040')
  const isolated36059Html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36059',
    vehicleNumber: 'KA-09-PHA-9010',
    records,
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));
  assertContainsText(isolated36059Html, 'यस सवारीको अघिल्लो बिल भेटिएन।');

  // Same vehicleId ('36059') across renamed plates preserves latest 5 active bills and excludes cancelled/older ones
  const sameVehicleRecords = rawByVehicleRows.map((row) => parseBillResource({
    ...row,
    inner_content: {
      ...row.inner_content,
      vehicle: {
        ...row.inner_content.vehicle,
        id: '36059',
      },
    },
  }));
  const html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36059',
    vehicleNumber: 'KA-09-PHA-9010',
    records: sameVehicleRecords,
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));

  assertExcludesText(html, 'यस सवारीको अघिल्लो बिल भेटिएन।');
  assertExcludesText(html, 'T01.345');
  assertExcludesText(html, 'MAIN.170');
  assertExcludesText(html, 'MAIN.97');
  assertExcludesText(html, 'MAIN.95');
  for (const receiptNumber of ['MAIN.168', 'MAIN.105', 'MAIN.103', 'MAIN.99', 'MAIN.98']) {
    assertContainsText(html, receiptNumber);
  }

  const coveredFeeHeads = getCoveredLinkedFeeHeadIds(records, '36059', '2082/83', 'KA-09-PHA-9010');
  assert.ok(coveredFeeHeads.has('148'));

  const distinctIdDuplicates = findDuplicateBillItems(
    {
      vehicle: {
        id: '36059',
        vehicleNumber: 'KA-09-PHA-9010',
        vehicleType: '20 chakkey truck malbahak',
        ownerName: 'Basanti Devi Khatri',
        phone: '9870932167',
        address: 'Mustang',
      },
      branch: records[2].bill.content.branch,
      fiscalYear: '2082/83',
      periodStart: '2026-11-19',
      periodEnd: '2026-11-19',
      items: records[2].bill.content.items,
    },
    [records[2]],
  );
  // Item 9: distinct non-empty vehicleIds ('36059' vs '36039') do not collide on currentVehicleNumber.
  assert.equal(distinctIdDuplicates.length, 0);

  const duplicates = findDuplicateBillItems(
    {
      vehicle: {
        id: '36039',
        vehicleNumber: 'KA-09-PHA-9010',
        vehicleType: '20 chakkey truck malbahak',
        ownerName: 'Basanti Devi Khatri',
        phone: '9870932167',
        address: 'Mustang',
      },
      branch: records[2].bill.content.branch,
      fiscalYear: '2082/83',
      periodStart: '2026-11-19',
      periodEnd: '2026-11-19',
      items: records[2].bill.content.items,
    },
    [records[2]],
  );
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0]?.existingBillId, '168');
});

test('membership history links prefill vehicle number and ID for receipts and member transaction report', () => {
  assert.equal(
    buildVehicleReceiptsHref('KA-09-PHA-9010'),
    '/dashboard/receipts?search=KA-09-PHA-9010&fiscalYear=all',
  );
  assert.equal(buildVehicleReceiptsHref('   '), '/dashboard/receipts');
  assert.equal(
    buildVehicleMemberReportHref('KA-09-PHA-9010', '36059'),
    '/dashboard/member-transaction-report?vehicle=KA-09-PHA-9010&vehicleId=36059',
  );
  assert.equal(
    buildVehicleMemberReportHref('KA-09-PHA-9010'),
    '/dashboard/member-transaction-report?vehicle=KA-09-PHA-9010',
  );
  assert.equal(buildVehicleMemberReportHref(''), '/dashboard/member-transaction-report');

  const html = renderComponentHtml(createElement(MembershipHistory, {
    vehicleId: '36059',
    vehicleNumber: 'KA-09-PHA-9010',
    records: [],
    isLoading: false,
    error: null,
    onReload: () => {},
    onDownloadReceipt: () => {},
    downloadingReceiptId: null,
  }));

  assertContainsText(html, '/dashboard/receipts?search=KA-09-PHA-9010&amp;fiscalYear=all');
  assertContainsText(html, '/dashboard/member-transaction-report?vehicle=KA-09-PHA-9010&amp;vehicleId=36059');
});
