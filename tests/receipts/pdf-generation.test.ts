import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  formatDocumentCurrency,
  formatAmountInNepaliWords,
  formatDocumentCount,
  formatReceiptSerialNumber,
} from '@/shared/document-generation/utils/format-currency';
import {
  formatDocumentNepaliDate,
  formatDocumentNepaliTimestampDate,
  formatDocumentTime,
  formatDocumentEnglishTimestamp,
} from '@/shared/document-generation/utils/format-date';
import {
  BILL_FOOTER_LABELS,
  getBillFooterDetails,
} from '@/shared/document-generation/utils/bill-footer';
import {
  BOX_BORDER_THICKNESS,
  HEADER_RULE_THICKNESS,
  SIGNATURE_LINE_THICKNESS,
  SUBHEADER_RULE_THICKNESS,
  createReceiptPdfBytes,
  formatReceiptBillNumber,
  formatReceiptFiscalYear,
  formatReceiptPaymentMethod,
  formatReceiptRemarks,
  getReceiptConstantContacts,
} from '@/features/receipts/services/receipt-pdf-generator';
import { resolveOrganizationBranch } from '@/features/receipts/utils/resolve-organization-branch';
import { createReceiptPdfBlob } from '@/features/receipts/services/receipt-document.service';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { fontasyFromUnicode } from '@/utils/fontasy-himali/fromUnicode';
import type { BillResourceContent, SavedBill } from '@/features/billing/model/bill.types';
import fs from 'node:fs';
import path from 'node:path';

