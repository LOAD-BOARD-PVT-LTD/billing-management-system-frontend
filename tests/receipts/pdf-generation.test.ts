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
  RECEIPT_A4_PAGE_HEIGHT_PT,
  RECEIPT_A4_PAGE_WIDTH_PT,
  RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT,
  RECEIPT_PAGE_HEIGHT_PT,
  RECEIPT_PAGE_WIDTH_PT,
  SIGNATURE_LINE_THICKNESS,
  SUBHEADER_RULE_THICKNESS,
  consolidateReceiptItems,
  createReceiptPdfBytes,
  formatReceiptBillNumber,
  formatReceiptCombinedRemarks,
  formatReceiptFiscalYear,
  formatReceiptPaymentMethod,
  formatReceiptRemarks,
  resolveReceiptContacts,
} from '@/features/receipts/services/receipt-pdf-generator';
import { NextRequest } from 'next/server';
import { GET as getReceiptPdfRoute } from '@/app/receipts/[receiptId]/pdf/route';
import { extractStreamRows, parseStreamedPayload } from '@/lib/api/stream-resource';
import { resolveOrganizationBranch } from '@/features/receipts/utils/resolve-organization-branch';
import { createReceiptPdfBlob } from '@/features/receipts/services/receipt-document.service';
import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  LUMBINI_DEFAULT_NOTICE_LINES,
} from '@/features/settings/api/grouped-settings.api';
import {
  extractBrandingEntities,
  resolveBillBranding,
} from '@/shared/document-generation/utils/resolve-bill-branding';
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

  test('converts rounded-consonant rakar sequences using Fontasy bottom caret glyph', async () => {
    assert.equal(fontasyFromUnicode('ट्रक'), '^\u00ABs');
    assert.equal(fontasyFromUnicode('ठ्र'), '&\u00AB');
    assert.equal(fontasyFromUnicode('ड्र'), '*\u00AB');
    assert.equal(fontasyFromUnicode('ढ्र'), '(\u00AB');
    assert.equal(fontasyFromUnicode('छ्र'), '%\u00AB');
    assert.equal(fontasyFromUnicode('प्र'), 'k|');

    const fontkit = (await import('@pdf-lib/fontkit')).default;
    const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const font = await pdf.embedFont(new Uint8Array(fontBuffer), { subset: true });
    const converted = fontasyFromUnicode('लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.ok(converted.includes('^\u00ABs'));
    assert.ok(font.widthOfTextAtSize(converted, 18) > 0);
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
      assert.equal(generatorSource.includes('getReceiptConstantContacts'), false);
      assert.equal(generatorSource.includes('organizationConfig.branches'), false);
      assert.equal(generatorSource.includes('tenantBranchContacts'), false);
      assert.ok(generatorSource.includes('सम्पर्क नम्बरहरू:'));
    });

    test('aligns left-column labels vertically, formats fiscal year in Nepali digits, and uses only SuperAdmin receipt contacts', async () => {
      assert.equal(formatReceiptFiscalYear('2083/84'), '२०८३/८४');
      assert.equal(formatReceiptFiscalYear('', '2082/83'), '२०८२/८३');
      assert.equal(formatReceiptFiscalYear('२०८३/८४'), '२०८३/८४');

      assert.deepEqual(resolveReceiptContacts({}), []);
      assert.deepEqual(resolveReceiptContacts({ contactBranches: [] }), []);
      assert.deepEqual(
        resolveReceiptContacts({
          showBranchContacts: false,
          contactBranches: [{ name: 'भैरहवा', phoneNumbers: ['071-570088'] }],
        }),
        [],
      );
      assert.deepEqual(
        resolveReceiptContacts({
          showBranchContacts: true,
          contactBranches: [
            { name: 'भैरहवा', phoneNumbers: ['071-570088', '  '] },
            { name: '', phoneNumbers: ['071-570386'] },
            { name: 'खाली', phoneNumbers: [] },
          ],
        }),
        [
          { name: 'भैरहवा', phoneNumbers: ['071-570088'] },
          { name: '', phoneNumbers: ['071-570386'] },
        ],
      );

      const generatorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
      assert.equal(RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT, 108);
      assert.ok(generatorSource.includes('const contactX = PAGE_WIDTH - MARGIN - RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT;'));
      assert.ok(generatorSource.includes('const leftLabelOffset = Math.max('));
      assert.ok(generatorSource.includes('measureLabeledDetailHeight(leftEntry, leftWidth - 16, DETAIL_FONT_SIZE, fonts, leftLabelOffset)'));
      assert.ok(generatorSource.includes('drawLabeledDetail(page, leftEntry, MARGIN + 8, detailTop, leftWidth - 16, DETAIL_FONT_SIZE, fonts, layout.leftLabelOffset)'));
      assert.ok(generatorSource.includes('अक्षरेपी: ${formatAmountInNepaliWords(bill.content.total)} ।'));
      assert.ok(generatorSource.includes("formatReceiptCombinedRemarks(bill.content.paymentMethod, isGeneralBill ? '' : bill.content.note)"));
      assert.equal(generatorSource.includes('मू.अ.कर'), false);
      assert.equal(generatorSource.includes('vatLabel'), false);
      assert.equal(generatorSource.includes('vatAmount'), false);
      assert.ok(generatorSource.includes('consolidateReceiptItems('));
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
        branches: [{ name: 'sakha karyalaye', phoneNumbers: ['057-520670'] }],
        loadAsset,
      });
      assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
      const standardDoc = await PDFDocument.load(bytes);
      assert.equal(RECEIPT_PAGE_WIDTH_PT, 595.28);
      assert.equal(RECEIPT_PAGE_HEIGHT_PT, 419.53);
      assert.equal(RECEIPT_A4_PAGE_WIDTH_PT, 841.89);
      assert.equal(RECEIPT_A4_PAGE_HEIGHT_PT, 595.28);
      assert.ok(Math.abs(standardDoc.getPage(0).getWidth() - 595.28) < 0.01);
      assert.ok(Math.abs(standardDoc.getPage(0).getHeight() - 419.53) < 0.01);
      assert.equal(Buffer.from(bytes).toString('latin1').includes('057-520670'), false);

      const standardA4Bytes = await createReceiptPdfBytes(noPhoneBranchBill, 1, {
        branding: { layout: 'classic_standard', pageSize: 'A4' },
        branches: [{ name: 'sakha karyalaye', phoneNumbers: [] }],
        loadAsset,
      });
      const standardA4Doc = await PDFDocument.load(standardA4Bytes);
      assert.ok(Math.abs(standardA4Doc.getPage(0).getWidth() - 841.89) < 0.01);
      assert.ok(Math.abs(standardA4Doc.getPage(0).getHeight() - 595.28) < 0.01);
    });

    test('consolidates duplicate fee-head items matching sample receipt layout and splits on different rate or fiscal year', () => {
      const sampleRows = consolidateReceiptItems([
        {
          feeHeadId: 'fh-annual',
          title: 'सदस्यता नविकरण शूल्क',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 0,
          billingPeriodType: 'YEAR',
          fiscalYear: '2083/84',
        },
        ...['2083-10', '2083-11', '2083-12', '2084-01', '2084-02', '2084-03'].map((periodId) => ({
          feeHeadId: 'fh-hitkosh',
          title: 'स दू हितकोष सहयोग',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 2000,
          billingPeriodType: 'MONTH',
          periodId,
        })),
        {
          feeHeadId: 'fh-transfer',
          title: 'नामसरी तथा नम्बर परिवर्तन वापत',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 500,
          frequency: 'ONE_TIME',
        },
      ], '2083/84');

      assert.deepEqual(
        sampleRows.map((row) => [row.sn, row.description, row.rateFormatted, row.amountFormatted, row.remarks]),
        [
          ['०१', 'सदस्यता नविकरण शूल्क (बार्षिक)', '०/००', '०/००', '२०८३/८४'],
          ['०२', 'स दू हितकोष सहयोग (६ महिना)', '२,०००/००', '१२,०००/००', ''],
          ['०३', 'नामसरी तथा नम्बर परिवर्तन वापत (० महिना)', '५००/००', '५००/००', ''],
        ],
      );

      const frontendShapeRows = consolidateReceiptItems([
        {
          feeHeadId: 'fh-annual',
          title: 'सदस्यता नविकरण शूल्क',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 0,
          frequency: 'PERIODIC',
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
        },
        {
          feeHeadId: 'fh-hitkosh',
          title: 'स दू हितकोष सहयोग',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 6000,
          billingMonths: 3,
          frequency: 'PERIODIC',
          period: 'MONTH',
        },
        {
          feeHeadId: 'fh-hitkosh',
          title: 'स दू हितकोष सहयोग',
          billingEntityId: 'E1',
          billingEntity: 'Sangh',
          ruleId: null,
          amount: 6000,
          billingMonths: 3,
          frequency: 'PERIODIC',
          period: 'MONTH',
        },
      ], '२०८३/२०८४');
      assert.equal(frontendShapeRows.length, 2);
      assert.equal(frontendShapeRows[0].description, 'सदस्यता नविकरण शूल्क (बार्षिक)');
      assert.equal(frontendShapeRows[0].remarks, '२०८३/८४');
      assert.equal(frontendShapeRows[1].description, 'स दू हितकोष सहयोग (६ महिना)');
      assert.equal(frontendShapeRows[1].rateFormatted, '२,०००/००');
      assert.equal(frontendShapeRows[1].amountFormatted, '१२,०००/००');

      const splitRateRows = consolidateReceiptItems([
        { feeHeadId: '', title: 'मासिक   हितकोष', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 2000, billingPeriodType: 'MONTH', periodId: '2083-04' },
        { feeHeadId: '', title: 'मासिक हितकोष', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 2000, billingPeriodType: 'MONTH', periodId: '2083-05' },
        { feeHeadId: '', title: 'मासिक हितकोष', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 2500, billingPeriodType: 'MONTH', periodId: '2083-06' },
      ], '2083/84');
      assert.equal(splitRateRows.length, 2);
      assert.equal(splitRateRows[0].description, 'मासिक हितकोष (२ महिना)');
      assert.equal(splitRateRows[0].amountFormatted, '४,०००/००');
      assert.equal(splitRateRows[1].description, 'मासिक हितकोष (१ महिना)');
      assert.equal(splitRateRows[1].rateFormatted, '२,५००/००');

      const splitFyRows = consolidateReceiptItems([
        { feeHeadId: 'fh-m', title: 'हितकोष', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 2000, billingPeriodType: 'MONTH', periodId: '2082-12', remarks: 'बक्यौता' },
        { feeHeadId: 'fh-m', title: 'हितकोष', billingEntityId: 'E1', billingEntity: 'Sangh', ruleId: null, amount: 2000, billingPeriodType: 'MONTH', periodId: '2083-04' },
      ], '2083/84');
      assert.equal(splitFyRows.length, 2);
      assert.equal(splitFyRows[0].remarks, '२०८२/८३, बक्यौता');
      assert.equal(splitFyRows[1].remarks, '२०८३/८४');
    });

    test('formats bottom remarks as "<paymentMethod> | <note>" without भुक्तानी प्रकार prefix and avoids duplicates', () => {
      assert.equal(
        formatReceiptCombinedRemarks('नगद', 'बा.प्र०१।००६ख १९०२ बाट नं परिवर्तन भएको ।'),
        'नगद | बा.प्र०१।००६ख १९०२ बाट नं परिवर्तन भएको ।',
      );
      assert.equal(
        formatReceiptCombinedRemarks('Cash', 'Plate updated'),
        'नगद | Plate updated',
      );
      assert.equal(formatReceiptCombinedRemarks('Cash', ''), 'नगद');
      assert.equal(formatReceiptCombinedRemarks('Cash', 'Cash'), 'नगद');
      assert.equal(formatReceiptCombinedRemarks('बैंक', '   '), 'बैंक');
    });

    test('omits VAT row and renders consolidated table into valid PDF bytes even when vatAmount > 0', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));
      const loadAsset = async (assetPath: string) => (
        assetPath.includes('Fontasy') ? new Uint8Array(fontBuffer) : new Uint8Array(logoBuffer)
      );

      const consolidatedMonthlyItems = Array.from({ length: 6 }, (_, idx) => ({
        feeHeadId: 'fh-hitkosh',
        title: 'स दू हितकोष सहयोग',
        billingEntityId: 'E1',
        billingEntity: 'Sangh',
        ruleId: null,
        amount: 2000,
        billingMonths: 1,
        period: 'MONTH' as const,
        periodId: idx < 3 ? `2083-${10 + idx}` : `2084-0${idx - 2}`,
      }));
      const billWithoutVat: SavedBill = {
        ...validBill,
        content: {
          ...validContent,
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          items: consolidatedMonthlyItems,
          subtotal: 12000,
          discount: 0,
          vatAmount: 0,
          total: 12000,
          note: 'बा.प्र०१।००६ख १९०२ बाट नं परिवर्तन भएको ।',
        },
      };
      const billWithVat: SavedBill = {
        ...billWithoutVat,
        content: {
          ...billWithoutVat.content,
          vatAmount: 1560,
          vatRatePct: 13,
          total: 13560,
        },
      };
      const bytesWithoutVat = await createReceiptPdfBytes(billWithoutVat, 2, { loadAsset });
      const bytesWithVat = await createReceiptPdfBytes(billWithVat, 2, { loadAsset });
      assert.equal(new TextDecoder().decode(bytesWithoutVat.slice(0, 5)), '%PDF-');
      assert.equal(new TextDecoder().decode(bytesWithVat.slice(0, 5)), '%PDF-');
      const docWithoutVat = await PDFDocument.load(bytesWithoutVat);
      const docWithVat = await PDFDocument.load(bytesWithVat);
      assert.equal(docWithVat.getPageCount(), 2);
      assert.equal(docWithoutVat.getPageCount(), 2);
      assert.equal(docWithVat.getPage(0).getHeight(), docWithoutVat.getPage(0).getHeight());
      const generatorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
      assert.equal(generatorSource.includes('मू.अ.कर'), false);
      assert.equal(generatorSource.includes('vatAmount'), false);
    });

    test('handles plain-text backend 404 without stack overflow and forwards tenant headers for sandbox PDF route', async () => {
      assert.equal(parseStreamedPayload('Resource not found'), 'Resource not found');
      assert.equal(parseStreamedPayload('Line 1\nLine 2'), 'Line 1\nLine 2');
      assert.deepEqual(extractStreamRows('Resource not found'), []);

      const prevTarget = process.env.INTERNAL_API_TARGET;
      const originalFetch = globalThis.fetch;
      const seenRequests: Array<{ url: string; headers: Headers }> = [];
      process.env.INTERNAL_API_TARGET = 'http://127.0.0.1:59999/api/v1';

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        seenRequests.push({ url, headers });

        if (url.includes('/read/BillResource/999999999')) {
          return new Response('BillResource with id 999999999 not found', {
            status: 404,
            headers: { 'content-type': 'text/plain' },
          });
        }
        if (url.includes('/read/BillResource/29322')) {
          return new Response(JSON.stringify({
            id: 29322,
            resource_name: 'BillResource',
            inner_content: {
              receiptNumber: 'QASBX.29322',
              fiscalYear: '2083/84',
              billingDate: '2083-04-01',
              periodStart: '2083-04-01',
              periodEnd: '2083-10-01',
              paymentMethod: 'Cash',
              note: 'QA 6-month PDF consolidation',
              branch: { id: '1', name: 'QA Main', BranchCode: 'QASBX', address: '', phone: '', contactPerson: '' },
              vehicle: { id: 'QA-PDF-1', vehicleNumber: 'BA-9-PD-1234', vehicleType: 'Truck', ownerName: 'QA Owner', phone: '9800000000', address: 'Hetauda' },
              items: [4, 5, 6, 7, 8, 9].map((m) => ({
                title: 'QA मासिक शुल्क',
                feeTitle: 'QA मासिक शुल्क',
                feeHeadId: 'QA_MONTHLY',
                billingEntityId: '1',
                billingEntity: 'Sangh',
                ruleId: null,
                amount: 2000,
                rate: 2000,
                period: 'MONTH',
                billingPeriodType: 'MONTH',
                billingMonths: 1,
                periodId: `2083-0${m}`,
                fiscalYear: '2083/84',
              })),
              subtotal: 12000,
              discount: 0,
              total: 12000,
            },
          }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/read/BillingEntityResource')) {
          return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }) as typeof fetch;

      try {
        const missingReq = new NextRequest('http://billing.lodbod.com/receipts/999999999/pdf', {
          headers: { authorization: 'Bearer test-token', 'x-sangh-branch': 'qa-e2e-sandbox' },
        });
        const missingRes = await getReceiptPdfRoute(missingReq, { params: Promise.resolve({ receiptId: '999999999' }) });
        assert.equal(missingRes.status, 404);
        assert.equal(seenRequests[0]?.headers.get('x-sangh-branch'), 'qa-e2e-sandbox');

        const validReq = new NextRequest('http://billing.lodbod.com/receipts/29322/pdf', {
          headers: { authorization: 'Bearer test-token', 'x-sangh-branch': 'qa-e2e-sandbox', 'x-tenant-id': 'qa-e2e-sandbox' },
        });
        const validRes = await getReceiptPdfRoute(validReq, { params: Promise.resolve({ receiptId: '29322' }) });
        assert.equal(validRes.status, 200);
        const bytes = new Uint8Array(await validRes.arrayBuffer());
        assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
        const billFetch = seenRequests.find((r) => r.url.includes('/read/BillResource/29322'));
        assert.equal(billFetch?.headers.get('x-sangh-branch'), 'qa-e2e-sandbox');
        assert.equal(billFetch?.headers.get('x-tenant-id'), 'qa-e2e-sandbox');
      } finally {
        globalThis.fetch = originalFetch;
        if (prevTarget === undefined) delete process.env.INTERNAL_API_TARGET;
        else process.env.INTERNAL_API_TARGET = prevTarget;
      }
    });

    test('synthesizes fallback branch from sanghBranch/branchName for synthetic sandbox bills and returns 422 on corrupt payloads', async () => {
      const { parseBillResource } = await import('@/features/receipts/api/bill-resource.api');
      const synthetic = parseBillResource({
        id: 29349,
        resource_name: 'BillResource',
        createdAt: '2026-12-20T10:00:00Z',
        inner_content: {
          sanghBranch: 'qa-e2e-sandbox',
          fiscalYear: '2083/84',
          billingDate: '2083-09-05',
          vehicle: { id: 'V-9', vehicleNumber: 'BA-9-SB-2934', ownerName: 'Sandbox Owner' },
          items: [{ title: 'QA Fee', amount: 500 }],
          total: 500,
        },
      });
      assert.equal(synthetic.branchName, 'qa-e2e-sandbox');
      assert.equal(synthetic.receiptNumber, '29349');

      const prevTarget = process.env.INTERNAL_API_TARGET;
      const originalFetch = globalThis.fetch;
      process.env.INTERNAL_API_TARGET = 'http://127.0.0.1:59999/api/v1';
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/read/BillResource/29349')) {
          return new Response(JSON.stringify({
            id: 29349,
            resource_name: 'BillResource',
            createdAt: '2026-12-20T10:00:00Z',
            inner_content: {
              sanghBranch: 'qa-e2e-sandbox',
              fiscalYear: '2083/84',
              billingDate: '2083-09-05',
              vehicle: { id: 'V-9', vehicleNumber: 'BA-9-SB-2934', ownerName: 'Sandbox Owner' },
              items: [{ title: 'QA Fee', amount: 500 }],
              total: 500,
            },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (url.includes('/read/BillResource/29350')) {
          return new Response(JSON.stringify({ id: 29350, resource_name: 'BillResource', inner_content: null }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.includes('/read/BillingEntityResource')) {
          return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }) as typeof fetch;

      try {
        const syntheticReq = new NextRequest('http://billing.lodbod.com/receipts/29349/pdf', {
          headers: { authorization: 'Bearer test-token', 'x-sangh-branch': 'qa-e2e-sandbox' },
        });
        const syntheticRes = await getReceiptPdfRoute(syntheticReq, { params: Promise.resolve({ receiptId: '29349' }) });
        assert.equal(syntheticRes.status, 200);
        const bytes = new Uint8Array(await syntheticRes.arrayBuffer());
        assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');

        const corruptReq = new NextRequest('http://billing.lodbod.com/receipts/29350/pdf', {
          headers: { authorization: 'Bearer test-token' },
        });
        const corruptRes = await getReceiptPdfRoute(corruptReq, { params: Promise.resolve({ receiptId: '29350' }) });
        assert.equal(corruptRes.status, 422);
      } finally {
        globalThis.fetch = originalFetch;
        if (prevTarget === undefined) delete process.env.INTERNAL_API_TARGET;
        else process.env.INTERNAL_API_TARGET = prevTarget;
      }

      const printableSource = readWorkspaceFile('features', 'receipts', 'components', 'PrintableBillReceipt.tsx');
      assert.ok(printableSource.includes('actionAccess.canVoid'));
      assert.ok(printableSource.includes('cancelReceipt('));
      assert.ok(printableSource.includes('>रद्द'));
    });

    test('renders lumbini_official PDF layout for membership, general, voided, and logo-less bills and resolves entity email', async () => {
      const fontBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Fontasy_Himali_TT.ttf'));
      const logoBuffer = fs.readFileSync(path.resolve(process.cwd(), 'public/narayani-logo.jpeg'));
      const requestedAssets: string[] = [];
      const loadAsset = async (assetPath: string) => {
        requestedAssets.push(assetPath);
        return assetPath.includes('Fontasy') ? new Uint8Array(fontBuffer) : new Uint8Array(logoBuffer);
      };

      const extracted = extractBrandingEntities([
        {
          id: 'ent-lum',
          inner_content: {
            Entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
            Address: 'प्रधान कार्यालय सिद्धार्थनगर-८, भैरहवा, रूपन्देही',
            Email: 'lumbiniyatayat@gmail.com',
            'Registration Number': '1592/067/068',
            'PAN number': '609876543',
            Default: true,
            Status: 'ACTIVE',
          },
        },
      ]);
      assert.equal(extracted[0]?.email, 'lumbiniyatayat@gmail.com');

      const resolvedBranding = resolveBillBranding(
        {
          ...validBill,
          content: {
            ...validContent,
            items: [{ ...validContent.items[0], billingEntityId: 'ent-lum' }],
          },
        },
        extracted,
        undefined,
        {
          ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
          layout: 'lumbini_official',
          pageSize: 'A4',
          organizationNameEnglish: 'Lumbini Truck Transport Entrepreneurs Association',
          showWatermark: true,
          noticeTitle: 'नोट:',
          noticeLines: [...LUMBINI_DEFAULT_NOTICE_LINES],
          contactBranches: [{ name: 'भैरहवा', phones: '071-570088, 071-570386, 071-570391, 071-571208' }],
        },
      );
      assert.equal(resolvedBranding.layout, 'lumbini_official');
      assert.equal(resolvedBranding.pageSize, 'A4');
      assert.equal(
        resolveBillBranding(validBill, extracted, undefined, {
          ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
          layout: 'classic_standard',
          pageSize: 'A5',
        }).pageSize,
        'A5',
      );
      assert.equal(
        resolveBillBranding(validBill, extracted, undefined, {
          ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
          layout: 'classic_standard',
          pageSize: 'A4',
        }).pageSize,
        'A4',
      );
      assert.equal(resolvedBranding.email, 'lumbiniyatayat@gmail.com');
      assert.equal(
        resolvedBranding.organizationNameEnglish,
        'Lumbini Truck Transport Entrepreneurs Association',
      );
      assert.equal(resolvedBranding.noticeLines?.length, 4);

      const lumbiniMembershipBill: SavedBill = {
        ...validBill,
        receiptNumber: '1.4237',
        content: {
          ...validContent,
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          billingDate: '2083-01-14',
          periodStart: '2083-10-01',
          periodEnd: '2083-10-29',
          paymentMethod: 'अनलाइन',
          note: 'सिटिजन बैंक',
          items: [{ ...validContent.items[0], title: 'मासिक दुर्घटना शुल्क', amount: 2500, billingMonths: 1, period: 'MONTH' }],
          subtotal: 2500,
          discount: 0,
          total: 2500,
        },
      };

      const membershipBytes = await createReceiptPdfBytes(
        lumbiniMembershipBill,
        1,
        {
          loadAsset,
          branding: {
            ...resolvedBranding,
            logoUrl: '/custom-lumbini-logo.png',
          },
          showCopyLabel: false,
        },
      );
      assert.equal(new TextDecoder().decode(membershipBytes.slice(0, 5)), '%PDF-');
      const lumbiniDoc = await PDFDocument.load(membershipBytes);
      assert.equal(lumbiniDoc.getPageCount(), 1);
      assert.ok(Math.abs(lumbiniDoc.getPage(0).getWidth() - 841.89) < 0.01);
      assert.ok(
        Math.abs(lumbiniDoc.getPage(0).getHeight() - 595.28) < 0.01,
        `Expected exact A4 height 595.28, got ${lumbiniDoc.getPage(0).getHeight()}`,
      );

      const lumbiniA5Bytes = await createReceiptPdfBytes(
        lumbiniMembershipBill,
        1,
        {
          loadAsset,
          branding: {
            ...resolvedBranding,
            pageSize: 'A5',
            logoUrl: '/custom-lumbini-logo.png',
          },
          showCopyLabel: false,
        },
      );
      const lumbiniA5Doc = await PDFDocument.load(lumbiniA5Bytes);
      assert.ok(Math.abs(lumbiniA5Doc.getPage(0).getWidth() - 595.28) < 0.01);
      assert.ok(
        Math.abs(lumbiniA5Doc.getPage(0).getHeight() - 419.53) < 0.01,
        `Expected exact A5 height 419.53, got ${lumbiniA5Doc.getPage(0).getHeight()}`,
      );

      const generalBytes = await createReceiptPdfBytes(
        {
          ...validBill,
          content: {
            ...validContent,
            billingType: 'GENERAL',
            customer: { name: 'Santoshi Pandey', phone: '9842787778', address: 'Rupandehi', panNumber: '123456789' },
            items: [{ ...validContent.items[0], title: 'विविध शुल्क', amount: 1000 }],
            subtotal: 1000,
            discount: 100,
            total: 900,
          },
        },
        1,
        {
          loadAsset,
          branding: {
            layout: 'lumbini_official',
            name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
            organizationNameEnglish: 'Lumbini Truck Transport Entrepreneurs Association',
            officeAddress: 'प्रधान कार्यालय सिद्धार्थनगर-८, भैरहवा, रूपन्देही',
            email: 'lumbiniyatayat@gmail.com',
            registrationNumber: '1592/067/068',
            noticeTitle: 'नोट:',
            noticeLines: [...LUMBINI_DEFAULT_NOTICE_LINES],
          },
          voided: true,
        },
      );
      assert.equal(new TextDecoder().decode(generalBytes.slice(0, 5)), '%PDF-');

      requestedAssets.length = 0;
      const noLogoNoNoticesBytes = await createReceiptPdfBytes(
        validBill,
        2,
        {
          loadAsset,
          branding: {
            layout: 'lumbini_official',
            name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
            officeAddress: 'भैरहवा',
            showLogo: false,
            showWatermark: false,
            noticeLines: [],
          },
        },
      );
      assert.equal(new TextDecoder().decode(noLogoNoNoticesBytes.slice(0, 5)), '%PDF-');
      assert.equal((await PDFDocument.load(noLogoNoNoticesBytes)).getPageCount(), 2);
      assert.equal(
        requestedAssets.some((asset) => asset.includes('narayani-logo')),
        false,
        'Non-Narayani lumbini_official receipt must not load Narayani fallback logo',
      );
    });
  });
});
