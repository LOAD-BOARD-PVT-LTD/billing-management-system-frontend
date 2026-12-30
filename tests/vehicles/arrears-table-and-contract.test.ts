import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMemberVehicleResource } from '@/features/members/api/member-vehicle.api';
import { normalizeVehicleCompliancePayload } from '@/features/vehicle/api/vehicles-projected.api';
import { createConcurrencyLimiter } from '@/features/vehicle/compliance/hooks/usePageTqmsCompliance';
import { getArrearsListRows, type ArrearsListRow } from '@/features/vehicle/compliance/utils/arrears-list';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import {
  collectArrearsVehicleTypeOptions,
  DOCUMENT_STATUS_LABELS,
  formatArrearsDateBs,
  formatArrearsReceiptNumber,
  getArrearsOwnerDisplayLines,
  getDocumentComplianceStatus,
  getDocumentDetailColumnMeta,
  getDocumentDetailDisplay,
  hasSufficientDocumentCompliance,
  mergeArrearsRowWithTqmsDetails,
  resolveDocumentDownloadUrl,
  resolveDocumentPeriodForRow,
  sortArrearsRows,
  tqmsDetailsToVehicleCompliance,
} from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function makeRow(overrides: Partial<ArrearsListRow> = {}): ArrearsListRow {
  return {
    key: 'row-1',
    vehicleNumber: 'Ba Pra-03-003-PHA-3425',
    vehicleType: 'Container 10 Wheeler 17 Ton',
    ownerName: 'मान राज मोक्तान',
    operatorName: '',
    phone: '9600228877',
    branch: 'Main',
    receiptNumber: '1.90',
    billingDate: '2083-05-22',
    expiryDate: '2083-05-31',
    ...overrides,
  };
}

