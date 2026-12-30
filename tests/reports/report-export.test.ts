import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

import {
  generateReportExcelBytes,
  generateReportPdfBytes,
  type ReportExportTemplate,
} from '@/shared/report-export';
import {
  buildAmdaniExportRows,
  createAmdaniReportTemplate,
} from '@/features/reports/templates/amdani-report.template';
import { fetchAllServerReportRows } from '@/features/reports/api/reports-v1.api';
import {
  createFeeHeadWiseReportTemplate,
  createMahasangReportTemplate,
  createMemberTransactionReportTemplate,
  createVehicleCategoryReportTemplate,
  formatFeeHeadWiseRemark,
} from '@/features/reports/templates/report-templates';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { buildMahasangRows } from '@/features/reports/utils/summary-reports';
import { buildMemberTransactionProfile } from '@/features/reports/utils/member-transaction-report';
import { createReceiptsExportTemplate } from '@/features/receipts/utils/receipt-export';
import { createMembersExportTemplate } from '@/features/members/utils/export-members';
import { createVehicleBlacklistExportTemplate } from '@/features/vehicle/blacklist/utils/vehicle-blacklist-export';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';

const loadLocalAsset = async (assetPath: string) => {
  const relativePath = assetPath.replace(/^\/+/u, '');
  const buf = await readFile(path.join(process.cwd(), 'public', relativePath));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
};

function makeReceipt(id: string, overrides: Partial<ReceiptRecord> = {}): ReceiptRecord {
  return {
    id,
    billingType: 'MEMBERSHIP',
    customerPhone: '9855057608',
    customerPanNumber: '',
    receiptNumber: `MAIN.${id}`,
    fiscalYear: '2083/84',
    vehicleNumber: 'BA PRA-06-001-KA-0033',
    finalDigits: '0033',
    customerName: 'Laxmi Sunrise Bank Limited',
    organizationName: 'नारायणी यातायात व्यवसायी संघ',
    billingDate: '2026-11-23',
    paymentDate: '2026-11-23',
    validUntil: '2027-07-15',
    paymentMethod: 'नगद',
    status: 'PAID',
    totalAmount: 2200,
    branchName: 'Main Branch',
    userName: 'Admin',
    printedCopyCount: 1,
    bill: {
      id,
      receiptNumber: `MAIN.${id}`,
      createdAt: '2026-11-23T06:00:00.000Z',
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: `v-${id}`,
          vehicleNumber: 'BA PRA-06-001-KA-0033',
          vehicleType: 'Truck',
          ownerName: 'Laxmi Sunrise Bank Limited',
          operatorName: 'Sharada Readymix Concrete Pvt. Ltd',
          phone: '9855057608',
          address: 'हेटौंडा',
          route: 'हेटौंडा - काठमाडौं',
        },
        branch: {
          id: '1',
          name: 'Main Branch',
          BranchCode: 'MAIN',
          address: 'हेटौंडा -४, पारिजातपथ',
          phone: '',
          contactPerson: '',
        },
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-11-23',
        periodStart: '2026-11-23',
        periodEnd: '2027-07-15',
        billingMonths: 8,
        items: [
          {
            feeHeadId: '3',
            title: 'सदस्यता शुल्क',
            billingEntityId: '1',
            billingEntity: 'नारायणी यातायात व्यवसायी संघ',
            ruleId: '5',
            amount: 2200,
          },
        ],
        subtotal: 2200,
        discount: 0,
        total: 2200,
        paymentMethod: 'नगद',
        note: 'मासिक बापत',
      },
    },
    ...overrides,
  };
}

