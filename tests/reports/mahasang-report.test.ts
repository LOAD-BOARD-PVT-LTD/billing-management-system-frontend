import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { fetchServerMahasangReport } from '@/features/reports/api/reports-v1.api';
import { normalizeServerMahasangRow } from '@/features/reports/components/MahasangReportPage';
import { buildMahasangRows, sortMahasangReportRows } from '@/features/reports/utils/summary-reports';
import {
  DEFAULT_MAHASANG_REPORT_COLUMNS,
  REQUIRED_MAHASANG_REPORT_COLUMNS,
} from '@/features/reports/utils/mahasang-report-columns';
import { buildMahasangFilterOptions, filterMahasangReceipts } from '@/features/reports/utils/mahasang-report-filters';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import { apiClient } from '@/lib/api/client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function makeReceipt(overrides: Partial<ReceiptRecord> = {}): ReceiptRecord {
  return {
    id: 'receipt-1',
    billingType: 'MEMBERSHIP',
    customerPhone: '9800000000',
    customerPanNumber: '',
    receiptNumber: '१०२४',
    fiscalYear: '२०८३/८४',
    vehicleNumber: 'BA 1 CHA 1111',
    finalDigits: '1111',
    customerName: 'सवारी धनी',
    organizationName: 'संस्था',
    billingDate: '२०८३/०७/१७',
    paymentDate: '२०८३/०७/१७',
    validUntil: '२०८४/०७/१७',
    paymentMethod: 'नगद',
    status: 'PAID',
    totalAmount: 3600,
    branchName: 'मुख्य शाखा',
    userName: 'प्रयोगकर्ता',
    bill: {
      id: 'bill-1',
      status: 'PAID',
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: 'vehicle-1',
          vehicleNumber: 'BA 1 CHA 1111',
          vehicleType: 'बस',
          ownerName: 'सवारी धनी',
          operatorName: 'संचालक',
          phone: '9800000001',
          smsPhone: '9800000002',
          address: '',
        },
        customer: undefined,
        branch: { id: 'branch-1', name: 'मुख्य शाखा', BranchCode: '01', address: '', phone: '', contactPerson: '' },
        fiscalYear: 'fy-1',
        fiscalYearName: '२०८३/८४',
        billingDate: '२०८३/०७/१७',
        periodStart: '२०८३/०७/०१',
        periodEnd: '२०८४/०६/३०',
        billingMonths: 12,
        items: [],
        subtotal: 3600,
        discount: 0,
        total: 3600,
        paymentMethod: 'नगद',
        note: 'वार्षिक शुल्क',
      },
    },
    resourceContent: {},
    externalContent: null,
    printedCopyCount: 0,
    ...overrides,
  } as ReceiptRecord;
}

test('Mahasang report includes owner/operator details and falls back to the available phone', () => {
  const [row] = buildMahasangRows([makeReceipt({ customerPhone: '' })]);

  assert.equal(row.ownerName, 'सवारी धनी');
  assert.equal(row.operatorName, 'संचालक');
  assert.equal(row.ownerPhone, '9800000002');
  assert.deepEqual(
    getMemberOwnerDisplayLines(row.ownerName, row.operatorName),
    [
      { label: 'संचालक:', name: 'संचालक', suffix: '' },
      { label: 'धनीको नाम:', name: 'सवारी धनी', suffix: '' },
    ],
  );
});

test('Mahasang report uses a plain name for one owner and retains the complete report column set', () => {
  const [row] = buildMahasangRows([makeReceipt({
    customerName: 'एकल धनी',
    bill: {
      ...makeReceipt().bill,
      content: {
        ...makeReceipt().bill.content,
        vehicle: { ...makeReceipt().bill.content.vehicle, ownerName: 'एकल धनी', operatorName: 'एकल धनी' },
      },
    },
  })]);

  assert.deepEqual(
    getMemberOwnerDisplayLines(row.ownerName, row.operatorName),
    [{ label: '', name: 'एकल धनी', suffix: '' }],
  );
  assert.deepEqual(REQUIRED_MAHASANG_REPORT_COLUMNS, ['vehicleNumber', 'finalDigits']);
  assert.equal(DEFAULT_MAHASANG_REPORT_COLUMNS.length, 16);
});

test('Mahasang report separates paid membership and general income by billing type', () => {
  const [membership] = buildMahasangRows([makeReceipt()]);
  const [general] = buildMahasangRows([makeReceipt({ billingType: 'GENERAL' })]);

  assert.deepEqual(
    [membership.membershipIncome, membership.otherIncome, membership.total],
    [3600, 0, 3600],
  );
  assert.deepEqual(
    [general.membershipIncome, general.otherIncome, general.total],
    [0, 3600, 3600],
  );
});

