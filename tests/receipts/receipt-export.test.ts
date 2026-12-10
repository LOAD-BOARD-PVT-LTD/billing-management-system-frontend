import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { AuthProvider } from '@/contexts/auth-context';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { normalizeBillsListPayload } from '@/features/receipts/api/bills-list.api';
import { ReceiptTable } from '@/features/receipts/components/ReceiptTable';
import { RECEIPT_EXPORT_HEADERS, buildReceiptExportCsv, receiptExportValue } from '@/features/receipts/utils/receipt-export';
import { formatReceiptDate } from '@/features/receipts/utils/receipt-date';
import { DEFAULT_RECEIPT_COLUMNS, type ReceiptColumnId } from '@/features/receipts/utils/receipt-table-columns';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { convertADtoBS } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

function makeReceipt(overrides: Partial<ReceiptRecord> = {}): ReceiptRecord {
  return {
    id: 'receipt-1',
    billingType: 'MEMBERSHIP',
    receiptNumber: 'MAIN.23',
    memberNumber: '36059',
    fiscalYear: '2083/84',
    vehicleNumber: 'DH-01-GHA',
    finalDigits: '2211',
    customerName: 'सवारी धनी',
    organizationName: 'नारायणी',
    billingDate: '2026-11-03',
    paymentDate: '2026-11-03',
    validUntil: '2026-11-03',
    paymentMethod: 'नगद',
    status: 'CANCELLED',
    totalAmount: 1250,
    branchName: 'Main',
    userName: 'admin',
    printedCopyCount: 1,
    bill: {
      id: 'receipt-1',
      receiptNumber: 'MAIN.23',
      createdAt: '2026-11-03T05:00:00Z',
      content: {
        vehicle: {
          id: '36059',
          vehicleNumber: 'DH-01-GHA',
          ownerName: 'सवारी धनी',
          operatorName: 'संचालक',
          phone: '',
          smsPhone: '',
        },
      },
    },
    ...overrides,
  } as ReceiptRecord;
}

test('receipt export formats owner names as separate lines and leaves single owners unlabelled', () => {
  const singleOwnerReceipt = makeReceipt();
  singleOwnerReceipt.customerName = 'एकल धनी';
  singleOwnerReceipt.bill.content.vehicle.ownerName = 'एकल धनी';
  singleOwnerReceipt.bill.content.vehicle.operatorName = 'एकल धनी';

  assert.equal(
    receiptExportValue(makeReceipt(), 'customer'),
    'संचालक: संचालक\nधनीको नाम: सवारी धनी',
  );
  assert.equal(
    receiptExportValue(singleOwnerReceipt, 'customer'),
    'एकल धनी',
  );
});

test('receipt export uses spreadsheet headers, Nepali calendar dates, raw status and two-decimal amounts', () => {
  const receipt = makeReceipt();
  const expectedDate = convertADtoBS(new Date('2026-11-03T00:00:00')).replaceAll('/', '-');
  assert.equal(RECEIPT_EXPORT_HEADERS.receiptNumber, 'रसिद नं.');
  assert.equal(RECEIPT_EXPORT_HEADERS.paymentDate, 'भु. मिति');
  assert.equal(formatReceiptDate(receipt.billingDate), expectedDate);
  assert.equal(formatReceiptDate(receipt.validUntil), expectedDate);
  assert.equal(receiptExportValue(receipt, 'paymentDate'), expectedDate);
  assert.equal(receiptExportValue(receipt, 'validUntil'), expectedDate);
  assert.match(expectedDate, /^\d{4}-\d{2}-\d{2}$/u);
  assert.equal(receiptExportValue(receipt, 'status'), 'CANCELLED');
  assert.equal(receiptExportValue(receipt, 'receiptNumber'), 'MAIN.२३');
  assert.equal(receiptExportValue(receipt, 'finalDigits'), '2211');
  assert.equal(receiptExportValue(receipt, 'totalAmount'), '०.००');
});

test('receipt export CSV keeps owner line breaks inside a cell and follows selected column order', () => {
  const columns: ReceiptColumnId[] = ['receiptNumber', 'customer', 'status', 'totalAmount'];
  const csv = buildReceiptExportCsv([makeReceipt()], columns);

  assert.equal(csv.split('\r\n')[0], '"रसिद नं.","सदस्य नाम","स्थिति","कुल रकम"');
  assert.match(csv, /"संचालक: संचालक\nधनीको नाम: सवारी धनी"/u);
  assert.match(csv, /"CANCELLED","०\.००"$/u);
});