describe('Centralized generic report PDF & Excel export engine', () => {
  it('fetches all pages from server-backed reports before client export', async () => {
    const requestedPages: Array<{ page?: number; pageSize?: number }> = [];
    const rows = await fetchAllServerReportRows(async (params) => {
      requestedPages.push({ page: params?.page, pageSize: params?.pageSize });
      const page = params?.page ?? 1;
      return {
        rows: page === 1 ? [{ id: 'one' }, { id: 'two' }] : [{ id: 'three' }],
        total: 3,
        page,
        pageSize: params?.pageSize ?? 500,
        summary: null,
        columns: [],
      };
    }, { fiscalYear: '2083/84' });

    assert.deepEqual(rows, [{ id: 'one' }, { id: 'two' }, { id: 'three' }]);
    assert.deepEqual(requestedPages, [
      { page: 1, pageSize: 200 },
      { page: 2, pageSize: 200 },
    ]);
  });

  it('stops paginating and deduplicates rows when the server repeats page 1 or duplicate IDs', async () => {
    const requestedPages: number[] = [];
    const rows = await fetchAllServerReportRows(async (params) => {
      const requestedPage = params?.page ?? 1;
      requestedPages.push(requestedPage);
      return {
        rows: [{ id: '83', receiptNumber: 'MAIN.83' }, { id: '90', receiptNumber: 'MAIN.90' }],
        total: 38,
        page: 1,
        pageSize: 25,
        summary: null,
        columns: [],
      };
    }, { fiscalYear: '2083/84' });

    assert.deepEqual(rows, [
      { id: '83', receiptNumber: 'MAIN.83' },
      { id: '90', receiptNumber: 'MAIN.90' },
    ]);
    assert.deepEqual(requestedPages, [1, 2]);
  });

  it('exports Amdani vehicle numbers and a dedicated अन्तिम अंक column in Excel', async () => {
    const receipts = Array.from({ length: 24 }, (_, idx) => makeReceipt(String(idx + 1), {
      totalAmount: (idx + 1) * 1000,
      billingType: idx % 5 === 0 ? 'GENERAL' : 'MEMBERSHIP',
    }));

    const rows = buildAmdaniExportRows(receipts);
    assert.equal(rows.length, 24);
    assert.equal(rows[0]?.finalDigits, '0033');
    assert.equal(rows[0].otherAmount, 1000);
    assert.equal(rows[0].membershipAmount, 0);
    assert.equal(rows[1].membershipAmount, 2000);
    assert.equal(rows[1].otherAmount, 0);

    const template = createAmdaniReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
        reportTitle: 'दैनिक आम्दानी',
        reportDateRange: '२०८३/०८/०७ - २०८३/०८/०७',
        reportDateLine: '२०८३/०८/०७ देखि २०८३/०८/०७ सम्म',
      },
      filename: 'dainik-amdani-test',
      includeHeader: true,
    });

    const pdfBytes = await generateReportPdfBytes(template, rows, { loadAsset: loadLocalAsset });
    assert.ok(pdfBytes.length > 3000, 'Expected substantial multi-page PDF bytes');
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');

    const excelBytes = generateReportExcelBytes(template, rows);
    assert.ok(excelBytes.length > 2000, 'Expected valid OOXML xlsx bytes');
    // ZIP magic bytes PK\x03\x04
    assert.equal(excelBytes[0], 0x50);
    assert.equal(excelBytes[1], 0x4b);
    assert.equal(excelBytes[2], 0x03);
    assert.equal(excelBytes[3], 0x04);

    const excelText = new TextDecoder().decode(excelBytes);
    assert.ok(excelText.includes('आम्दानी शिर्षक'), 'Excel should include grouped header label');
    assert.ok(excelText.includes('कारोबार मिति'), 'Excel should include transaction date group header');
    assert.equal(template.columns.some((column) => column.id === 'finalDigits'), true);
    const vehicleColumn = template.columns.find((column) => column.id === 'vehicleNumber');
    const finalDigitsColumn = template.columns.find((column) => column.id === 'finalDigits');
    assert.equal(vehicleColumn?.pdfValue(rows[0], 0), 'BA PRA-06-001-KA-0033');
    assert.equal(finalDigitsColumn?.label, 'अन्तिम अंक');
    assert.ok(excelText.includes('BA PRA-06-001-KA'));
    assert.ok(excelText.includes('अन्तिम अंक'));
    assert.ok(excelText.includes('0033'));
    assert.equal(excelText.includes('antim anka:'), false);
    assert.ok(excelText.includes('mergeCells'), 'Excel should include merged cells for header groups');
    assert.equal(template.header?.subtitle, 'शाखा: Main Branch');
    assert.equal(template.header?.leftMeta, 'कार्यालय: Main Branch, हेटौंडा -४, पारिजातपथ');
  });

  it('exports Amdani क्र.सं. (serial) and अवधी (महिना) strictly as integers in both PDF and Excel', async () => {
    const receipt = makeReceipt('501');
    receipt.bill.content.billingMonths = 2.6;
    const rows = buildAmdaniExportRows([receipt]);
    assert.equal(rows[0]?.billingMonths, 3);

    const template = createAmdaniReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
        reportTitle: 'दैनिक आम्दानी',
        reportDateRange: '२०८३/०८/०७ - २०८३/०८/०७',
        reportDateLine: '२०८३/०८/०७ देखि २०८३/०८/०७ सम्म',
      },
      filename: 'amdani-integer-columns',
      includeHeader: true,
    });

    const serialColumn = template.columns.find((col) => col.id === 'serial');
    const monthsColumn = template.columns.find((col) => col.id === 'billingMonths');
    assert.equal(serialColumn?.excelNumFmt, 'integer');
    assert.equal(monthsColumn?.excelNumFmt, 'integer');
    assert.equal(serialColumn?.pdfValue(rows[0], 0), '०००१');
    assert.equal(serialColumn?.excelValue?.(rows[0], 0), 1);

    const fractionalRow = { ...rows[0], billingMonths: 2.6 };
    assert.equal(monthsColumn?.pdfValue(fractionalRow, 0), '३');
    assert.equal(monthsColumn?.excelValue?.(fractionalRow, 0), 3);

    const pdfBytes = await generateReportPdfBytes(template, [fractionalRow], { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');

    const excelBytes = generateReportExcelBytes(template, [fractionalRow]);
    const excelText = new TextDecoder().decode(excelBytes);
    assert.ok(excelText.includes('numFmtId="1"'), 'Styles XML must define integer format numFmtId="1"');
    assert.match(excelText, /<c r="A\d+" t="n" s="14"><v>1<\/v><\/c>/u);
    assert.match(excelText, /<c r="L\d+" t="n" s="14"><v>3<\/v><\/c>/u);
    assert.match(excelText, /<c r="I\d+" t="n" s="7"><v>2200<\/v><\/c>/u);
  });

  it('works generically with any custom report template', async () => {
    type SimpleRow = { code: string; name: string; amount: number };
    const template: ReportExportTemplate<SimpleRow> = {
      id: 'custom-test',
      filename: 'custom-test',
      orientation: 'portrait',
      header: {
        organizationName: 'Test Org',
        title: 'Custom Report',
      },
      columns: [
        { id: 'code', label: 'Code', width: 20, pdfValue: (r) => r.code },
        { id: 'name', label: 'Name', width: 50, pdfValue: (r) => r.name },
        { id: 'amount', label: 'Amount', width: 30, align: 'right', pdfValue: (r) => r.amount.toFixed(2), excelValue: (r) => r.amount },
      ],
      summaryFooter: (rows) => [
        { label: `Count: ${rows.length}` },
        { label: 'Total', value: String(rows.reduce((s, r) => s + r.amount, 0)) },
      ],
    };

    const rows: SimpleRow[] = [
      { code: 'A1', name: '=HYPERLINK("bad")', amount: 150 },
      { code: 'A2', name: 'Normal Row', amount: 250 },
    ];

    const pdfBytes = await generateReportPdfBytes(template, rows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');

    const excelBytes = generateReportExcelBytes(template, rows);
    const excelText = new TextDecoder().decode(excelBytes);
    assert.ok(excelText.includes('&apos;=HYPERLINK'), 'Formula injection should be neutralized in Excel strings');
  });

  it('safely renders Nepali Danda (।), Double Danda (॥), em-dash (—), and mixed scripts without WinAnsi crashes', async () => {
    const receiptWithSpecialChars = makeReceipt('99', {
      totalAmount: 13900,
      paymentMethod: 'QR',
    });
    receiptWithSpecialChars.bill.content.note = 'म.विमा २ जना सहित नया दर्ता । पौष ३० सम्मको मासिक शुल्क असुल ॥ मो बैंक ७।३० — “विशेष” ₹500';
    const rows = buildAmdaniExportRows([receiptWithSpecialChars]);
    const template = createAmdaniReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
        reportTitle: 'दैनिक आम्दानी',
        reportDateRange: '२०८३/०८/०७ - २०८३/०८/०७',
        reportDateLine: '२०८३/०८/०७ देखि २०८३/०८/०७ सम्म',
      },
      filename: 'special-chars-test',
    });

    const pdfBytes = await generateReportPdfBytes(template, rows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');
    assert.ok(pdfBytes.length > 2000);

    const excelBytes = generateReportExcelBytes(template, rows);
    const excelText = new TextDecoder().decode(excelBytes);
    assert.ok(excelText.includes('पौष ३० सम्मको मासिक शुल्क असुल'), 'Nepali remarks should be preserved verbatim in Excel');
    assert.ok(excelText.includes('BA PRA-06-001-KA'), 'Vehicle number prefix should be present in Excel');
    assert.ok(excelText.includes('0033'), 'Final digits should be present in Excel');
    assert.equal(excelText.includes('antim anka:'), false, 'antim anka text should not be inlined inside vehicle number');
    assert.ok(excelText.includes('13900'), 'Numeric amount should be present in Excel');
  });

  it('exports all centralized report & directory templates cleanly to both PDF and Excel', async () => {
    const receipt = makeReceipt('101');
    const sharedHeader = {
      organizationName: 'नारायणी यातायात व्यवसायी संघ',
      branchName: 'Main Branch',
      officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
      reportTitle: 'परीक्षण रिपोर्ट',
      reportDateRange: '२०८३/०८/०७',
      reportDateLine: '२०८३/०८/०७',
    };

    // 1. FeeHeadWise template
    const fhTemplate = createFeeHeadWiseReportTemplate({
      header: sharedHeader,
      visibleFeeHeads: [{ id: '3', fiscalYear: '2083/84', name: 'सदस्यता शुल्क', status: 'ACTIVE' }],
      allFeeHeads: [{ id: '3', fiscalYear: '2083/84', name: 'सदस्यता शुल्क', status: 'ACTIVE' }],
    });
    const fhRows = [{ receipt, rowNumber: 1, amounts: { '3': 2200 }, operatorName: 'Sharada' }];
    assert.equal(String.fromCharCode(...(await generateReportPdfBytes(fhTemplate, fhRows, { loadAsset: loadLocalAsset })).slice(0, 5)), '%PDF-');
    const feeHeadExcel = new TextDecoder().decode(generateReportExcelBytes(fhTemplate, fhRows));
    assert.ok(feeHeadExcel.includes('सदस्यता शुल्क'));
    assert.ok(feeHeadExcel.includes('अन्तिम अङ्क'));
    assert.ok(feeHeadExcel.includes('0033'));

    // 2. Mahasang template
    const mahasangTemplate = createMahasangReportTemplate({
      header: sharedHeader,
      visibleColumns: ['vehicleNumber', 'finalDigits', 'ownerName', 'receiptNumber', 'membershipIncome', 'total'],
      columnLabels: {
        vehicleNumber: 'गाडी नं.',
        finalDigits: 'अन्तिम अङ्क',
        previousVehicleNumber: 'पुरानो गाडी नं.',
        vehicleType: 'सवारी प्रकार',
        ownerName: 'धनीको नाम',
        ownerPhone: 'धनीको फोन',
        note: 'कैफियत',
        receiptNumber: 'रसिद नं.',
        membershipIncome: 'सदस्यताबाट',
        otherIncome: 'अन्य आम्दानी',
        total: 'जम्मा',
        periodMonths: 'अवधि महिना',
        paymentMethod: 'भुक्तानी तरिका',
        billingDate: 'का. मिति',
        periodStart: 'देखि',
        periodEnd: 'सम्म',
      },
    });
    const mahasangRows = [{
      id: '101',
      vehicleNumber: 'NA-6-KHA-1023',
      finalDigits: '1023',
      previousVehicleNumber: '—',
      vehicleType: 'Truck',
      ownerName: 'Raju Thapa',
      operatorName: '',
      ownerPhone: '9851043617',
      note: 'मासिक बापत ।',
      receiptNumber: '5.2829',
      membershipIncome: 2200,
      otherIncome: 0,
      total: 2200,
      periodMonths: 1,
      paymentMethod: 'नगद',
      billingDate: '2026-11-23',
      periodStart: '2026-11-23',
      periodEnd: '2026-12-22',
    }];
    assert.equal(String.fromCharCode(...(await generateReportPdfBytes(mahasangTemplate, mahasangRows, { loadAsset: loadLocalAsset })).slice(0, 5)), '%PDF-');
    const mahasangExcel = new TextDecoder().decode(generateReportExcelBytes(mahasangTemplate, mahasangRows));
    assert.ok(mahasangExcel.includes('NA-6-KHA'));
    assert.equal(mahasangExcel.includes('antim anka:'), false);
    assert.ok(mahasangExcel.includes('अन्तिम अङ्क'));
    assert.ok(mahasangExcel.includes('1023'));
    assert.equal(mahasangTemplate.columns.some((column) => column.id === 'finalDigits'), true);
    const mahasangVehicleColumn = mahasangTemplate.columns.find((column) => column.id === 'vehicleNumber');
    assert.equal(mahasangVehicleColumn?.pdfValue(mahasangRows[0], 0), 'NA-6-KHA-1023');
    assert.equal(mahasangTemplate.header?.subtitle, 'शाखा: Main Branch');
    assert.equal(mahasangTemplate.header?.leftMeta, 'कार्यालय: Main Branch, हेटौंडा -४, पारिजातपथ');

    // 3. Vehicle Category template
    const vcTemplate = createVehicleCategoryReportTemplate({ header: sharedHeader });
    const vcRows = [{ ...mahasangRows[0], route: 'हेटौंडा - काठमाडौं', routePermitExpiry: '2084-01-01' }];
    assert.equal(String.fromCharCode(...(await generateReportPdfBytes(vcTemplate, vcRows, { loadAsset: loadLocalAsset })).slice(0, 5)), '%PDF-');
    const vehicleCategoryExcel = new TextDecoder().decode(generateReportExcelBytes(vcTemplate, vcRows));
    assert.ok(vehicleCategoryExcel.includes('हेटौंडा - काठमाडौं'));
    assert.ok(vehicleCategoryExcel.includes('अन्तिम अङ्क'));
    assert.ok(vehicleCategoryExcel.includes('1023'));

    // 4. Member Transaction template
    const mtTemplate = createMemberTransactionReportTemplate({
      header: sharedHeader,
      filename: 'member-tx',
      profile: [['सवारी नं.', 'NA-6-KHA-1023'], ['धनीको नाम', 'Raju Thapa']],
    });
    assert.equal(mtTemplate.header.subtitle, undefined);
    assert.equal(mtTemplate.header.rightMeta, undefined);
    assert.equal(mtTemplate.header.continuationLine?.includes('मिति:'), false);
    assert.equal(mtTemplate.columns.some((col) => col.id === 'vehicleNumber'), false);
    assert.equal(mtTemplate.columns.some((col) => col.id === 'finalDigits'), false);

    const mtRows = [{
      paymentDate: '2026-11-23',
      validUntil: '2026-12-22',
      receiptNumber: '5.2829',
      remarks: 'Main Branch',
      totalAmount: 2200,
      extraAmount: 150,
    }];
    assert.equal(String.fromCharCode(...(await generateReportPdfBytes(mtTemplate, mtRows, { loadAsset: loadLocalAsset })).slice(0, 5)), '%PDF-');
    const memberTransactionExcel = new TextDecoder().decode(generateReportExcelBytes(mtTemplate, mtRows));
    assert.ok(memberTransactionExcel.includes('5.2829'));
    assert.ok(memberTransactionExcel.includes('Main Branch'));
    assert.equal(memberTransactionExcel.includes('अन्तिम अङ्क'), false);
    assert.equal(memberTransactionExcel.includes('शाखा: Main Branch'), false);
    assert.equal(memberTransactionExcel.includes('मिति: २०८३/०८/०७'), false);
    assert.equal(mtTemplate.columns.find((col) => col.id === 'extraAmount')?.pdfValue(mtRows[0], 0), '०');

    // 5. Receipts, Members, Vehicle Blacklist templates
    const receiptsTemplate = createReceiptsExportTemplate(['receiptNumber', 'vehicleNumber', 'customer', 'totalAmount'], '2083/84');
    const receiptsExcelXml = new TextDecoder().decode(generateReportExcelBytes(receiptsTemplate, [receipt]));
    assert.ok(receiptsExcelXml.includes('BA PRA-06-001-KA'));
    assert.ok(receiptsExcelXml.includes('0033'));

    const membersTemplate = createMembersExportTemplate();
    assert.ok(membersTemplate.columns.length === 15);
    assert.equal(membersTemplate.columns.some((c) => c.id === 'finalDigits'), true);
    assert.equal(membersTemplate.columns.some((c) => c.id === 'tags'), true);
    assert.equal(membersTemplate.columns.some((c) => c.id === 'email'), false);
    assert.equal(membersTemplate.columns.some((c) => c.id === 'branchName'), false);

    const blacklistTemplate = createVehicleBlacklistExportTemplate();
    assert.ok(blacklistTemplate.columns.length === 9);
    assert.equal(blacklistTemplate.columns.some((c) => c.id === 'finalDigits'), true);
  });

  it('aligns Amdani totals directly beneath membership (H), other (I), and grand total (J) columns and includes अन्तिम अंक', async () => {
    const receipts = [
      makeReceipt('1', { billingType: 'MEMBERSHIP', totalAmount: 312386.74 }),
      makeReceipt('2', { billingType: 'GENERAL', totalAmount: 1130 }),
    ];
    const rows = buildAmdaniExportRows(receipts);
    const template = createAmdaniReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
        reportTitle: 'दैनिक आम्दानी',
        reportDateRange: '२०८३/०८/०७',
        reportDateLine: '२०८३/०८/०७',
      },
      filename: 'amdani-aligned-totals',
      includeHeader: true,
    });

    const excelBytes = generateReportExcelBytes(template, rows);
    const excelXml = new TextDecoder().decode(excelBytes);

    assert.ok(excelXml.includes('अन्तिम अंक'), 'Amdani Excel should include अन्तिम अंक column');
    assert.equal(excelXml.includes('antim anka:'), false, 'Amdani Excel should not inline antim anka inside vehicle number');

    // Header (4 rows: org, subtitle, title, meta) + blank (1) + group header (1) + column header (1) = 7;
    // data rows = 2 (rows 8-9); column-aligned totals row sits flush at row 10.
    const totalsRowNum = 10;
    const totalsRowMatch = excelXml.match(new RegExp(`<row r="${totalsRowNum}"[^>]*>.*?</row>`));
    assert.ok(totalsRowMatch, `Expected totals row at row ${totalsRowNum}`);
    const totalsRowXml = totalsRowMatch[0];

    assert.ok(excelXml.includes(`<mergeCell ref="A${totalsRowNum}:H${totalsRowNum}"/>`), 'Leading columns A:H should merge for total label');
    assert.ok(totalsRowXml.includes(`<c r="A${totalsRowNum}" t="inlineStr" s="11"><is><t xml:space="preserve">जम्मा (२ वटा)</t></is></c>`));
    assert.ok(totalsRowXml.includes(`<c r="I${totalsRowNum}" t="n" s="12"><v>312386.74</v></c>`), 'Membership total must sit directly under column I');
    assert.ok(totalsRowXml.includes(`<c r="J${totalsRowNum}" t="n" s="12"><v>1130</v></c>`), 'Other total must sit directly under column J');
    assert.ok(totalsRowXml.includes(`<c r="K${totalsRowNum}" t="n" s="12"><v>313516.74</v></c>`), 'Grand total must sit directly under column K');

    for (const colLetter of ['L', 'M', 'N', 'O', 'P']) {
      assert.ok(
        totalsRowXml.includes(`<c r="${colLetter}${totalsRowNum}" s="8"/>`),
        `Trailing column ${colLetter} in totals row should be an empty bordered cell`,
      );
      assert.ok(!excelXml.includes(`${colLetter}${totalsRowNum}:`), `No merge should span into ${colLetter}`);
    }

    const minWidths: Record<number, number> = { 9: 13, 10: 11, 11: 13 };
    for (const [colIndexStr, expectedMinWidth] of Object.entries(minWidths)) {
      const colIndex = Number(colIndexStr);
      const colMatch = excelXml.match(new RegExp(`<col min="${colIndex}" max="${colIndex}" width="(\\d+)" customWidth="1"/>`));
      assert.ok(colMatch && Number(colMatch[1]) >= expectedMinWidth, `Amount column ${colIndex} width should fit formatted totals without ###`);
    }

    assert.equal(template.columns[3]?.id, 'vehicleType');
    assert.equal(template.columns[3]?.label, 'सवारी प्रकार');
    assert.equal(Boolean(template.columns[3]?.pdfHidden), false);
    assert.equal(template.columns.find((col) => col.id === 'remarks')?.label, 'कैफियत');
    assert.equal(Boolean(template.columns.find((col) => col.id === 'phone')?.pdfHidden), false);
    assert.ok(excelXml.includes('सवारी प्रकार'), 'Excel must include सवारी प्रकार column');
    assert.ok(excelXml.includes('धनीको फोन'), 'Excel must include धनीको फोन column');
    assert.ok(excelXml.includes('कैफियत'), 'Excel must use कैफियत label instead of विवरण');

    const pdfBytes = await generateReportPdfBytes(template, rows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');

    const emptyPdfBytes = await generateReportPdfBytes(template, [], { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...emptyPdfBytes.slice(0, 5)), '%PDF-');
  });

  it('exports member transaction 11-field header (single vs two owners) cleanly without Sakha/Miti header or Antim Anka/Vehicle table columns, showing branch in कैफियत and 0 in जम्मा मध्ये', async () => {
    const sharedHeader = {
      organizationName: 'नारायणी यातायात व्यवसायी संघ',
      branchName: 'Main Branch',
      officeAddress: 'हेटौंडा -४, पारिजातपथ',
      reportTitle: 'सदस्यता तथा कारोबार रिपोर्ट',
      reportDateRange: '२०८३/०८/१२',
      reportDateLine: '२०८३/०८/१२',
    };
    const twoOwnerProfile = buildMemberTransactionProfile({
      vehicleNumber: 'DH-02-JHA-0200',
      ownerName: 'Bomjan Jamuna',
      operatorName: 'GANGA JAMUNA',
      phone: '9860000000',
      insuranceNumber: '',
      address: 'Madhesh Province (P2), Mahottari, local, 09',
      insuranceDate: '',
      printDate: '२०८३-०८-१२',
      vehicleType: '22 dimensional',
      checkpassDate: '',
      bluebookDate: '',
      insuranceCompany: '',
    });
    const twoOwnerTemplate = createMemberTransactionReportTemplate({
      header: sharedHeader,
      filename: 'member-tx-two-owners',
      profile: twoOwnerProfile,
      includeHeader: true,
    });
    const rows = [
      { paymentDate: '2026-11-23', validUntil: '2026-12-22', receiptNumber: 'MAIN.1', remarks: 'Kathmandu', totalAmount: 2200.5, extraAmount: 100.25 },
      { paymentDate: '2026-11-24', validUntil: '2026-12-23', receiptNumber: 'MAIN.2', remarks: 'Main Branch', totalAmount: 2200, extraAmount: 300 },
    ];

    const excelXml = new TextDecoder().decode(generateReportExcelBytes(twoOwnerTemplate, rows));

    // Without subtitle row, 11 metaPairs occupy 4 rows (rows 4..7) in a 3-column grid across 7 columns (A:G).
    for (const metaRow of [4, 5, 6]) {
      assert.ok(excelXml.includes(`<mergeCell ref="A${metaRow}:C${metaRow}"/>`), `Row ${metaRow} should merge A:C`);
      assert.ok(excelXml.includes(`<mergeCell ref="D${metaRow}:E${metaRow}"/>`), `Row ${metaRow} should merge D:E`);
      assert.ok(excelXml.includes(`<mergeCell ref="F${metaRow}:G${metaRow}"/>`), `Row ${metaRow} should merge F:G`);
    }
    assert.ok(excelXml.includes('<mergeCell ref="A7:C7"/>'), 'Row 7 should merge A:C');
    assert.ok(excelXml.includes('<mergeCell ref="D7:E7"/>'), 'Row 7 should merge D:E');
    for (const column of ['F', 'G']) {
      assert.ok(excelXml.includes(`<c r="${column}7" s="9"/>`), `Unused slot ${column}7 should be styled cleanly`);
    }
    assert.ok(excelXml.includes('सवारी नं.: DH-02-JHA-0200'));
    assert.ok(excelXml.includes('संचालक: GANGA JAMUNA\nधनीको नाम: Bomjan Jamuna'));
    assert.ok(!excelXml.includes(': संचालक:'), 'Label-less multiline owner entry must not have a leading colon');
    assert.ok(excelXml.includes('Kathmandu'));
    assert.ok(excelXml.includes('Main Branch'));
    assert.equal(excelXml.includes('शाखा: Main Branch'), false);
    assert.equal(excelXml.includes('मिति: २०८३/०८/१२'), false);

    // Blank row 8 + header row 9 + 2 data rows (10-11) -> totals row sits flush at row 12
    const totalsRowNum = 12;
    const totalsRowMatch = excelXml.match(new RegExp(`<row r="${totalsRowNum}"[^>]*>.*?</row>`));
    assert.ok(totalsRowMatch, `Expected totals row at row ${totalsRowNum}`);
    const totalsRowXml = totalsRowMatch[0];

    assert.ok(excelXml.includes(`<mergeCell ref="A${totalsRowNum}:E${totalsRowNum}"/>`), 'Leading columns A:E should merge for total label');
    assert.ok(totalsRowXml.includes(`<c r="A${totalsRowNum}" t="inlineStr" s="11"><is><t xml:space="preserve">जम्मा (२ वटा)</t></is></c>`));
    assert.ok(totalsRowXml.includes(`<c r="F${totalsRowNum}" t="n" s="12"><v>4400.5</v></c>`), 'Total amount must sit directly under column F');
    assert.ok(totalsRowXml.includes(`<c r="G${totalsRowNum}" t="n" s="12"><v>0</v></c>`), 'Extra amount must always be 0 under column G');

    const twoOwnerPdf = await generateReportPdfBytes(twoOwnerTemplate, rows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...twoOwnerPdf.slice(0, 5)), '%PDF-');

    // Single-owner edge case (shows only धनीको नाम, no संचालक) + empty transactions edge case
    const singleOwnerProfile = buildMemberTransactionProfile({
      vehicleNumber: 'BA-1-KHA-2222',
      ownerName: 'Single Owner Name',
      operatorName: '',
      phone: '',
    });
    const singleOwnerTemplate = createMemberTransactionReportTemplate({
      header: sharedHeader,
      filename: 'member-tx-single-owner',
      profile: singleOwnerProfile,
      includeHeader: true,
    });
    const singleOwnerExcel = new TextDecoder().decode(generateReportExcelBytes(singleOwnerTemplate, []));
    assert.ok(singleOwnerExcel.includes('धनीको नाम: Single Owner Name'));
    assert.ok(!singleOwnerExcel.includes('संचालक:'));
    const emptyPdf = await generateReportPdfBytes(singleOwnerTemplate, [], { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...emptyPdf.slice(0, 5)), '%PDF-');
  });

  it('exports Mahasangh Excel and PDF reports in strict FIFO chronological order', async () => {
    const earliest = makeReceipt('5', {
      receiptNumber: 'MAIN.5',
      vehicleNumber: 'NA-1-KHA-0005',
      finalDigits: '0005',
      paymentDate: '2026-11-21',
      billingDate: '2026-11-21',
      bill: {
        ...makeReceipt('5').bill,
        createdAt: '2026-11-21T03:00:00.000Z',
        content: {
          ...makeReceipt('5').bill.content,
          billingDate: '2026-11-21',
          vehicle: { ...makeReceipt('5').bill.content.vehicle, vehicleNumber: 'NA-1-KHA-0005' },
        },
      },
    });
    const middle = makeReceipt('12', {
      receiptNumber: 'MAIN.12',
      vehicleNumber: 'NA-1-KHA-0012',
      finalDigits: '0012',
      paymentDate: '2026-11-22',
      billingDate: '2026-11-22',
      bill: {
        ...makeReceipt('12').bill,
        createdAt: '2026-11-22T06:00:00.000Z',
        content: {
          ...makeReceipt('12').bill.content,
          billingDate: '2026-11-22',
          vehicle: { ...makeReceipt('12').bill.content.vehicle, vehicleNumber: 'NA-1-KHA-0012' },
        },
      },
    });
    const latest = makeReceipt('25', {
      receiptNumber: 'MAIN.25',
      vehicleNumber: 'NA-1-KHA-0025',
      finalDigits: '0025',
      paymentDate: '2026-11-23',
      billingDate: '2026-11-23',
      bill: {
        ...makeReceipt('25').bill,
        createdAt: '2026-11-23T09:00:00.000Z',
        content: {
          ...makeReceipt('25').bill.content,
          billingDate: '2026-11-23',
          vehicle: { ...makeReceipt('25').bill.content.vehicle, vehicleNumber: 'NA-1-KHA-0025' },
        },
      },
    });

    const fifoRows = buildMahasangRows([latest, earliest, middle]);
    assert.deepEqual(fifoRows.map((row) => row.receiptNumber), ['MAIN.5', 'MAIN.12', 'MAIN.25']);

    const template = createMahasangReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'हेटौंडा',
        reportTitle: 'महासंघ रिपोर्ट',
        reportDateRange: '२०८३/०८/०५ - २०८३/०८/०७',
        reportDateLine: '२०८३/०८/०५ देखि २०८३/०८/०७ सम्म',
      },
      visibleColumns: ['vehicleNumber', 'finalDigits', 'receiptNumber', 'billingDate', 'total'],
      columnLabels: {
        vehicleNumber: 'गाडी नं.',
        finalDigits: 'अन्तिम अङ्क',
        previousVehicleNumber: 'पुरानो गाडी नं.',
        vehicleType: 'सवारी प्रकार',
        ownerName: 'धनीको नाम',
        ownerPhone: 'धनीको फोन',
        note: 'कैफियत',
        receiptNumber: 'रसिद नं.',
        membershipIncome: 'सदस्यताबाट',
        otherIncome: 'अन्य आम्दानी',
        total: 'जम्मा',
        periodMonths: 'अवधि महिना',
        paymentMethod: 'भुक्तानी तरिका',
        billingDate: 'का. मिति',
        periodStart: 'देखि',
        periodEnd: 'सम्म',
      },
    });

    const excelXml = new TextDecoder().decode(generateReportExcelBytes(template, fifoRows));
    const idx5 = excelXml.indexOf('MAIN.5');
    const idx12 = excelXml.indexOf('MAIN.12');
    const idx25 = excelXml.indexOf('MAIN.25');
    assert.ok(idx5 > -1 && idx12 > idx5 && idx25 > idx12, 'Excel export should preserve FIFO order');

    const pdfBytes = await generateReportPdfBytes(template, fifoRows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');
  });

  it('fits compact Amdani PDF rows cleanly (~25+ rows on page 1) with vertical-only row borders while keeping Excel 15 columns', async () => {
    const receipts = Array.from({ length: 25 }, (_, index) => {
      const receipt = makeReceipt(String(19722 + index), {
        receiptNumber: `1.${19722 + index}`,
        vehicleNumber: `P1-02-001-KHA-${1000 + index}`,
        finalDigits: String(1000 + index),
        customerName: `सिप्रदि ट्रेडिङ्ग प्रा.ली. ${index + 1}`,
        totalAmount: 2200,
      });
      receipt.bill.content.vehicle.operatorName = '';
      receipt.bill.content.billingMonths = 1;
      receipt.bill.content.note = 'मो बैंक २।३०';
      return receipt;
    });

    const template = createAmdaniReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'मुख्य कार्यालय, हेटौंडा',
        officeAddress: 'मुख्य कार्यालय, हेटौंडा',
        reportTitle: 'दैनिक आम्दानी',
        reportDateRange: '२०८३/०२/३१ - २०८३/०२/३१',
        reportDateLine: '२०८३/०२/३१ देखि २०८३/०२/३१ सम्म',
      },
      filename: 'compact-amdani-test',
      includeHeader: true,
    });

    assert.equal(template.pdfLayout?.rowBorders, 'vertical-only');
    assert.equal(Boolean(template.columns.find((col) => col.id === 'finalDigits')?.pdfHidden), false);
    assert.equal(Boolean(template.columns.find((col) => col.id === 'phone')?.pdfHidden), false);
    assert.equal(Boolean(template.columns.find((col) => col.id === 'vehicleType')?.pdfHidden), false);
    assert.equal(template.columns.find((col) => col.id === 'remarks')?.label, 'कैफियत');
    assert.equal(template.columns.length, 16);

    const rows25 = buildAmdaniExportRows(receipts);
    const pdf25 = await generateReportPdfBytes(template, rows25, { loadAsset: loadLocalAsset });
    const doc25 = await PDFDocument.load(pdf25);
    assert.equal(doc25.getPageCount(), 1, '25 compact single-line Amdani rows plus header and totals must fit on 1 page');

    const rows60 = Array.from({ length: 60 }, (_, idx) => ({
      ...rows25[idx % rows25.length],
      id: `row-${idx + 1}`,
      receiptNumber: `1.${19722 + idx}`,
    }));
    const pdf60 = await generateReportPdfBytes(template, rows60, { loadAsset: loadLocalAsset });
    const doc60 = await PDFDocument.load(pdf60);
    assert.equal(doc60.getPageCount(), 2, '60 compact single-line Amdani rows must fit cleanly across 2 pages');

    const excelXml = new TextDecoder().decode(generateReportExcelBytes(template, rows25));
    assert.ok(excelXml.includes('अन्तिम अंक'), 'Excel export must retain अन्तिम अंक column');
    assert.ok(excelXml.includes('धनीको फोन'), 'Excel export must retain धनीको फोन column');
  });

  it('keeps finalDigits (अन्तिम अङ्क) in English digits across report UI and all PDF/Excel templates', () => {
    const headerDetails = {
      organizationName: 'नारायणी यातायात व्यवसायी संघ',
      branchName: 'Main Branch',
      officeAddress: 'हेटौंडा',
      reportTitle: 'Test Report',
      reportDateRange: '२०८३/०८/२४ - २०८३/०८/२४',
      reportDateLine: '२०८३/०८/२४ देखि २०८३/०८/२४ सम्म',
    };

    const amdaniTemplate = createAmdaniReportTemplate({ header: headerDetails, filename: 'amdani' });
    const amdaniFinalDigits = amdaniTemplate.columns.find((col) => col.id === 'finalDigits');
    const [amdaniRow] = buildAmdaniExportRows([makeReceipt('1', { vehicleNumber: 'BA-1-KHA-4567', finalDigits: '४५६७' })]);
    assert.equal(amdaniFinalDigits?.pdfValue(amdaniRow, 0), '4567');
    assert.equal(amdaniFinalDigits?.excelValue?.(amdaniRow, 0), '4567');

    const feeHeadTemplate = createFeeHeadWiseReportTemplate({
      header: headerDetails,
      visibleFeeHeads: [],
      allFeeHeads: [],
    });
    const feeHeadFinalDigits = feeHeadTemplate.columns.find((col) => col.id === 'finalDigits');
    const feeHeadRow = {
      receipt: makeReceipt('2', { vehicleNumber: 'KA-9-BA-0205', finalDigits: '०२०५' }),
      rowNumber: 1,
      amounts: {},
      operatorName: '',
    };
    assert.equal(feeHeadFinalDigits?.pdfValue(feeHeadRow, 0), '0205');

    const mahasangTemplate = createMahasangReportTemplate({
      header: headerDetails,
      visibleColumns: ['vehicleNumber', 'finalDigits'],
      columnLabels: {
        vehicleNumber: 'गाडी नं.',
        finalDigits: 'अन्तिम अङ्क',
        previousVehicleNumber: 'पुरानो गाडी नं.',
        vehicleType: 'सवारी प्रकार',
        ownerName: 'धनीको नाम',
        ownerPhone: 'धनीको फोन',
        note: 'कैफियत',
        receiptNumber: 'रसिद नं.',
        membershipIncome: 'सदस्यताबाट',
        otherIncome: 'अन्य आम्दानी',
        total: 'जम्मा',
        periodMonths: 'अवधि महिना',
        paymentMethod: 'भुक्तानी तरिका',
        billingDate: 'का. मिति',
        periodStart: 'देखि',
        periodEnd: 'सम्म',
      },
    });
    const mahasangFinalDigits = mahasangTemplate.columns.find((col) => col.id === 'finalDigits');
    const mahasangRow = {
      id: '1',
      vehicleNumber: 'GA-02-TA-0202',
      finalDigits: '०२०२',
      branchId: '1',
      branchName: 'Main Branch',
      previousVehicleNumber: '—',
      vehicleType: 'Truck',
      ownerName: 'Owner',
      operatorName: '',
      ownerPhone: '9800000000',
      note: '',
      receiptNumber: 'MAIN.1',
      membershipIncome: 1000,
      otherIncome: 0,
      total: 1000,
      periodMonths: 1,
      paymentMethod: 'Cash',
      billingDate: '2026-12-10',
      paymentDate: '2026-12-10',
      periodStart: '2026-12-10',
      periodEnd: '2026-12-10',
    };
    assert.equal(mahasangFinalDigits?.pdfValue(mahasangRow, 0), '0202');
    assert.equal(mahasangFinalDigits?.excelValue?.(mahasangRow, 0), '0202');

    const vehicleCatTemplate = createVehicleCategoryReportTemplate({ header: headerDetails });
    const vehicleCatFinalDigits = vehicleCatTemplate.columns.find((col) => col.id === 'finalDigits');
    const vehicleCatRow = {
      vehicleNumber: 'State-4-E-AA-5699',
      finalDigits: '५६९९',
      vehicleType: 'Truck',
      route: '-',
      routePermitExpiry: '-',
      ownerName: 'Owner',
      operatorName: '',
      note: '',
      receiptNumber: 'MAIN.2',
      membershipIncome: 1000,
      otherIncome: 0,
      total: 1000,
      periodMonths: 1,
      paymentMethod: 'Cash',
      billingDate: '2026-12-10',
      periodStart: '2026-12-10',
      periodEnd: '2026-12-10',
    };
    assert.equal(vehicleCatFinalDigits?.pdfValue(vehicleCatRow, 0), '5699');
  });

  it('Sirsak Anusar orders all fee heads 1,2,3,4... at bottom, excludes phone from owner, and renders branch + tippani in कैफियत', async () => {
    const receiptWithNote = makeReceipt('10', { branchName: 'Main Branch' });
    receiptWithNote.bill.content.note = 'टिप्पणी विवरण';
    receiptWithNote.bill.content.vehicle.phone = '9812345678';

    const receiptBranchOnly = makeReceipt('11', { branchName: 'Birgunj Branch' });
    receiptBranchOnly.bill.content.note = '';

    assert.equal(formatFeeHeadWiseRemark(receiptWithNote), 'Main Branch - टिप्पणी विवरण');
    assert.equal(formatFeeHeadWiseRemark(receiptBranchOnly), 'Birgunj Branch');

    const allFeeHeads = [
      { id: 'fh-a', code: '74', displayOrder: 1, fiscalYear: '2083/84', name: 'सदस्यता शुल्क', status: 'ACTIVE' as const },
      { id: 'fh-b', code: '82', displayOrder: 2, fiscalYear: '2083/84', name: 'विलम्ब शुल्क', status: 'ACTIVE' as const },
      { id: 'fh-c', code: '99', displayOrder: 3, fiscalYear: '2083/84', name: 'विपद कोष', status: 'ACTIVE' as const },
      { id: 'fh-d', code: '105', displayOrder: 4, fiscalYear: '2083/84', name: 'प्रवेश सहयोग', status: 'ACTIVE' as const },
    ];
    const template = createFeeHeadWiseReportTemplate({
      header: {
        organizationName: 'नारायणी यातायात व्यवसायी संघ',
        branchName: 'Main Branch',
        officeAddress: 'हेटौंडा',
        reportTitle: 'शीर्षक अनुसार रिपोर्ट',
        reportDateRange: '२०८३/०८/२४',
        reportDateLine: '२०८३/०८/२४',
      },
      visibleFeeHeads: [allFeeHeads[1]],
      allFeeHeads,
      legendTitle: '2083/84 का सबै शुल्क शीर्षक',
    });

    assert.equal(template.columns.find((col) => col.id === 'fh-fh-b')?.label, '२. विलम्ब शुल्क');
    assert.deepEqual(template.footerLegend?.items, [
      '१. सदस्यता शुल्क',
      '२. विलम्ब शुल्क',
      '३. विपद कोष',
      '४. प्रवेश सहयोग',
    ]);

    const rows = [
      { receipt: receiptWithNote, rowNumber: 1, amounts: { 'fh-b': 500 }, operatorName: '' },
      { receipt: receiptBranchOnly, rowNumber: 2, amounts: { 'fh-b': 300 }, operatorName: '' },
    ];
    const ownerCol = template.columns.find((col) => col.id === 'owner');
    const noteCol = template.columns.find((col) => col.id === 'note');
    const ownerLines = ownerCol?.pdfValue(rows[0], 0);
    assert.equal(JSON.stringify(ownerLines).includes('9812345678'), false);
    assert.equal(noteCol?.pdfValue(rows[0], 0), 'Main Branch - टिप्पणी विवरण');
    assert.equal(noteCol?.pdfValue(rows[1], 1), 'Birgunj Branch');

    const excelText = new TextDecoder().decode(generateReportExcelBytes(template, rows));
    assert.ok(excelText.includes('2083/84 का सबै शुल्क शीर्षक'));
    assert.ok(excelText.includes('१. सदस्यता शुल्क'));
    assert.ok(excelText.includes('४. प्रवेश सहयोग'));
    assert.ok(excelText.includes('Main Branch - टिप्पणी विवरण'));

    const pdfBytes = await generateReportPdfBytes(template, rows, { loadAsset: loadLocalAsset });
    assert.equal(String.fromCharCode(...pdfBytes.slice(0, 5)), '%PDF-');
  });

  it('Mahasangh report aligns numeric columns center/right and constrains long owner text wrapping', () => {
    const mahasangSource = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
    assert.ok(mahasangSource.includes('max-w-52 space-y-0.5 [overflow-wrap:anywhere]'));
    assert.ok(mahasangSource.includes("headerClassName: 'min-w-28 text-right'"));
    assert.ok(mahasangSource.includes("headerClassName: 'min-w-24 text-center'"));

    const dataTableSource = readWorkspaceFile('features', 'reports', 'components', 'ReportDataTable.tsx');
    assert.ok(dataTableSource.includes("headerClassName: 'w-14 text-center'"));
  });
});
