import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import {
  buildReceiptSearchIndex,
  compareReceiptsLatestFirst,
  filterReceiptRecords,
  hasEffectiveReceiptSearchQuery,
  matchesReceiptSearch,
  normalizeReceiptApiSearchQuery,
  shouldRunProjectedSearchFallback,
} from '@/features/receipts/utils/receipt-search';
import { createTestReceipt } from '@/tests/helpers/fixtures';

function buildSampleReceipts(): ReceiptRecord[] {
  const nepaliOwnerReceipt = createTestReceipt('101', {
    receiptNumber: 'CIT.101',
    vehicleNumber: 'ME-12-PHA-1213',
    finalDigits: '1213',
    customerName: 'राम बहादुर थापा',
    customerPhone: '9845001122',
    branchName: 'चितवन शाखा',
    userName: 'sita@narayanisangh.com',
    fiscalYear: '2083/84',
    billingDate: '2026-11-10',
    paymentDate: '2026-11-10',
    validUntil: '2026-12-09',
    paymentMethod: 'बैंक',
    status: 'PAID',
    totalAmount: 3500,
    resourceContent: {
      vehicle: {
        Owners: [
          { Name: 'हरि कृष्ण श्रेष्ठ', Type: 'Operator' },
          { OwnerName: 'राम बहादुर थापा', Type: 'Main Owner' },
        ],
      },
    },
  });
  nepaliOwnerReceipt.bill.content.vehicle.ownerName = 'राम बहादुर थापा';
  nepaliOwnerReceipt.bill.content.vehicle.operatorName = 'हरि कृष्ण श्रेष्ठ';
  nepaliOwnerReceipt.bill.content.vehicle.vehicleType = 'Truck 10T';
  nepaliOwnerReceipt.bill.content.vehicle.route = 'नारायणगढ - काठमाडौं';
  nepaliOwnerReceipt.bill.content.vehicle.address = 'भरतपुर-१०';
  nepaliOwnerReceipt.bill.content.vehicle.smsPhone = '9800009999';
  nepaliOwnerReceipt.bill.content.branch.BranchCode = 'CIT';
  nepaliOwnerReceipt.bill.content.createdBy = {
    id: 'u-sita',
    name: 'Sita Sharma',
    username: 'sita@narayanisangh.com',
  };
  nepaliOwnerReceipt.bill.content.note = 'वार्षिक नवीकरण बापत';
  nepaliOwnerReceipt.bill.content.items = [
    {
      feeHeadId: 'fh-1',
      title: 'सदस्यता शुल्क',
      billingEntityId: 'be-1',
      billingEntity: 'नारायणी संघ',
      ruleId: 'r-1',
      amount: 3500,
    },
  ];

  const englishOwnerReceipt = createTestReceipt('205', {
    receiptNumber: 'KTM.205',
    vehicleNumber: 'BA 01 KHA 9988',
    finalDigits: '9988',
    customerName: 'Ramesh Adhikari',
    customerPhone: '9841223344',
    branchName: 'मुख्य कार्यालय (हेटौंडा)',
    userName: 'Admin',
    fiscalYear: '2082/83',
    billingDate: '2026-03-15',
    paymentDate: '2026-03-15',
    validUntil: '2026-04-14',
    paymentMethod: 'नगद',
    status: 'CANCELLED',
    totalAmount: 1850,
  });
  englishOwnerReceipt.bill.content.vehicle.ownerName = 'Ramesh Adhikari';
  englishOwnerReceipt.bill.content.vehicle.operatorName = 'Deepak Magar';
  englishOwnerReceipt.bill.content.branch.BranchCode = 'KTM';

  const generalReceipt = createTestReceipt('309', {
    billingType: 'GENERAL',
    receiptNumber: 'POK.309',
    vehicleNumber: '',
    finalDigits: '',
    customerName: 'Sagar Hardware Traders',
    customerPhone: '9856007788',
    customerPanNumber: '601234567',
    organizationName: 'Sagar Hardware Traders',
    branchName: 'पोखरा शाखा',
    userName: 'Pokhara Operator',
    fiscalYear: '2083/84',
    billingDate: '2026-11-18',
    paymentDate: '2026-11-18',
    validUntil: '',
    paymentMethod: 'चेक',
    status: 'PENDING',
    totalAmount: 4750,
  });
  generalReceipt.bill.content.billingType = 'GENERAL';
  generalReceipt.bill.content.customer = {
    name: 'Sagar Hardware Traders',
    phone: '9856007788',
    address: 'पृथ्वीचोक, पोखरा',
    panNumber: '601234567',
  };
  generalReceipt.bill.content.branch.BranchCode = 'POK';
  generalReceipt.bill.content.note = 'काउन्टर स्टेशनरी बिल';
  generalReceipt.bill.content.items = [
    {
      feeHeadId: 'fh-9',
      title: 'विविध शुल्क',
      billingEntityId: 'be-2',
      billingEntity: 'पोखरा समिति',
      ruleId: null,
      amount: 4750,
    },
  ];

  return [nepaliOwnerReceipt, englishOwnerReceipt, generalReceipt];
}