describe('Bakyauta Myad table formatting, multi-owner logic, and API contract', () => {
  test('getArrearsOwnerDisplayLines renders single and multiple owners using receipt multi-owner conventions', () => {
    assert.deepEqual(
      getArrearsOwnerDisplayLines('मान राज मोक्तान', ''),
      [{ label: 'संचालक:', name: 'मान राज मोक्तान', suffix: '' }],
    );

    assert.deepEqual(
      getArrearsOwnerDisplayLines('Nistha Shrestha', 'Nistha Shrestha'),
      [{ label: 'संचालक:', name: 'Nistha Shrestha', suffix: '' }],
    );

    assert.deepEqual(
      getArrearsOwnerDisplayLines('Basanti Devi Khatri', 'NIKESH MAINALI'),
      [
        { label: 'संचालक:', name: 'NIKESH MAINALI', suffix: '' },
        { label: 'धनीको नाम:', name: 'Basanti Devi Khatri', suffix: '' },
      ],
    );

    assert.deepEqual(
      getArrearsOwnerDisplayLines('', ''),
      [{ label: '', name: '—', suffix: '' }],
    );
  });

  test('formatArrearsDateBs and formatArrearsReceiptNumber match target Devanagari table formatting', () => {
    assert.equal(formatArrearsDateBs('2083-05-22'), '२०८३-०५-२२');
    assert.equal(formatArrearsDateBs('2083/05/31'), '२०८३-०५-३१');
    assert.equal(formatArrearsDateBs('2026-12-03'), '२०८३-०८-१७');
    assert.equal(formatArrearsDateBs(''), '—');

    assert.equal(formatArrearsReceiptNumber('1.90'), '१.९०');
    assert.equal(formatArrearsReceiptNumber('1.206'), '१.२०६');
    assert.equal(formatArrearsReceiptNumber(''), '—');
    assert.equal(formatArrearsReceiptNumber('-'), '—');
  });

  test('sortArrearsRows sorts deterministically by vehicleNumber, ownerName, receiptNumber, and billingDate', () => {
    const rows = [
      makeRow({
        key: 'b',
        vehicleNumber: 'Ba Pra-23-232-GA-2655',
        ownerName: 'Nabina kumari Bhandari',
        receiptNumber: '1.212',
        billingDate: '2083-06-25',
      }),
      makeRow({
        key: 'a',
        vehicleNumber: 'Ba Pra-03-003-PHA-3425',
        ownerName: 'मान राज मोक्तान',
        receiptNumber: '1.90',
        billingDate: '2083-05-22',
      }),
      makeRow({
        key: 'c',
        vehicleNumber: 'Ba Pra-11-654-JA-2342',
        ownerName: 'Nistha Shrestha',
        receiptNumber: '1.206',
        billingDate: '2083-06-23',
      }),
    ];

    assert.deepEqual(
      sortArrearsRows(rows, 'vehicleNumber', 'asc').map((r) => r.key),
      ['a', 'c', 'b'],
    );
    assert.deepEqual(
      sortArrearsRows(rows, 'vehicleNumber', 'desc').map((r) => r.key),
      ['b', 'c', 'a'],
    );
    assert.deepEqual(
      sortArrearsRows(rows, 'receiptNumber', 'asc').map((r) => r.receiptNumber),
      ['1.90', '1.206', '1.212'],
    );
    assert.deepEqual(
      sortArrearsRows(rows, 'billingDate', 'desc').map((r) => r.billingDate),
      ['2083-06-25', '2083-06-23', '2083-05-22'],
    );
  });

  test('normalizeVehicleCompliancePayload maps nested latestReceipt, snake_case aliases, and multi-owner Owners arrays', () => {
    const page = normalizeVehicleCompliancePayload({
      data: {
        total: 2,
        page: 1,
        pageSize: 25,
        rows: [
          {
            key: 'v-10',
            vehicle_id: '36059',
            vehicle_number: 'Ba Pra-03-003-PHA-3425',
            vehicle_type: 'Container 10 Wheeler 17 Ton',
            Owners: [
              { Name: 'NIKESH MAINALI', Phone: '9870932167', Address: 'Hetauda', SanghBranch: 'Loadboard sthaniya' },
              { Name: 'Basanti Devi Khatri', Phone: '9808755661', Address: 'Butwal', SanghBranch: 'Loadboard sthaniya' },
            ],
            latestReceipt: {
              id: '90',
              receiptNumber: '1.90',
              billingDate: '2083-05-22',
              validUntil: '2083-05-31',
              fiscalYear: '2083/84',
              totalAmount: 2500,
            },
            overdueDays: 92,
          },
          {
            vehicleId: '36060',
            vehicleNumber: 'Ba Pra-11-654-JA-2342',
            vehicleType: 'Bus 27 seater',
            ownerName: 'Nistha Shrestha',
            phoneNumber: '9743230202',
            lastReceiptNumber: '1.206',
            lastBillingDate: '2083-06-23',
            expiryDate: '2083-06-31',
          },
        ],
      },
    });

    assert.ok(page);
    assert.equal(page.total, 2);
    assert.equal(page.rows.length, 2);

    const first = page.rows[0]!;
    assert.equal(first.vehicleId, '36059');
    assert.equal(first.operatorName, 'NIKESH MAINALI');
    assert.equal(first.ownerName, 'Basanti Devi Khatri');
    assert.equal(first.phone, '9870932167');
    assert.equal(first.receiptId, '90');
    assert.equal(first.receiptNumber, '1.90');
    assert.equal(first.billingDate, '2083-05-22');
    assert.equal(first.expiryDate, '2083-05-31');
    assert.equal(first.fiscalYear, '2083/84');
    assert.equal(first.totalAmount, 2500);
    assert.equal(first.overdueDays, 92);

    const second = page.rows[1]!;
    assert.equal(second.ownerName, 'Nistha Shrestha');
    assert.equal(second.phone, '9743230202');
    assert.equal(second.receiptNumber, '1.206');
    assert.equal(second.billingDate, '2083-06-23');
    assert.equal(second.expiryDate, '2083-06-31');
  });

  test('TQMS document sub-list helpers format columns, statuses, and expiry sorting for all 4 document views', () => {
    assert.deepEqual(getDocumentDetailColumnMeta('insurance'), { header: 'बीमा कम्पनी', key: 'company' });
    assert.deepEqual(getDocumentDetailColumnMeta('bluebook'), { header: 'जारी मिति', key: 'startDate' });
    assert.deepEqual(getDocumentDetailColumnMeta('checkPass'), { header: 'जारी मिति', key: 'startDate' });
    assert.deepEqual(getDocumentDetailColumnMeta('routePermit'), { header: 'रुट', key: 'route' });

    assert.equal(DOCUMENT_STATUS_LABELS.valid, 'वैध');
    assert.equal(DOCUMENT_STATUS_LABELS.expired, 'म्याद सकियो');
    assert.equal(DOCUMENT_STATUS_LABELS.unknown, 'अज्ञात');

    assert.deepEqual(
      getDocumentDetailDisplay(
        {
          startBs: '2083-07-09',
          startAd: '2026-10-26',
          expiryBs: '2084-07-09',
          expiryAd: '2027-10-26',
          company: 'Rastriya Beema Company Limited',
          policyType: 'Third Party',
          policyNumber: 'POL-4386',
          downloadUrl: 'https://tqms.example/ins.pdf',
        },
        'insurance',
      ),
      {
        primary: 'Rastriya Beema Company Limited',
        downloadUrl: 'https://tqms.example/ins.pdf',
      },
    );

    assert.deepEqual(
      getDocumentDetailDisplay(
        { startBs: '2082-01-15', startAd: '2025-04-28', expiryBs: '2083-01-15', expiryAd: '2026-04-28' },
        'bluebook',
      ),
      { primary: '२०८२-०१-१५', downloadUrl: undefined },
    );
    assert.deepEqual(
      getDocumentDetailDisplay(
        { startBs: '', startAd: '2026-12-03', expiryBs: '', expiryAd: '' },
        'checkPass',
      ),
      { primary: '२०८३-०८-१७', downloadUrl: undefined },
    );
    assert.deepEqual(
      getDocumentDetailDisplay(
        { startBs: '', startAd: '', expiryBs: '', expiryAd: '', route: 'Hetauda - Kathmandu' },
        'routePermit',
      ),
      { primary: 'Hetauda - Kathmandu', downloadUrl: undefined },
    );

    const refDate = new Date('2026-12-04T12:00:00Z');
    assert.equal(
      getDocumentComplianceStatus(
        { startBs: '', startAd: '', expiryBs: '2084-07-09', expiryAd: '2027-10-26' },
        undefined,
        refDate,
      ),
      'valid',
    );
    assert.equal(
      getDocumentComplianceStatus(
        { startBs: '', startAd: '', expiryBs: '2082-07-09', expiryAd: '2025-10-26' },
        undefined,
        refDate,
      ),
      'expired',
    );
    assert.equal(getDocumentComplianceStatus(null, undefined, refDate), 'unknown');
    assert.equal(getDocumentComplianceStatus(null, 'valid', refDate), 'valid');

    const sortedAsc = sortArrearsRows(
      [
        makeRow({ key: 'missing', vehicleNumber: 'Ba Pra-01-001-KHA-0517', expiryDate: '' }),
        makeRow({ key: 'later', vehicleNumber: 'Ba Pra-01-003-KA-4386', expiryDate: '2084-07-09' }),
        makeRow({ key: 'earlier', vehicleNumber: 'Ba Pra-01-001-KHA-2003', expiryDate: '2083-04-10' }),
      ],
      'expiryDate',
      'asc',
    );
    assert.deepEqual(sortedAsc.map((r) => r.key), ['earlier', 'later', 'missing']);
  });

  test('parseMemberVehicleResource and normalizeVehicleCompliancePayload preserve TQMS compliance and document metadata', () => {
    const parsedVehicle = parseMemberVehicleResource({
      id: 901,
      inner_content: {
        VehicleId: '36059',
        VehicleNumber: 'Ba Pra-01-003-KA-4386',
        VehicleType: 'Tanker 6 wheeler 12000 liter',
        Compliance: {
          Insurance: {
            Company: 'Rastriya Beema Company Limited',
            PolicyType: 'Third Party',
            PolicyNumber: 'RBCL-123',
            ExpiryBs: '2084-07-09',
            ExpiryAd: '2027-10-26',
          },
          RoutePermit: {
            Route: 'Hetauda - Birgunj',
            ExpiryBs: '2084-02-15',
          },
        },
        Documents: [
          {
            Type: 'BLUEBOOK',
            Issued: { Bs: '2081-03-10', Ad: '2024-06-24' },
            Expires: { Bs: '2084-03-10', Ad: '2027-06-24' },
            DownloadUrl: 'https://tqms.example/bb.pdf',
          },
          {
            Type: 'CHECK_PASS',
            Issued: { Bs: '2083-01-05', Ad: '2026-04-18' },
            Expires: { Bs: '2083-07-05', Ad: '2026-10-22' },
          },
        ],
        Owners: [{ Name: 'Bhairavi Oil Store', Phone: '9851066718', SanghBranch: 'Narayani Sangh Hetauda' }],
      },
    });

    assert.ok(parsedVehicle);
    assert.equal(parsedVehicle.compliance.insurance.company, 'Rastriya Beema Company Limited');
    assert.equal(parsedVehicle.compliance.insurance.policyNumber, 'RBCL-123');
    assert.equal(parsedVehicle.compliance.insurance.expiryBs, '2084-07-09');
    assert.equal(parsedVehicle.compliance.routePermit.route, 'Hetauda - Birgunj');
    assert.equal(parsedVehicle.compliance.bluebook.startBs, '2081-03-10');
    assert.equal(parsedVehicle.compliance.bluebook.downloadUrl, 'https://tqms.example/bb.pdf');
    assert.equal(parsedVehicle.compliance.checkPass.startBs, '2083-01-05');

    const projectedPage = normalizeVehicleCompliancePayload({
      data: {
        total: 2,
        page: 1,
        pageSize: 25,
        rows: [
          {
            vehicleNumber: 'Ba Pra-01-003-KA-4386',
            vehicleType: 'Tanker 6 wheeler 12000 liter',
            ownerName: 'Bhairavi Oil Store',
            phone: '9851066718',
            insuranceCompany: 'Rastriya Beema Company Limited',
            expiryDate: '2084-07-09',
            documentStatus: 'VALID',
            Documents: [
              {
                Type: 'BLUEBOOK',
                Issued: { Bs: '2082-01-01' },
                Expires: { Bs: '2085-01-01' },
                DownloadUrl: 'https://tqms.example/projected-bb.pdf',
              },
            ],
          },
          {
            vehicleNumber: 'Ba Pra-01-001-KHA-0517',
            ownerName: 'Sunita Shahi',
            phone: '9847752823',
            status: 'unknown',
          },
        ],
      },
    });

    assert.ok(projectedPage);
    const insRow = projectedPage.rows[0]!;
    const insPeriod = resolveDocumentPeriodForRow(insRow, 'insurance');
    assert.equal(insPeriod?.company, 'Rastriya Beema Company Limited');
    assert.equal(insRow.documentStatus, 'valid');
    assert.equal(resolveDocumentPeriodForRow(insRow, 'bluebook')?.downloadUrl, 'https://tqms.example/projected-bb.pdf');

    const unknownRow = projectedPage.rows[1]!;
    assert.equal(unknownRow.documentStatus, 'unknown');
    assert.equal(getDocumentComplianceStatus(resolveDocumentPeriodForRow(unknownRow, 'insurance'), unknownRow.documentStatus), 'unknown');
  });

  test('mergeArrearsRowWithTqmsDetails hydrates Ga Pra-02-001-JHA-2020 and all 4 document views from live TQMS details', () => {
    const emptyProjectedRow = makeRow({
      key: '9396',
      vehicleId: '35634',
      vehicleNumber: 'Ga Pra-02-001-JHA-2020',
      vehicleType: 'Bulker 12 wheeler',
      ownerName: 'Nabina',
      phone: '9600000005',
      branch: 'Loadboard sthaniya',
      receiptNumber: '',
      billingDate: '',
      expiryDate: '',
      documentStatus: 'unknown',
    });

    assert.equal(hasSufficientDocumentCompliance(emptyProjectedRow, 'insurance'), false);
    assert.equal(hasSufficientDocumentCompliance(emptyProjectedRow, 'bluebook'), false);
    assert.equal(hasSufficientDocumentCompliance(emptyProjectedRow, 'checkPass'), false);
    assert.equal(hasSufficientDocumentCompliance(emptyProjectedRow, 'routePermit'), false);

    const liveTqmsDetails = {
      VehicleId: 35634,
      VehicleNumber: 'Ga Pra-02-001-JHA-2020',
      Compliance: {
        Insurance: {
          Company: 'CHANGE insurance',
          PolicyNumber: '1234',
          PolicyType: 'natural calamities',
          StartBs: null,
          StartAd: '2026-12-04',
          ExpiryBs: null,
          ExpiryAd: '2026-12-04',
        },
        CheckPass: {
          StartBs: null,
          StartAd: '2026-06-01',
          ExpiryBs: null,
          ExpiryAd: '2026-12-01',
          DownloadUrl: 'https://tqms.example/cp.pdf',
        },
        RoutePermit: {
          Route: 'Butwal - Narayanghat',
          StartBs: null,
          StartAd: '2026-05-01',
          ExpiryBs: null,
          ExpiryAd: '2027-05-01',
          DownloadUrl: 'https://tqms.example/rp.pdf',
        },
        BlueBook: {
          StartBs: '2081-01-10',
          StartAd: '2024-04-22',
          ExpiryBs: '2084-01-10',
          ExpiryAd: '2027-04-23',
          DownloadUrl: 'https://tqms.example/bb.pdf',
        },
      },
    };

    const compliance = tqmsDetailsToVehicleCompliance(liveTqmsDetails);
    assert.equal(compliance.insurance.expiryBs, '2083-08-18');
    assert.equal(compliance.insurance.company, 'CHANGE insurance');
    assert.equal(compliance.bluebook.expiryBs, '2084-01-10');
    assert.equal(compliance.bluebook.downloadUrl, 'https://tqms.example/bb.pdf');

    const insSameDay = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'insurance',
      liveTqmsDetails,
      new Date('2026-12-04T09:00:00Z'),
    );
    assert.equal(insSameDay.expiryDate, '2083-08-18');
    assert.equal(insSameDay.documentStatus, 'valid');
    assert.equal(hasSufficientDocumentCompliance(insSameDay, 'insurance'), true);
    assert.deepEqual(
      getDocumentDetailDisplay(resolveDocumentPeriodForRow(insSameDay, 'insurance'), 'insurance'),
      {
        primary: 'CHANGE insurance',
        downloadUrl: undefined,
      },
    );

    const insNextDay = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'insurance',
      liveTqmsDetails,
      new Date('2026-12-05T09:00:00Z'),
    );
    assert.equal(insNextDay.documentStatus, 'expired');

    const checkPassMerged = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'checkPass',
      liveTqmsDetails,
      new Date('2026-12-04T09:00:00Z'),
    );
    assert.equal(checkPassMerged.documentStatus, 'expired');
    assert.equal(hasSufficientDocumentCompliance(checkPassMerged, 'checkPass'), true);
    assert.equal(
      getDocumentDetailDisplay(resolveDocumentPeriodForRow(checkPassMerged, 'checkPass'), 'checkPass').downloadUrl,
      'https://tqms.example/cp.pdf',
    );

    const routePermitMerged = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'routePermit',
      liveTqmsDetails,
      new Date('2026-12-04T09:00:00Z'),
    );
    assert.equal(routePermitMerged.documentStatus, 'valid');
    assert.deepEqual(
      getDocumentDetailDisplay(resolveDocumentPeriodForRow(routePermitMerged, 'routePermit'), 'routePermit'),
      {
        primary: 'Butwal - Narayanghat',
        secondary: `जारी: ${formatArrearsDateBs('2026-05-01')}`,
        downloadUrl: 'https://tqms.example/rp.pdf',
      },
    );

    const bluebookMerged = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'bluebook',
      liveTqmsDetails,
      new Date('2026-12-04T09:00:00Z'),
    );
    assert.equal(bluebookMerged.documentStatus, 'valid');
    assert.equal(hasSufficientDocumentCompliance(bluebookMerged, 'bluebook'), true);

    const emptyMerged = mergeArrearsRowWithTqmsDetails(
      emptyProjectedRow,
      'bluebook',
      { VehicleId: 35634, VehicleNumber: 'Ga Pra-02-001-JHA-2020', Compliance: {} },
      new Date('2026-12-04T09:00:00Z'),
    );
    assert.equal(emptyMerged.documentStatus, 'unknown');
  });

  test('createConcurrencyLimiter caps concurrent executions and cleanly removes aborted waiters', async () => {
    const limiter = createConcurrencyLimiter(2);
    let active = 0;
    let peak = 0;

    const runTask = (delayMs: number, value: string, signal?: AbortSignal) => limiter.run(
      () => new Promise<string>((resolve) => {
        active += 1;
        peak = Math.max(peak, active);
        setTimeout(() => {
          active -= 1;
          resolve(value);
        }, delayMs);
      }),
      signal,
    );

    const controller = new AbortController();
    const p1 = runTask(25, 'one');
    const p2 = runTask(25, 'two');
    const pAborted = runTask(10, 'aborted', controller.signal);
    controller.abort();
    const p3 = runTask(10, 'three');

    await assert.rejects(pAborted, { name: 'AbortError' });
    const results = await Promise.all([p1, p2, p3]);
    assert.deepEqual(results, ['one', 'two', 'three']);
    assert.equal(peak, 2);
  });

  test('resolveDocumentDownloadUrl preserves HTTP(S) URLs, rejects protocol-relative paths, and resolves relative TQMS paths', () => {
    assert.equal(resolveDocumentDownloadUrl('https://tqms.example/doc.pdf'), 'https://tqms.example/doc.pdf');
    assert.equal(resolveDocumentDownloadUrl('http://tqms.example/doc.pdf'), 'http://tqms.example/doc.pdf');
    assert.equal(resolveDocumentDownloadUrl('//evil.example/doc.pdf'), undefined);
    assert.equal(resolveDocumentDownloadUrl(''), undefined);

    const prevTqmsBase = process.env.NEXT_PUBLIC_TQMS_BASE_URL;
    const relativeResult = resolveDocumentDownloadUrl('/Uploads/Image/test.png');
    if (prevTqmsBase?.trim()) {
      assert.ok(relativeResult?.startsWith(prevTqmsBase.trim().replace(/\/+$/u, '')));
      assert.ok(relativeResult?.endsWith('/Uploads/Image/test.png'));
    } else {
      assert.equal(relativeResult, undefined);
    }
  });

  test('normalizeVehicleCompliancePayload extracts projected vehicleTypes filter options and collectArrearsVehicleTypeOptions populates all types', () => {
    const projected = normalizeVehicleCompliancePayload({
      total: 1,
      filterOptions: {
        vehicleTypes: ['Bus', { name: 'Mini Truck' }, '—'],
      },
      rows: [
        {
          vehicleId: '101',
          vehicleNumber: 'Ga Pra-01-001-KA-1111',
          vehicleType: 'Tipper',
          ownerName: 'Ram',
        },
      ],
    }, { view: 'membership' });

    assert.ok(projected);
    assert.deepEqual(projected.vehicleTypes, ['Bus', 'Mini Truck']);

    const merged = collectArrearsVehicleTypeOptions({
      projectedVehicleTypes: projected.vehicleTypes,
      tqmsVehicleTypes: [
        { name: 'bus' },
        { name: 'Bulker 12 wheeler' },
        { name: 'Tractor' },
        { name: '—' },
      ],
      rows: projected.rows,
      legacyVehicles: [],
      selectedVehicleType: 'Crane',
    });

    assert.deepEqual(merged, ['Bulker 12 wheeler', 'Bus', 'Crane', 'Mini Truck', 'Tipper', 'Tractor']);

    const pageSource = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.ok(pageSource.includes('useTqmsVehicleTypes(needsTqmsVehicleTypes)'));
    assert.ok(pageSource.includes('collectArrearsVehicleTypeOptions('));
  });

  test('paidExpired and monthlyPaid views enforce configured Admin Settings billing rules instead of bypassing them', () => {
    const makeReceipt = (overrides: {
      id: string;
      vehicleId: string;
      vehicleNumber: string;
      ruleId: string;
      fiscalYear: string;
      billingDate: string;
      periodEnd: string;
    }): ReceiptRecord => ({
      id: overrides.id,
      receiptNumber: `MAIN-${overrides.id}`,
      billingType: 'MEMBERSHIP',
      fiscalYear: overrides.fiscalYear,
      branchName: 'Main',
      vehicleId: overrides.vehicleId,
      vehicleNumber: overrides.vehicleNumber,
      customerName: 'Owner',
      paymentMethod: 'Cash',
      billingDate: overrides.billingDate,
      paymentDate: overrides.billingDate,
      validUntil: overrides.periodEnd,
      finalDigits: '1111',
      status: 'PAID',
      organizationName: 'Sangh',
      userName: 'Admin',
      printedCopyCount: 1,
      subtotal: 500,
      discount: 0,
      totalAmount: 500,
      bill: {
        id: overrides.id,
        receiptNumber: `MAIN-${overrides.id}`,
        fiscalYear: overrides.fiscalYear,
        status: 'PAID',
        createdAt: `${overrides.billingDate}T00:00:00Z`,
        content: {
          fiscalYear: overrides.fiscalYear,
          fiscalYearName: overrides.fiscalYear,
          billingType: 'MEMBERSHIP',
          branch: {
            id: '1',
            name: 'Main',
            BranchCode: 'MAIN',
            address: 'Hetauda',
            phone: '057-520000',
            contactPerson: 'Admin',
          },
          vehicle: {
            id: overrides.vehicleId,
            vehicleNumber: overrides.vehicleNumber,
            vehicleType: 'Truck',
            ownerName: 'Owner',
            phone: '9800000000',
            address: 'Hetauda',
          },
          billingDate: overrides.billingDate,
          periodStart: overrides.billingDate,
          periodEnd: overrides.periodEnd,
          billingMonths: 1,
          items: [
            {
              ruleId: overrides.ruleId,
              feeHeadId: 'fh-1',
              title: 'Fee',
              billingEntityId: 'e1',
              billingEntity: 'Sangh',
              amount: 500,
            },
          ],
          subtotal: 500,
          discount: 0,
          total: 500,
          paymentMethod: 'Cash',
          note: '',
        },
      },
    } as ReceiptRecord);

    const receipts: ReceiptRecord[] = [
      // Matches rule-target and expired -> SHOULD appear in paidExpired
      makeReceipt({
        id: '1',
        vehicleId: 'v1',
        vehicleNumber: 'Ga 1 Kha 1111',
        ruleId: 'rule-target',
        fiscalYear: '2083/2084',
        billingDate: '2024-01-01',
        periodEnd: '2024-02-01',
      }),
      // Paid under OTHER rule and expired -> should NOT appear in paidExpired for rule-target
      makeReceipt({
        id: '2',
        vehicleId: 'v2',
        vehicleNumber: 'Ga 1 Kha 2222',
        ruleId: 'rule-other',
        fiscalYear: '2083/2084',
        billingDate: '2024-01-01',
        periodEnd: '2024-02-01',
      }),
      // Matches rule-target but NOT expired -> should NOT appear in paidExpired
      makeReceipt({
        id: '3',
        vehicleId: 'v3',
        vehicleNumber: 'Ga 1 Kha 3333',
        ruleId: 'rule-target',
        fiscalYear: '2083/2084',
        billingDate: '2026-01-01',
        periodEnd: '2099-01-01',
      }),
    ];

    const paidExpiredRows = getArrearsListRows({
      view: 'paidExpired',
      vehicles: [],
      receipts,
      paidExpiredRuleId: 'rule-target',
      monthlyFiscalYear: '',
      monthlyRuleId: '',
    });
    assert.deepEqual(paidExpiredRows.map((row) => row.vehicleId), ['v1']);

    const monthlyRows = getArrearsListRows({
      view: 'monthlyPaid',
      vehicles: [],
      receipts,
      paidExpiredRuleId: '',
      monthlyFiscalYear: '2083-2084',
      monthlyRuleId: 'rule-other',
    });
    assert.deepEqual(monthlyRows.map((row) => row.vehicleId), ['v2']);

    const pageSource = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.ok(pageSource.includes("const isRuleDrivenView = viewType === 'paidExpired' || viewType === 'monthlyPaid';"));
    assert.ok(pageSource.includes('isProjectedApiEnabled && !(isRuleDrivenView && !arrearsSettingsQuery.isLoading && listRuleDisabled)'));
    assert.equal(pageSource.includes('isProjectedApiEnabled && !isRuleDrivenView'), false);
  });

  test('hydrates alias compliance date keys and Owners from TQMS details, and enforces checkPass/bluebook/routePermit UI contracts (#26, #27, #42, #62)', () => {
    const aliasCompliance = tqmsDetailsToVehicleCompliance({
      VehicleId: 35634,
      VehicleNumber: 'State-1-H1-HH-3434',
      Compliance: {
        CheckPass: {
          IssuedAd: '2026-11-17',
          ValidUntil: '2026-12-15',
        },
        Bluebook: {
          Issued: { Bs: null, Ad: '2026-11-17' },
          Expires: { Bs: null, Ad: '2027-11-17' },
        },
      },
    } as unknown as Parameters<typeof tqmsDetailsToVehicleCompliance>[0]);

    assert.equal(aliasCompliance.checkPass.startBs, '2083-08-01');
    assert.equal(aliasCompliance.checkPass.expiryBs, '2083-08-29');
    assert.equal(aliasCompliance.bluebook.expiryBs, '2084-08-02');

    const rawRow = makeRow({
      vehicleNumber: 'State-1-H1-HH-3434',
      expiryDate: '',
      ownerName: '',
      operatorName: '',
      raw: {
        compliance: {
          checkPass: {
            expiryAd: '2026-12-15',
          },
        },
      },
    });
    assert.equal(resolveDocumentPeriodForRow(rawRow, 'checkPass')?.expiryBs, '2083-08-29');

    const mergedWithOwners = mergeArrearsRowWithTqmsDetails(
      rawRow,
      'routePermit',
      {
        VehicleId: 35634,
        VehicleNumber: 'State-1-H1-HH-3434',
        Owners: [
          { Name: 'Sanchalak One', Phone: '9800000001', IsSanchalak: true },
          { Name: 'Dhani Two', Phone: '9800000002', IsSawariDhani: true },
        ],
        Compliance: {
          RoutePermit: {
            Route: 'Birgunj - Hetauda',
            ExpiryAd: '2027-11-17',
          },
        },
      } as Parameters<typeof mergeArrearsRowWithTqmsDetails>[2],
    );
    assert.equal(mergedWithOwners.ownerName, 'Dhani Two');
    assert.equal(mergedWithOwners.operatorName, 'Sanchalak One');

    const pageSource = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.ok(pageSource.includes("documentKey !== 'bluebook' && documentKey !== 'checkPass'"));
    assert.ok(pageSource.includes("!['bluebook', 'checkPass', 'routePermit'].includes(viewType)"));
    assert.ok(pageSource.includes("viewType !== 'neverBilled'"));
    assert.ok(pageSource.includes("const showReceiptActionButton = !isDocumentView && viewType !== 'neverBilled';"));
    assert.ok(pageSource.includes('{showReceiptActionButton ? ('));
    assert.ok(pageSource.includes('const showTableSkeleton ='));
    assert.ok(pageSource.includes('Array.from({ length: 5 }'));
    assert.equal(pageSource.includes('LoadingSpinner'), false);
    assert.equal(pageSource.includes('धनीको नाम: '), false);
    assert.ok(pageSource.includes("downloadArrearsReport('pdf'"));
  });
});