test('receipts table and export include सदस्य नं., सदस्यता प्रकार, and आर्थिक वर्ष by default', () => {
  assert.ok(DEFAULT_RECEIPT_COLUMNS.includes('memberNumber'));
  assert.ok(DEFAULT_RECEIPT_COLUMNS.includes('billingType'));
  assert.ok(DEFAULT_RECEIPT_COLUMNS.includes('fiscalYear'));
  assert.equal(RECEIPT_EXPORT_HEADERS.memberNumber, 'सदस्य नं.');
  assert.equal(RECEIPT_EXPORT_HEADERS.billingType, 'सदस्यता प्रकार');
  assert.equal(RECEIPT_EXPORT_HEADERS.fiscalYear, 'आर्थिक वर्ष');

  const receipt = makeReceipt();
  assert.equal(receiptExportValue(receipt, 'memberNumber'), '36059');
  assert.equal(receiptExportValue(receipt, 'billingType'), 'सदस्यता बिल');
  assert.equal(receiptExportValue(receipt, 'fiscalYear'), '२०८३/८४');

  const projected = normalizeBillsListPayload({
    rows: [
      {
        id: '345',
        receiptNumber: 'T01.345',
        billingType: 'MEMBERSHIP',
        vehicleId: '36059',
        vehicleNumber: 'KA-09-PHA-9009',
        customerName: 'Basanti Devi',
        fiscalYear: '2083/84',
        billingDate: '2026-12-03',
        validUntil: '2026-12-03',
        totalAmount: 700,
        status: 'PAID',
      },
      {
        id: '346',
        receiptNumber: 'MAIN.346',
        billingType: 'GENERAL',
        vehicleId: '',
        vehicleNumber: '',
        customerName: 'ABC Org',
        fiscalYear: '2083/84',
        billingDate: '2026-12-03',
        validUntil: '2026-12-03',
        totalAmount: 500,
        status: 'PAID',
      },
    ],
    total: 2,
    page: 1,
    pageSize: 50,
  });
  assert.equal(projected?.rows[0]?.memberNumber, '36059');
  assert.equal(projected?.rows[1]?.memberNumber, '');

  const queryClient = new QueryClient();
  const html = renderComponentHtml(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(
        AuthProvider,
        null,
        createElement(ReceiptTable, {
          rows: projected?.rows ?? [],
          visibleColumns: DEFAULT_RECEIPT_COLUMNS,
          sortColumn: 'receiptNumber',
          sortDirection: 'desc',
          onSort: () => {},
          onPrint: async () => {},
          printingReceiptId: null,
          onDownload: async () => {},
          onSendSms: async () => {},
          onCancel: async () => {},
          onCorrect: async () => {},
          resolveActionAccess: () => ({ canUpdate: false, canVoid: false, canDelete: false }),
          canCancel: () => false,
          cancelUnavailableReason: () => undefined,
        }),
      ),
    ),
  );

  assertContainsText(html, 'सदस्य नं.');
  assertContainsText(html, 'सदस्यता प्रकार');
  assertContainsText(html, 'आर्थिक वर्ष');
  assertContainsText(html, '36059');
  assertContainsText(html, 'सदस्यता बिल');
  assertContainsText(html, 'सामान्य बिल');
  assertContainsText(html, '२०८३/८४');
});

test('receipts data table shows the shared application loading spinner', () => {
  const html = renderComponentHtml(createElement(ReceiptTable, {
    rows: [],
    visibleColumns: DEFAULT_RECEIPT_COLUMNS,
    sortColumn: 'receiptNumber',
    sortDirection: 'desc',
    onSort: () => {},
    onPrint: async () => {},
    printingReceiptId: null,
    onDownload: async () => {},
    onSendSms: async () => {},
    onCancel: async () => {},
    onCorrect: async () => {},
    canCancel: () => false,
    cancelUnavailableReason: () => undefined,
    isLoading: true,
  }));

  assertContainsText(html, 'रसिदहरू लोड हुँदैछन्...');
  assertContainsText(html, 'aria-busy="true"');
});
