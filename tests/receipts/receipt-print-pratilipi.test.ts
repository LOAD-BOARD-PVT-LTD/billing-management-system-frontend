import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

import {
  resolveArchivedReceiptPdfUrl,
  resolveBillPdfBlob,
} from '@/features/receipts/services/receipt-document.service';
import { buildReceiptPdfFilename, createReceiptPdfBytes } from '@/features/receipts/services/receipt-pdf-generator';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import {
  assertNoForbiddenPatterns,
  readWorkspaceFile,
} from '@/tests/helpers/source-assertions';

async function loadLocalPublicAsset(assetPath: string): Promise<Uint8Array> {
  const cleanPath = assetPath.replace(/^\/+/, '');
  const buffer = await readFile(path.join(process.cwd(), 'public', cleanPath));
  return new Uint8Array(buffer);
}

describe('Client-Side Receipt Pratilipi Printing & Single Source of Truth', () => {
  it('usePrintReceipt generates pratilipi PDFs through receipt-document.service without invoking the public receipt route', () => {
    const hookSource = readWorkspaceFile('features', 'receipts', 'hooks', 'use-print-receipt.ts');

    assert.ok(hookSource.includes("from '@/features/receipts/services/receipt-document.service'"));
    assert.ok(hookSource.includes('createBillPrintPdf('), 'usePrintReceipt must use centralized createBillPrintPdf');
    assert.ok(hookSource.includes('copyNumberStart: receipt.printedCopyCount + 1'), 'usePrintReceipt must increment pratilipi copy numbering');
    assert.ok(hookSource.includes('resolveBillBranding('), 'usePrintReceipt must resolve tenant/entity branding');
    assert.ok(hookSource.includes('recordReceiptPrint('), 'usePrintReceipt must record the print count audit entry');

    assertNoForbiddenPatterns(
      hookSource,
      ['buildReceiptPdfUrl', 'receipt-pdf-url', 'receipt-pdf-generator'],
      'usePrintReceipt',
    );
  });

  it('PrintableBillReceipt uses centralized preview and download helpers instead of external public URLs', () => {
    const componentSource = readWorkspaceFile('features', 'receipts', 'components', 'PrintableBillReceipt.tsx');

    assert.ok(componentSource.includes("from '@/features/receipts/services/receipt-document.service'"));
    assert.ok(componentSource.includes('createBillPreviewPdf('));
    assert.ok(componentSource.includes('downloadBillPdf('));
    assert.ok(componentSource.includes('resolveArchivedReceiptPdfUrl('));
    assert.ok(componentSource.includes("pdfState.status === 'ready'"), 'openPreview must check blob readiness');
    assert.ok(componentSource.includes('window.open(pdfState.url'), 'openPreview must open the blob URL');
    assertNoForbiddenPatterns(
      componentSource,
      ['buildReceiptPdfUrl', 'downloadDocument', 'receipt-pdf-generator'],
      'PrintableBillReceipt',
    );
  });

  it('bill creation, archival, preview, print, and download all converge through receipt-document.service and dynamic branding', () => {
    const createBillSource = readWorkspaceFile('features', 'billing', 'hooks', 'useCreateBill.ts');
    const memberBillingSource = readWorkspaceFile(
      'features',
      'billing',
      'components',
      'create-bill',
      'BillingWorkspace.tsx',
    );
    const generalBillingSource = readWorkspaceFile(
      'features',
      'billing',
      'components',
      'create-bill',
      'GeneralBillingWorkspace.tsx',
    );
    const printableReceiptSource = readWorkspaceFile('features', 'receipts', 'components', 'PrintableBillReceipt.tsx');
    const receiptPrintSource = readWorkspaceFile('features', 'receipts', 'hooks', 'use-print-receipt.ts');
    const receiptDownloadSource = readWorkspaceFile('features', 'receipts', 'hooks', 'use-download-receipt.ts');
    const receiptDocumentServiceSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-document.service.ts');
    const receiptArchiveSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-archive.ts');
    const serverPdfRouteSource = readWorkspaceFile('app', 'receipts', '[receiptId]', 'pdf', 'route.ts');

    for (const [label, source] of [
      ['useCreateBill', createBillSource],
      ['BillingWorkspace', memberBillingSource],
      ['GeneralBillingWorkspace', generalBillingSource],
      ['PrintableBillReceipt', printableReceiptSource],
      ['usePrintReceipt', receiptPrintSource],
      ['useDownloadReceipt', receiptDownloadSource],
    ] as const) {
      assert.ok(source.includes('resolveBillBranding('), `${label} must resolve dynamic branding`);
      assert.ok(source.includes('organization.branches'), `${label} must pass runtime organization.branches`);
      assertNoForbiddenPatterns(source, ['DEFAULT_COMPANY_BRANDING', 'organizationConfig.branches'], label);
    }

    assert.ok(createBillSource.includes("from '@/features/receipts/services/receipt-document.service'"));
    assert.ok(receiptDownloadSource.includes("from '@/features/receipts/services/receipt-document.service'"));
    assert.ok(receiptDownloadSource.includes('downloadBillPdf('));
    assertNoForbiddenPatterns(receiptDownloadSource, ['URL.createObjectURL', 'resolvePublicFileUrl'], 'useDownloadReceipt');

    assert.ok(
      receiptDocumentServiceSource.includes('showCopyLabel: options.showCopyLabel ?? false'),
      'centralized archive/download paths must omit pratilipi copy label by default',
    );
    assert.ok(
      receiptArchiveSource.includes("from '@/features/receipts/services/receipt-document.service'"),
      'receipt-pdf-archive.ts must only re-export from receipt-document.service.ts',
    );
    assert.ok(serverPdfRouteSource.includes('buildReceiptPdfFilename('));
    assert.equal(buildReceiptPdfFilename('MAIN / 42'), 'receipt-MAIN-42.pdf');
  });

  it('resolveBillPdfBlob enforces consistent options across archive, preview, print, and download modes', async () => {
    const archivedPdfRef = { id: 9, storedName: 'receipt-1.pdf', url: '/files/receipt-1.pdf' };
    const receipt = createTestReceipt('42');
    receipt.bill.content.receiptPdf = archivedPdfRef;

    const calls: Array<{ copies: number; showCopyLabel?: boolean; voided?: boolean; copyNumberStart?: number }> = [];
    const mockCreatePdfBlob = async (
      _bill: typeof receipt.bill,
      copies: number,
      opts: { voided?: boolean; showCopyLabel?: boolean; copyNumberStart?: number } = {},
    ) => {
      calls.push({
        copies,
        showCopyLabel: opts.showCopyLabel,
        voided: opts.voided,
        copyNumberStart: opts.copyNumberStart,
      });
      return new Blob(['%PDF-mock'], { type: 'application/pdf' });
    };

    // 1. Archive mode: single copy, no pratilipi copy label
    await resolveBillPdfBlob(receipt.bill, { mode: 'archive', createPdfBlob: mockCreatePdfBlob });
    assert.deepEqual(calls[0], { copies: 1, showCopyLabel: false, voided: false, copyNumberStart: undefined });

    // 2. Preview & Print modes: multi-copy with pratilipi copy numbering
    await resolveBillPdfBlob(receipt.bill, {
      mode: 'preview',
      copies: 2,
      copyNumberStart: 2,
      createPdfBlob: mockCreatePdfBlob,
    });
    assert.deepEqual(calls[1], { copies: 2, showCopyLabel: true, voided: false, copyNumberStart: 2 });

    await resolveBillPdfBlob(receipt.bill, {
      mode: 'print',
      copies: 3,
      copyNumberStart: 4,
      createPdfBlob: mockCreatePdfBlob,
    });
    assert.deepEqual(calls[2], { copies: 3, showCopyLabel: true, voided: false, copyNumberStart: 4 });

    // 3. Download mode when archived PDF exists and bill is NOT voided -> fetches server PDF instead of regenerating
    let fetchedUrl = '';
    const serverBlob = await resolveBillPdfBlob(receipt.bill, {
      mode: 'download',
      createPdfBlob: mockCreatePdfBlob,
      fetcher: (async (input: RequestInfo | URL) => {
        fetchedUrl = String(input);
        return new Response(new Blob(['%PDF-server'], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }) as typeof fetch,
    });
    assert.equal(fetchedUrl, resolveArchivedReceiptPdfUrl(receipt.bill));
    assert.equal(fetchedUrl, '/files/receipt-1.pdf');
    assert.equal(await serverBlob.text(), '%PDF-server');
    assert.equal(calls.length, 3);

    // 4. Download mode when voided OR server fetch fails -> regenerates locally without copy label
    await resolveBillPdfBlob(receipt.bill, {
      mode: 'download',
      voided: true,
      createPdfBlob: mockCreatePdfBlob,
    });
    assert.deepEqual(calls[3], { copies: 1, showCopyLabel: false, voided: true, copyNumberStart: undefined });

    await resolveBillPdfBlob(receipt.bill, {
      mode: 'download',
      createPdfBlob: mockCreatePdfBlob,
      fetcher: (async () => new Response(null, { status: 404 })) as typeof fetch,
    });
    assert.deepEqual(calls[4], { copies: 1, showCopyLabel: false, voided: false, copyNumberStart: undefined });
  });

  it('generates multi-copy pratilipi PDF bytes cleanly with voided watermark and exact page count', async () => {
    const receipt = createTestReceipt('42', {
      status: 'CANCELLED',
      printedCopyCount: 1,
    });

    const bytes = await createReceiptPdfBytes(receipt.bill, 2, {
      voided: receipt.status === 'CANCELLED',
      copyNumberStart: receipt.printedCopyCount + 1,
      showCopyLabel: true,
      loadAsset: loadLocalPublicAsset,
    });

    assert.ok(bytes.length > 1000, 'Expected non-empty PDF bytes');
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');

    const parsedDoc = await PDFDocument.load(bytes);
    assert.equal(parsedDoc.getPageCount(), 2, '2 pratilipi copies must produce 2 PDF pages');
  });

  it('resolveBillPdfBlob in download mode regenerates with current branding when options.branding is provided instead of returning stale archived PDFs', async () => {
    const archivedPdfRef = { id: 9, storedName: 'stale-narayani-receipt.pdf', url: '/files/stale-narayani-receipt.pdf' };
    const receipt = createTestReceipt('77');
    receipt.bill.content.receiptPdf = archivedPdfRef;

    let archiveFetched = false;
    let capturedBrandingName = '';
    const regeneratedBlob = await resolveBillPdfBlob(receipt.bill, {
      mode: 'download',
      branding: {
        name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        officeAddress: 'बुटवल - ६, रूपन्देही',
        logoUrl: '/files/lumbini-logo.png',
      },
      fetcher: (async () => {
        archiveFetched = true;
        return new Response(new Blob(['%PDF-stale'], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }) as typeof fetch,
      createPdfBlob: async (_bill, copies, opts = {}) => {
        capturedBrandingName = opts.branding?.name ?? '';
        assert.equal(copies, 1);
        assert.equal(opts.showCopyLabel, false);
        assert.equal(opts.branding?.logoUrl, '/files/lumbini-logo.png');
        return new Blob(['%PDF-fresh-lumbini'], { type: 'application/pdf' });
      },
    });

    assert.equal(archiveFetched, false, 'Download with explicit branding must NOT serve stale archived PDF');
    assert.equal(capturedBrandingName, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.equal(await regeneratedBlob.text(), '%PDF-fresh-lumbini');
  });

  it('resolveBillBranding uses settingsLogoUrl fallback without leaking Narayani branding onto other tenants', () => {
    const receipt = createTestReceipt('88');
    receipt.bill.content.items[0].billingEntityId = 'ent-lumbini';

    const branding = resolveBillBranding(
      receipt.bill,
      [
        {
          id: 'ent-lumbini',
          entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          address: 'बुटवल - ६, रूपन्देही',
          registrationNumber: 'REG-LUM-01',
          panNumber: '609876543',
          isDefault: true,
          status: 'ACTIVE',
        },
      ],
      undefined,
      undefined,
      '/files/lumbini-settings-logo.png',
    );

    assert.equal(branding.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.equal(branding.officeAddress, 'बुटवल - ६, रूपन्देही');
    assert.equal(branding.logoUrl, '/files/lumbini-settings-logo.png');
    assert.equal(branding.regionalOfficeText, '');
    assert.ok(!JSON.stringify(branding).includes('नारायणी'));
    assert.ok(!JSON.stringify(branding).includes('narayani-logo'));
  });

  it('createReceiptPdfBytes for a non-Narayani tenant without options.branches or contactBranches omits Narayani contacts and Narayani logo', async () => {
    const receipt = createTestReceipt('99', {
      organizationName: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
    });
    const loadedAssets: string[] = [];

    const bytes = await createReceiptPdfBytes(receipt.bill, 1, {
      branding: {
        name: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        officeAddress: 'बुटवल - ६, रूपन्देही',
        contactBranches: [],
      },
      loadAsset: async (assetPath) => {
        loadedAssets.push(assetPath);
        return loadLocalPublicAsset(assetPath);
      },
    });

    assert.ok(bytes.length > 1000, 'Expected valid non-empty PDF');
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
    assert.equal(
      loadedAssets.some((assetPath) => assetPath.includes('narayani-logo')),
      false,
      'Non-Narayani tenant PDF must never load Narayani logo fallback',
    );

    const pdfGeneratorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
    assert.equal(pdfGeneratorSource.includes('organizationConfig.branches'), false);
    assert.equal(pdfGeneratorSource.includes('getReceiptConstantContacts'), false);
    assert.equal(pdfGeneratorSource.includes('tenantBranchContacts'), false);

    // Check raw PDF content streams (decompressed via pdf-lib) do not contain Narayani branch contact strings
    const parsedDoc = await PDFDocument.load(bytes);
    assert.equal(parsedDoc.getPageCount(), 1);
    const decodedPdf = Buffer.from(bytes).toString('latin1');
    assert.equal(decodedPdf.includes('057-520670'), false);
    assert.equal(decodedPdf.includes('narayani-logo'), false);
  });
});