test('Mahasang income-title filter includes and matches the fee head used by a bill', () => {
  const receipt = makeReceipt({
    bill: {
      ...makeReceipt().bill,
      content: {
        ...makeReceipt().bill.content,
        items: [{
          feeHeadId: 'monthly-fee-head',
          title: 'मासिक शुल्क',
          billingEntityId: '',
          billingEntity: '',
          ruleId: 'vehicle-type-rule',
          amount: 1200,
        }],
      },
    },
  });
  const options = buildMahasangFilterOptions({ receipts: [receipt] });

  assert.ok(options.feeHeads.some((option) => (
    option.value === 'monthly-fee-head' && option.label === 'मासिक शुल्क'
  )));
  assert.deepEqual(filterMahasangReceipts([receipt], {
    fiscalYear: 'all',
    branch: 'all',
    user: 'all',
    billType: 'all',
    feeHead: 'monthly-fee-head',
    dateFrom: '',
    dateTo: '',
    dateBasis: 'paymentDate',
    vehicleTypes: [],
  }), [receipt]);
});

test('Mahasang report shows the current and pre-reconciliation vehicle numbers', () => {
  const [row] = buildMahasangRows([makeReceipt()], [
    { vehicleId: 'vehicle-1', vehicleNumber: 'BA 1 CHA 1111' },
    {
      vehicleId: 'vehicle-2',
      vehicleNumber: 'BA 1 CHA 2222',
      previousVehicleIds: ['vehicle-1'],
      previousVehicleNumbers: ['BA 1 CHA 1111'],
    },
  ]);

  assert.equal(row.vehicleNumber, 'BA 1 CHA 2222');
  assert.equal(row.previousVehicleNumber, 'BA 1 CHA 1111');
});

test('Mahasang report sorts zigzag-ordered receipts in strict FIFO chronological order', () => {
  const dayThreeLatest = makeReceipt({
    id: '100',
    receiptNumber: 'MAIN.100',
    paymentDate: '2026-11-25',
    billingDate: '2026-11-25',
    bill: {
      ...makeReceipt().bill,
      id: '100',
      createdAt: '2026-11-25T11:30:00.000Z',
      content: { ...makeReceipt().bill.content, billingDate: '2026-11-25' },
    },
  });
  const dayOneSecond = makeReceipt({
    id: '10',
    receiptNumber: 'MAIN.10',
    paymentDate: '2026-11-23',
    billingDate: '2026-11-23',
    bill: {
      ...makeReceipt().bill,
      id: '10',
      createdAt: '2026-11-23T06:00:00.000Z',
      content: { ...makeReceipt().bill.content, billingDate: '2026-11-23' },
    },
  });
  const dayTwoOnly = makeReceipt({
    id: '50',
    receiptNumber: 'MAIN.50',
    paymentDate: '2026-11-24',
    billingDate: '2026-11-24',
    bill: {
      ...makeReceipt().bill,
      id: '50',
      createdAt: '2026-11-24T04:15:00.000Z',
      content: { ...makeReceipt().bill.content, billingDate: '2026-11-24' },
    },
  });
  const dayOneFirst = makeReceipt({
    id: '9',
    receiptNumber: 'MAIN.9',
    paymentDate: '2026-11-23',
    billingDate: '2026-11-23',
    bill: {
      ...makeReceipt().bill,
      id: '9',
      createdAt: '2026-11-23T00:00:00.000Z',
      content: { ...makeReceipt().bill.content, billingDate: '2026-11-23' },
    },
  });

  const rows = buildMahasangRows([dayThreeLatest, dayOneSecond, dayTwoOnly, dayOneFirst]);
  assert.deepEqual(
    rows.map((row) => row.receiptNumber),
    ['MAIN.9', 'MAIN.10', 'MAIN.50', 'MAIN.100'],
  );
});