describe('5. PDF and Document Output', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('converts the fiscal-year label fully to Fontasy glyphs', () => {
    assert.equal(fontasyFromUnicode('आर्थिक वर्ष:'), 'cfly{s jí{:');
  });

  test('resolves only the selected branch contact from organization context', () => {
    const branches = [
      { name: 'चितवन', phoneNumbers: ['०५६ ५९५२०८'] },
      { name: 'काठमाडौं', phoneNumbers: ['०१ ५१९५४७७'] },
    ];

    assert.deepEqual(resolveOrganizationBranch('काठमाडौं', branches), branches[1]);
    assert.equal(resolveOrganizationBranch('all', branches), undefined);
  });

  describe('Document Currency & Words Formatting', () => {
    test('formats numeric currency amounts with Nepali comma separation and slash decimal separator', () => {
      assert.equal(formatDocumentCurrency(1500), '१,५००/००');
      assert.equal(formatDocumentCurrency(20), '२०/००');
      assert.equal(formatDocumentCurrency(1234567.5), '१२,३४,५६७/५०');
      assert.equal(formatDocumentCurrency(0), '०/००');
    });

    test('formats serial numbers zero-padded from ०१ and bill numbers with Nepali numerals including numeric branch codes', () => {
      assert.equal(formatReceiptSerialNumber(1), '०१');
      assert.equal(formatReceiptSerialNumber(2), '०२');
      assert.equal(formatReceiptSerialNumber(10), '१०');

      assert.equal(formatReceiptBillNumber('MAIN.689', 'MAIN'), 'MAIN.६८९');
      assert.equal(formatReceiptBillNumber('05.589', '05'), '०५.५८९');
      assert.equal(formatReceiptBillNumber('1.19722', '1'), '१.१९७२२');
      assert.equal(formatReceiptBillNumber('589', '05'), '०५.५८९');
      assert.equal(formatReceiptBillNumber('LB-01.472', 'LB-01'), 'LB-०१.४७२');
      assert.equal(formatReceiptBillNumber('472', 'MAIN'), 'MAIN.४७२');
      assert.equal(formatReceiptBillNumber('ONL-000389'), 'ONL-०००३८९');
    });

    test('formats payment method and remarks in Nepali cleanly', () => {
      assert.equal(formatReceiptPaymentMethod('Cash'), 'नगद');
      assert.equal(formatReceiptPaymentMethod('नगद'), 'नगद');
      assert.equal(formatReceiptPaymentMethod('Bank'), 'बैंक');
      assert.equal(formatReceiptPaymentMethod(''), 'नगद');

      assert.equal(formatReceiptRemarks(''), '—');
      assert.equal(formatReceiptRemarks('Cash'), 'नगद');
      assert.equal(formatReceiptRemarks('वार्षिक शुल्क'), 'वार्षिक शुल्क');
    });

    test('formats amounts in Nepali words correctly', () => {
      assert.equal(formatAmountInNepaliWords(1500), 'एक हजार पाँच सय रुपैयाँ मात्र');
      assert.equal(formatAmountInNepaliWords(0), 'शून्य रुपैयाँ मात्र');
      assert.equal(formatAmountInNepaliWords(2), 'दुई रुपैयाँ मात्र');
      assert.equal(formatAmountInNepaliWords(22), 'बाइस रुपैयाँ मात्र');
      assert.equal(fontasyFromUnicode('दुई'), 'b"O{');
    });

    test('formats count in Nepali digits', () => {
      assert.equal(formatDocumentCount(1), '१');
      assert.equal(formatDocumentCount(12), '१२');
    });
  });

  describe('Document Date & Time Formatting', () => {
    test('formats Nepali dates correctly', () => {
      assert.equal(formatDocumentNepaliDate('2081-05-15'), '२०८१/०५/१५');
      assert.equal(formatDocumentNepaliDate(''), '');
    });

    test('formats Nepali print timestamp date and 24-hour Nepali time without AM/PM', () => {
      const iso = '2026-10-31T10:30:45.000Z';
      const englishDate = formatDocumentEnglishTimestamp(iso);
      assert.ok(englishDate.length > 0);
      assert.ok(!englishDate.includes('NaN'));

      const nepaliPrintDate = formatDocumentNepaliTimestampDate(iso);
      assert.match(nepaliPrintDate, /^[०-९]{4}\/[०-९]{2}\/[०-९]{2}$/u);

      const timeStr = formatDocumentTime(iso);
      // 10:30:45 UTC = 16:15:45 Asia/Kathmandu
      assert.equal(timeStr, '१६:१५:४५');
      assert.equal(/AM|PM|पूर्वाह्न|अपराह्न/iu.test(timeStr), false);
    });
  });

  describe('Bill Footer & Signatures Hierarchy', () => {
    const dummyBranch = {
      id: 'BR-1',
      name: 'KTM Branch',
      BranchCode: 'KTM',
      address: 'Kathmandu',
      phone: '01',
      contactPerson: 'Manager',
    };

    test('uses correct Nepali signature labels', () => {
      assert.equal(BILL_FOOTER_LABELS.payerSignature, 'बुझाउनेको सही');
      assert.equal(BILL_FOOTER_LABELS.receiverSignature, 'बुझिलिनेको सही');
    });

    test('resolves issuer name and Nepali BS footer date cleanly', () => {
      // 1. With creator name
      const withName = getBillFooterDetails({
        createdBy: { id: 'U1', name: 'Ram Accountant', username: 'ram' },
        branch: dummyBranch,
      }, '2026-10-31T10:30:45Z');
      assert.equal(withName.issuedBy, 'Ram Accountant');
      assert.match(withName.date, /^[०-९]{4}\/[०-९]{2}\/[०-९]{2}$/u);
      assert.equal(withName.time, '१६:१५:४५');

      // 2. Fallback to username
      const withUsername = getBillFooterDetails({
        createdBy: { id: 'U1', name: '', username: 'ram@sangh.org' },
        branch: dummyBranch,
      }, '2026-10-31T00:00:00Z');
      assert.equal(withUsername.issuedBy, 'ram@sangh.org');

      // 3. Fallback to branch contact person
      const withContact = getBillFooterDetails({
        createdBy: undefined,
        branch: { ...dummyBranch, contactPerson: 'Hari Manager' },
      }, '2026-10-31T00:00:00Z');
      assert.equal(withContact.issuedBy, 'Hari Manager');

      // 4. Fallback to branch name
      const withBranch = getBillFooterDetails({
        createdBy: undefined,
        branch: { ...dummyBranch, contactPerson: '' },
      }, '2026-10-31T00:00:00Z');
      assert.equal(withBranch.issuedBy, 'KTM Branch');
    });
  });

  describe('Single-Source-of-Truth Receipt PDF Layout Constraints', () => {
    test('uses moderately bold structural rules/borders above signature lines and removes duplicate legacy templates/renderers', () => {
      assert.ok(HEADER_RULE_THICKNESS > SIGNATURE_LINE_THICKNESS && HEADER_RULE_THICKNESS <= 1.25);
      assert.ok(SUBHEADER_RULE_THICKNESS > SIGNATURE_LINE_THICKNESS && SUBHEADER_RULE_THICKNESS <= 1.1);
      assert.ok(BOX_BORDER_THICKNESS > SIGNATURE_LINE_THICKNESS && BOX_BORDER_THICKNESS <= 1.0);
      assert.equal(fs.existsSync(path.resolve(process.cwd(), 'shared/document-generation/templates')), false);
      assert.equal(fs.existsSync(path.resolve(process.cwd(), 'shared/document-generation/renderers')), false);
    });
  });

  describe('Receipt PDF Binary Generation (createReceiptPdfBlob)', () => {
    const validContent: BillResourceContent = {
      billingType: 'MEMBERSHIP',
      vehicle: {
        id: 'V1',
        vehicleNumber: 'Ba 1 Ja 1111',
        vehicleType: 'Taxi',
        ownerName: 'Krishna Prasad',
        route: 'Bagmati Province (P3), Kathmandu',
        phone: '9841000000',
        address: 'Kathmandu',
      },
      branch: {
        id: 'BR-1',
        name: 'Kathmandu',
        BranchCode: 'KTM',
        address: 'Kathmandu',
        phone: '01-4000000',
        contactPerson: 'Sita',
      },
      fiscalYear: 'FY1',
      fiscalYearName: '2081/82',
      billingDate: '2081-07-01',
      periodStart: '2081-07-01',
      periodEnd: '2081-07-30',
      billingMonths: 1,
      items: [
        { feeHeadId: 'F1', title: 'Monthly Route Fee', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 1000 },
      ],
      subtotal: 1000,
      discount: 100,
      total: 900,
      paymentMethod: 'नगद',
      note: 'Receipt note',
    };

    const validBill: SavedBill = {
      id: 'REC-500',
      receiptNumber: 'KTM.REC-500',
      createdAt: '2026-10-31T10:00:00Z',
      content: validContent,
    };

    test('throws if required bill details are missing (id, receiptNumber, items)', async () => {
      await assert.rejects(
        () => createReceiptPdfBlob({ ...validBill, id: '' }, 1),
        /रसिद PDF बनाउन आवश्यक विवरण उपलब्ध छैन।/,
      );
      await assert.rejects(
        () => createReceiptPdfBlob({ ...validBill, receiptNumber: '' }, 1),
        /रसिद PDF बनाउन आवश्यक विवरण उपलब्ध छैन।/,
      );
      await assert.rejects(
        () => createReceiptPdfBlob({ ...validBill, content: { ...validBill.content, items: [] } }, 1),
        /रसिद PDF बनाउन आवश्यक विवरण उपलब्ध छैन।/,
      );
    });

    test('throws a clear failure when font asset cannot be loaded (404/500)', async () => {
      globalThis.fetch = async () => {
        return new Response(null, { status: 404, statusText: 'Not Found' });
      };

      await assert.rejects(
        () => createReceiptPdfBlob(validBill, 1),
        /Could not load Fontasy Nepali font \(404\)/,
      );
    });

    test('throws a clear failure when font asset is empty (0 bytes)', async () => {
      globalThis.fetch = async () => {
        return new Response(new ArrayBuffer(0), { status: 200 });
      };

      await assert.rejects(
        () => createReceiptPdfBlob(validBill, 1),
        /Fontasy Nepali font is empty/,
      );
    });

    test('throws a clear failure when logo asset cannot be loaded', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      globalThis.fetch = async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        if (urlStr.includes('Fontasy')) {
          return new Response(fontBuffer, { status: 200 });
        }
        return new Response(null, { status: 500, statusText: 'Server Error' });
      };

      await assert.rejects(
        () => createReceiptPdfBlob(validBill, 1),
        /Could not load receipt logo \(500\)/,
      );
    });

    test('generates valid non-zero PDF blob with %PDF- header when assets are available', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));

      globalThis.fetch = async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        if (urlStr.includes('Fontasy')) {
          return new Response(fontBuffer, { status: 200 });
        }
        if (urlStr.includes('logo')) {
          return new Response(logoBuffer, { status: 200 });
        }
        return new Response(null, { status: 404 });
      };

      const blob = await createReceiptPdfBlob(validBill, 1);
      assert.ok(blob.size > 1000);
      assert.equal(blob.type, 'application/pdf');

      const arrayBuffer = await blob.arrayBuffer();
      const header = String.fromCharCode(...new Uint8Array(arrayBuffer.slice(0, 5)));
      assert.equal(header, '%PDF-');
    });

    test('generates valid PDF for General Bill (with customer PAN and no vehicle info)', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));

      globalThis.fetch = async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        if (urlStr.includes('Fontasy')) return new Response(fontBuffer, { status: 200 });
        if (urlStr.includes('logo')) return new Response(logoBuffer, { status: 200 });
        return new Response(null, { status: 404 });
      };

      const generalBill: SavedBill = {
        id: 'GEN-200',
        receiptNumber: 'KTM.GEN-200',
        createdAt: '2026-10-31T11:00:00Z',
        content: {
          billingType: 'GENERAL',
          customer: {
            name: 'ABC Suppliers Pvt Ltd',
            phone: '9800000000',
            address: 'Birgunj',
            panNumber: '600123456',
          },
          vehicle: {
            id: '',
            vehicleNumber: '',
            vehicleType: '',
            ownerName: 'ABC Suppliers Pvt Ltd',
            phone: '9800000000',
            address: 'Birgunj',
          },
          branch: {
            id: 'BR-1',
            name: 'Kathmandu',
            BranchCode: 'KTM',
            address: 'Kathmandu',
            phone: '01',
            contactPerson: 'Manager',
          },
          fiscalYear: 'FY1',
          fiscalYearName: '2081/82',
          billingDate: '2081-07-01',
          periodStart: '',
          periodEnd: '',
          billingMonths: 0,
          items: [
            { feeHeadId: '', title: 'Conference Hall Charge', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 5000 },
          ],
          subtotal: 5000,
          discount: 0,
          total: 5000,
          paymentMethod: 'बैंक',
          note: 'Payment complete',
        },
      };

      const blob = await createReceiptPdfBlob(generalBill, 1);
      assert.ok(blob.size > 1000);
      assert.equal(blob.type, 'application/pdf');
    });

    test('wraps overlong unbroken सदस्यको नाम with hanging indent, uses bolder boxes than signature lines, and shows full name in ReceiptTable', async () => {
      assert.ok(BOX_BORDER_THICKNESS > SIGNATURE_LINE_THICKNESS);

      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));
      const longMemberName = 'Lodbod tstlllllllllllllllllllllllllllonggggggggggggggggggggggggggggggggggggASAADSFDGDFHGJHKSADSFXGCHV';

      const loadAsset = async (assetPath: string) => (
        assetPath.includes('Fontasy') ? new Uint8Array(fontBuffer) : new Uint8Array(logoBuffer)
      );

      const makeBill = (ownerName: string, itemsCount: number): SavedBill => ({
        id: 'LONG-402',
        receiptNumber: 'LB-01.402',
        createdAt: '2026-12-06T09:00:00Z',
        content: {
          billingType: 'MEMBERSHIP',
          vehicle: {
            id: 'V-402',
            vehicleNumber: 'GA-02-TA-0202',
            vehicleType: 'Container 12 wheeler 21 ton',
            ownerName,
            phone: '9876900011',
            address: 'Lumbini Province (P5), Rukum East, ,',
          },
          branch: {
            id: '1',
            name: 'Main Branch',
            BranchCode: 'MAIN',
            address: 'Hetauda',
            phone: '057-520670',
            contactPerson: 'Admin',
          },
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          billingDate: '2026-12-06',
          periodStart: '2026-12-06',
          periodEnd: '2027-01-04',
          billingMonths: 1,
          items: Array.from({ length: itemsCount }, (_, index) => ({
            feeHeadId: `fh-${index}`,
            title: `शुल्क शीर्षक ${index + 1}`,
            billingEntityId: 'E1',
            billingEntity: 'Sangh',
            ruleId: null,
            amount: 500,
          })),
          subtotal: itemsCount * 500,
          discount: 0,
          total: itemsCount * 500,
          paymentMethod: 'नगद',
          note: '',
        },
      });

      const shortBytes = await createReceiptPdfBytes(makeBill('Ram', 15), 1, { loadAsset });
      const longBytes = await createReceiptPdfBytes(makeBill(longMemberName, 15), 1, { loadAsset });
      const shortDoc = await PDFDocument.load(shortBytes);
      const longDoc = await PDFDocument.load(longBytes);
      assert.ok(longDoc.getPage(0).getHeight() > shortDoc.getPage(0).getHeight());

      const receiptTableSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptTable.tsx');
      assert.equal(receiptTableSource.includes('line-clamp-2'), false);
      assert.ok(receiptTableSource.includes('whitespace-normal break-words [overflow-wrap:anywhere]'));

      const receiptDetailsSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptDetails.tsx');
      assert.ok(receiptDetailsSource.includes('break-words [overflow-wrap:anywhere]'));
    });

    test('falls back to stored branch name/phone when branches list misses historical branch and handles empty branch phone', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));
      const loadAsset = async (assetPath: string) => (
        assetPath.includes('Fontasy') ? new Uint8Array(fontBuffer) : new Uint8Array(logoBuffer)
      );

      const renamedBranchBill: SavedBill = {
        ...validBill,
        receiptNumber: 'LB-01.402',
        content: {
          ...validContent,
          branch: {
            ...validContent.branch,
            name: 'Loadboard sthaniya',
            phone: '057-520670',
          },
        },
      };
      const emptyPhoneBill: SavedBill = {
        ...validBill,
        receiptNumber: 'LB-01.463',
        content: {
          ...validContent,
          branch: {
            ...validContent.branch,
            name: 'L sakha',
            phone: '',
          },
        },
      };

      const renamedBytes = await createReceiptPdfBytes(renamedBranchBill, 1, {
        branches: [{ name: 'L sakha', phoneNumbers: [] }],
        loadAsset,
      });
      const emptyPhoneBytes = await createReceiptPdfBytes(emptyPhoneBill, 1, {
        branches: [{ name: 'L sakha', phoneNumbers: [] }],
        loadAsset,
      });

      assert.equal(new TextDecoder().decode(renamedBytes.slice(0, 5)), '%PDF-');
      assert.equal(new TextDecoder().decode(emptyPhoneBytes.slice(0, 5)), '%PDF-');

      const generatorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
      assert.ok(generatorSource.includes('const branchName = branch?.name || content.branch.name.trim();'));
      assert.ok(generatorSource.includes('getReceiptConstantContacts()'));
      assert.ok(generatorSource.includes('organizationConfig.branches'));
      assert.ok(generatorSource.includes('सम्पर्क नम्बरहरू:'));
    });

    test('aligns left-column labels vertically, formats fiscal year in Nepali digits, and includes constant organization contacts', async () => {
      assert.equal(formatReceiptFiscalYear('2083/84'), '२०८३/८४');
      assert.equal(formatReceiptFiscalYear('', '2082/83'), '२०८२/८३');
      assert.equal(formatReceiptFiscalYear('२०८३/८४'), '२०८३/८४');

      const constantContacts = getReceiptConstantContacts();
      assert.deepEqual(
        constantContacts.map((branch) => branch.name),
        ['हेटौंडा', 'चितवन', 'बीरगंज', 'काठमाडौं', 'पथलैया'],
      );

      const generatorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
      assert.ok(generatorSource.includes('const leftLabelOffset = Math.max('));
      assert.ok(generatorSource.includes('measureLabeledDetailHeight(leftEntry, leftWidth - 20, 10, fonts, leftLabelOffset)'));
      assert.ok(generatorSource.includes('drawLabeledDetail(page, leftEntry, MARGIN + 10, detailTop, leftWidth - 20, 10, fonts, layout.leftLabelOffset)'));
      assert.ok(generatorSource.includes('अक्षरेपी: ${formatAmountInNepaliWords(bill.content.total)} ।'));
      assert.ok(generatorSource.includes('भुक्तानी प्रकार: ${formatReceiptPaymentMethod(bill.content.paymentMethod)}'));
      assert.ok(generatorSource.includes('formatReceiptSerialNumber(index + 1)'));
      assert.ok(generatorSource.includes('drawRightText(page, BILL_FOOTER_LABELS.receiverSignature, rightEdge'));

      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));
      const loadAsset = async (assetPath: string) => (
        assetPath.includes('Fontasy') ? new Uint8Array(fontBuffer) : new Uint8Array(logoBuffer)
      );

      const noPhoneBranchBill: SavedBill = {
        ...validBill,
        receiptNumber: 'LB-01.472',
        content: {
          ...validContent,
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          branch: {
            ...validContent.branch,
            name: 'sakha karyalaye',
            phone: '',
          },
        },
      };

      const bytes = await createReceiptPdfBytes(noPhoneBranchBill, 1, {
        branches: [{ name: 'sakha karyalaye', phoneNumbers: [] }],
        loadAsset,
      });
      assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
    });
  });
});