describe('Receipt search and general filtering', () => {
  it('matches vehicle owner name in Nepali Devanagari and English while preserving Devanagari matras', () => {
    const [nepaliReceipt, englishReceipt] = buildSampleReceipts();

    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम बहादुर'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'थापा'), true);
    // Must not strip vowel matra (ा) and falsely match रमेश with राम
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'रमेश'), false);

    assert.equal(matchesReceiptSearch(englishReceipt, 'ramesh adhikari'), true);
    assert.equal(matchesReceiptSearch(englishReceipt, '  ADHIKARI  '), true);
  });

  it('matches operator name (संचालक) and legacy owner names on multi-owner receipts', () => {
    const [nepaliReceipt, englishReceipt] = buildSampleReceipts();

    assert.equal(matchesReceiptSearch(nepaliReceipt, 'हरि कृष्ण'), true);
    assert.equal(matchesReceiptSearch(englishReceipt, 'Deepak Magar'), true);
  });

  it('matches receipt numbers across English digits, Nepali digits, punctuation variants, and fiscal year format', () => {
    const [nepaliReceipt] = buildSampleReceipts();

    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT.101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT.१०१'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, '१०१'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT 101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT-101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT.101 (२०८३/८४)'), true);
  });

  it('matches combined multi-term queries such as vehicle owner name and receipt number in any order', () => {
    const [nepaliReceipt, englishReceipt] = buildSampleReceipts();

    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम बहादुर CIT.101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम बहादुर CIT.१०१'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'CIT.101 राम बहादुर'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम बहादुर, १०१'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'ME 12 PHA 1213 राम बहादुर'), true);
    assert.equal(matchesReceiptSearch(englishReceipt, 'Ramesh KTM-205'), true);

    // Non-matching second token rejects the record
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम बहादुर CIT.999'), false);
  });

  it('handles copy-pasted UI table prefixes and vehicle number formatting variants', () => {
    const [nepaliReceipt] = buildSampleReceipts();

    assert.equal(matchesReceiptSearch(nepaliReceipt, 'धनीको नाम: राम बहादुर थापा'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'संचालक: हरि कृष्ण श्रेष्ठ'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'रुट: नारायणगढ'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'ME12PHA1213'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'ME 12 PHA १२१३'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, '१२१३'), true);
  });

  it('supports general search across सामान्य बिल and membership fields (phone, PAN, note, status, branch, user, fee head, date, amount)', () => {
    const [nepaliReceipt, englishReceipt, generalReceipt] = buildSampleReceipts();

    // General receipt fields
    assert.equal(matchesReceiptSearch(generalReceipt, 'Sagar Hardware'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'सामान्य बिल'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, '601234567'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, '६०१२३४५६७'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'पृथ्वीचोक'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'विविध शुल्क'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'काउन्टर स्टेशनरी'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'चेक'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, 'बाँकी'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, '4750'), true);
    assert.equal(matchesReceiptSearch(generalReceipt, '४,७५०'), true);

    // Membership receipt additional general fields
    assert.equal(matchesReceiptSearch(nepaliReceipt, '9800009999'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'Sita Sharma'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'चितवन शाखा'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'भुक्तानी'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'Truck 10T'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'नवीकरण'), true);
    assert.equal(matchesReceiptSearch(englishReceipt, 'रद्द'), true);
  });

  it('combines search with fiscalYear, branch, user alias, status, and date filters via filterReceiptRecords', () => {
    const records = buildSampleReceipts();
    const systemUsers = [{ name: 'Sita Sharma', email: 'sita@narayanisangh.com' }];
    const searchIndexMap = new Map(records.map((r) => [r, buildReceiptSearchIndex(r)]));

    const matched = filterReceiptRecords({
      records,
      fiscalYear: '२०८३/८४',
      systemUsers,
      searchIndexMap,
      filters: {
        search: 'राम बहादुर CIT.१०१',
        dateFrom: '2026-11-01',
        dateTo: '2026-11-30',
        branch: 'चितवन शाखा',
        user: 'Sita Sharma',
        status: 'PAID',
      },
    });

    assert.equal(matched.length, 1);
    assert.equal(matched[0].id, '101');

    const statusMismatch = filterReceiptRecords({
      records,
      fiscalYear: 'all',
      systemUsers,
      searchIndexMap,
      filters: {
        search: 'राम बहादुर CIT.101',
        dateFrom: '',
        dateTo: '',
        branch: 'all',
        user: 'all',
        status: 'CANCELLED',
      },
    });
    assert.equal(statusMismatch.length, 0);
  });

  it('normalizes owner/receipt queries and orders latest created bill first regardless of receipt prefix', () => {
    assert.equal(normalizeReceiptApiSearchQuery('धनीको नाम: बसनती देवी T02.५४९'), 'बसनती देवी T02.549');
    assert.equal(normalizeReceiptApiSearchQuery('संचालक: Aman Bahadur '), 'Aman Bahadur');

    const olderMain = createTestReceipt('301', {
      receiptNumber: 'MAIN.301',
      billingDate: '2026-11-30',
      paymentDate: '2026-11-30',
      customerName: 'Dinesh Kumar Shrestha',
    });
    olderMain.bill.createdAt = '2026-11-30T08:00:00Z';

    const newerLodbod = createTestReceipt('538', {
      receiptNumber: 'LB-01.538',
      billingDate: '2026-12-13',
      paymentDate: '2026-12-13',
      customerName: 'Aman Bahadur Gurung',
    });
    newerLodbod.bill.createdAt = '2026-12-13T10:00:00Z';
    newerLodbod.bill.content.vehicle.operatorName = 'Yuijan Operator';

    const newestT02 = createTestReceipt('549', {
      receiptNumber: 'T02.549',
      billingDate: '2026-12-14',
      paymentDate: '2026-12-14',
      customerName: 'Basanti Devi Khatri',
    });
    newestT02.bill.createdAt = '2026-12-14T11:30:00Z';

    const ordered = [olderMain, newerLodbod, newestT02].sort(compareReceiptsLatestFirst);
    assert.deepEqual(ordered.map((r) => r.receiptNumber), ['T02.549', 'LB-01.538', 'MAIN.301']);

    // Owner name, operator name, and formatted receipt number searches all match cleanly
    assert.equal(matchesReceiptSearch(newestT02, 'Basanti Devi Khatri'), true);
    assert.equal(matchesReceiptSearch(newestT02, 'T02.549'), true);
    assert.equal(matchesReceiptSearch(newestT02, 'T02.५४९'), true);
    assert.equal(matchesReceiptSearch(newerLodbod, 'Yuijan Operator'), true);
    assert.equal(matchesReceiptSearch(olderMain, 'MAIN.301'), true);
  });

  it('strips fiscal-year affixes from API queries, supports multi-owner names, rejects punctuation-only queries, and triggers multi-word fallback', () => {
    const [nepaliReceipt, englishReceipt] = buildSampleReceipts();

    // 1. Fiscal-year prefix & parenthesized suffix normalization without affecting ONL-000389 or vehicle numbers
    assert.equal(normalizeReceiptApiSearchQuery('२०८३/८४-CIT.१०१'), 'CIT.101');
    assert.equal(normalizeReceiptApiSearchQuery('2083/2084 - CIT.101'), 'CIT.101');
    assert.equal(normalizeReceiptApiSearchQuery('CIT.101 (२०८३/८४)'), 'CIT.101');
    assert.equal(normalizeReceiptApiSearchQuery('ONL-000389'), 'ONL-000389');
    assert.equal(normalizeReceiptApiSearchQuery('BA-12-JHA-1122'), 'BA-12-JHA-1122');

    // Client-side match on FY-prefixed receipt number & multi-word non-contiguous owner names
    assert.equal(matchesReceiptSearch(nepaliReceipt, '२०८३/८४-CIT.१०१'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'राम थापा'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'थापा राम'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, 'हरि बहादुर'), true);

    // 2. Projected summary row with additional ownerNames array (without resourceContent)
    const multiOwnerSummary = createTestReceipt('777', {
      receiptNumber: 'T02.777',
      customerName: 'Primary Owner',
      ownerNames: ['Primary Owner', 'Secondary Partner Shrestha'],
    });
    assert.equal(matchesReceiptSearch(multiOwnerSummary, 'Secondary Partner'), true);
    assert.equal(matchesReceiptSearch(multiOwnerSummary, 'Shrestha'), true);

    // 3. Punctuation-only queries must NOT match everything
    assert.equal(hasEffectiveReceiptSearchQuery(','), false);
    assert.equal(hasEffectiveReceiptSearchQuery('---'), false);
    assert.equal(hasEffectiveReceiptSearchQuery('CIT.101'), true);
    assert.equal(matchesReceiptSearch(nepaliReceipt, ','), false);
    assert.equal(matchesReceiptSearch(nepaliReceipt, '---'), false);

    // 4. Fallback triggers on multi-word queries even when backend returns literal-only partial rows
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'राम थापा',
        apiSearch: 'राम थापा',
        rows: [nepaliReceipt],
      }),
      true,
    );
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'CIT.१०१',
        apiSearch: 'CIT.101',
        rows: [nepaliReceipt],
      }),
      false,
    );
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'Sita',
        apiSearch: 'Sita',
        rows: [],
      }),
      true,
    );
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: ',',
        apiSearch: '',
        rows: [englishReceipt],
      }),
      false,
    );
  });

  it('returns all 4 linked receipts for the same vehicleId across renamed plates while isolating differing vehicleIds on reused plates (C6)', () => {
    const withSameVehicleId = (receipt: ReceiptRecord, vehicleId = '36099'): ReceiptRecord => ({
      ...receipt,
      bill: {
        ...receipt.bill,
        content: {
          ...receipt.bill.content,
          vehicle: { ...receipt.bill.content.vehicle, id: vehicleId },
        },
      },
    });
    const bill384 = withSameVehicleId(createTestReceipt('384', {
      receiptNumber: '05.384',
      vehicleNumber: 'Ba Pra-23-78-GA-0877',
      currentVehicleNumber: 'Ba Pra-23-78-GA-0870',
      finalDigits: '0877',
      customerName: 'aman test',
    }));
    const bill287 = withSameVehicleId(createTestReceipt('287', {
      receiptNumber: 'MAIN.287',
      vehicleNumber: 'Ba Pra-23-78-GA-0870',
      currentVehicleNumber: 'Ba Pra-23-78-GA-0870',
      finalDigits: '0870',
      customerName: 'Anjana theeng Tamang',
    }));
    const bill284 = withSameVehicleId(createTestReceipt('284', {
      receiptNumber: 'MAIN.284',
      vehicleNumber: 'Ba Pra-23-78-GA-0870',
      currentVehicleNumber: 'Ba Pra-23-78-GA-0870',
      finalDigits: '0870',
      customerName: 'Anjana theeng Tamang',
    }));
    const bill281 = withSameVehicleId(createTestReceipt('281', {
      receiptNumber: 'MAIN.281',
      vehicleNumber: 'Ba Pra-23-78-GA-0870',
      currentVehicleNumber: 'Ba Pra-23-78-GA-0870',
      finalDigits: '0870',
      customerName: 'Anjana theeng Tamang',
    }));
    const reusedPlateDifferentVehicle = withSameVehicleId(createTestReceipt('999', {
      receiptNumber: 'MAIN.999',
      vehicleNumber: 'Ba Pra-23-78-GA-0877',
      currentVehicleNumber: 'Ba Pra-23-78-GA-0877',
      finalDigits: '0877',
      customerName: 'New Reused Owner',
    }), '99999');
    const rows = [bill384, bill287, bill284, bill281, reusedPlateDifferentVehicle];

    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'Ba Pra-23-78-GA-0870',
        apiSearch: 'Ba Pra-23-78-GA-0870',
        rows,
      }),
      false,
    );
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'Ba Pra-23-78-GA-0877',
        apiSearch: 'Ba Pra-23-78-GA-0877',
        rows,
      }),
      false,
    );

    const matchByNew = filterReceiptRecords({
      records: rows,
      filters: { search: 'Ba Pra-23-78-GA-0870', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
      fiscalYear: 'all',
    });
    assert.deepEqual(matchByNew.map((r) => r.id), ['384', '287', '284', '281']);

    const matchByOld = filterReceiptRecords({
      records: rows,
      filters: { search: 'Ba Pra-23-78-GA-0877', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
      fiscalYear: 'all',
    });
    assert.deepEqual(matchByOld.map((r) => r.id), ['384', '287', '284', '281', '999']);

    const matchSpecificReceipt = filterReceiptRecords({
      records: rows,
      filters: { search: 'MAIN.284', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
      fiscalYear: 'all',
    });
    assert.deepEqual(matchSpecificReceipt.map((r) => r.id), ['284']);
  });
});