test('Mahasang report ignores synthetic T00:00:00 timestamps and handles same-day numeric & BS date sorting', () => {
  const synthLate = makeReceipt({
    id: '12',
    receiptNumber: 'MAIN.12',
    paymentDate: '२०८३/०७/१७',
    billingDate: '२०८३/०७/१७',
    bill: {
      ...makeReceipt().bill,
      id: '12',
      createdAt: '2026-11-03T00:00:00',
      content: { ...makeReceipt().bill.content, billingDate: '२०८३/०७/१७' },
    },
  });
  const synthEarlyId = makeReceipt({
    id: '9',
    receiptNumber: 'MAIN.9',
    paymentDate: '2083-7-17',
    billingDate: '2083-7-17',
    bill: {
      ...makeReceipt().bill,
      id: '9',
      createdAt: '2026-11-03T00:00:00',
      content: { ...makeReceipt().bill.content, billingDate: '2083-7-17' },
    },
  });
  const earlierBsDay = makeReceipt({
    id: '20',
    receiptNumber: 'MAIN.20',
    paymentDate: '2083-07-05',
    billingDate: '2083-07-05',
    bill: {
      ...makeReceipt().bill,
      id: '20',
      createdAt: '2026-10-22T00:00:00',
      content: { ...makeReceipt().bill.content, billingDate: '2083-07-05' },
    },
  });
  const laterAdEquivalent = makeReceipt({
    id: '21',
    receiptNumber: 'MAIN.21',
    paymentDate: '2026-11-04',
    billingDate: '2026-11-04',
    bill: {
      ...makeReceipt().bill,
      id: '21',
      createdAt: '2026-11-04T02:00:00Z',
      content: { ...makeReceipt().bill.content, billingDate: '2026-11-04' },
    },
  });

  const rows = buildMahasangRows([synthLate, laterAdEquivalent, synthEarlyId, earlierBsDay]);
  assert.deepEqual(
    rows.map((row) => row.receiptNumber),
    ['MAIN.20', 'MAIN.9', 'MAIN.12', 'MAIN.21'],
  );
});

test('normalizeServerMahasangRow + sortMahasangReportRows order camelCase & snake_case payloads FIFO', () => {
  const rawServerRows = [
    {
      receipt_id: '30',
      receipt_number: 'MAIN.30',
      vehicleNumber: 'BA-1-KHA-0030',
      payment_date: '2026-11-24',
      billing_date: '2026-11-24',
      created_at: '2026-11-24T05:00:00Z',
      membershipIncome: 1200,
    },
    {
      id: '10',
      receiptNumber: 'MAIN.10',
      vehicleNumber: 'BA-1-KHA-0010',
      paymentDate: '2026-11-23',
      billingDate: '2026-11-23',
      createdAt: '2026-11-23T09:00:00Z',
      membershipIncome: 1200,
    },
    {
      receipt_id: '2',
      receipt_number: 'MAIN.2',
      vehicleNumber: 'BA-1-KHA-0002',
      payment_date: '2026-11-23',
      billing_date: '2026-11-23',
      created_at: '2026-11-23T03:00:00Z',
      membershipIncome: 1200,
    },
  ];

  const normalized = rawServerRows
    .map((entry, idx) => normalizeServerMahasangRow(entry, idx))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const sorted = sortMahasangReportRows(normalized, 'paymentDate');
  assert.deepEqual(
    sorted.map((row) => row.receiptNumber),
    ['MAIN.2', 'MAIN.10', 'MAIN.30'],
  );
});

test('fetchServerMahasangReport sends vehicleTypes as string[] array and MahasangReportPage never joins it with commas', async () => {
  const originalPost = apiClient.post;
  const sentBodies: unknown[] = [];
  apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
    sentBodies.push(body);
    return {
      rows: [],
      pagination: { page: 1, pageSize: 200, total: 0, totalPages: 1 },
    } as T;
  };

  try {
    await fetchServerMahasangReport({
      page: 1,
      pageSize: 500,
      fiscalYear: '2083/84',
      dateFrom: '2026-10-18',
      dateTo: '2026-12-10',
      dateBasis: 'paymentDate',
      vehicleTypes: ['Container 10 Wheeler 17 Ton', '22 dimensional'],
    });
    await fetchServerMahasangReport({
      page: 1,
      pageSize: 500,
      vehicleTypes: [],
    });
  } finally {
    apiClient.post = originalPost;
  }

  assert.deepEqual(sentBodies[0], {
    page: 1,
    pageSize: 500,
    fiscalYear: '2083/84',
    dateFrom: '2026-10-18',
    dateTo: '2026-12-10',
    dateBasis: 'paymentDate',
    vehicleTypes: ['Container 10 Wheeler 17 Ton', '22 dimensional'],
  });
  assert.deepEqual(sentBodies[1], {
    page: 1,
    pageSize: 500,
  });

  const pageSource = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
  assert.equal(pageSource.includes("selectedVehicleTypes.join(',')"), false);
  assert.ok(pageSource.includes('vehicleTypes: selectedVehicleTypes.length > 0 ? selectedVehicleTypes : undefined'));
});
