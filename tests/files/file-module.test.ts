import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildBackendPublicFileUrl,
  validatePublicFilename,
} from '@/lib/api/public-file-proxy';
import { endpoints } from '@/lib/api/endpoints';
import {
  buildAcceptAttribute,
  buildPublicFilePath,
  buildPublicUploadPath,
  extractFilenameFromFileUrl,
  getFilePreviewKind,
  parseFileUploadResponse,
  parseStoredFileReferences,
  resolvePublicFileUrl,
  toStoredFileReference,
  uploadFile,
  uploadFiles,
  validateFile,
  validateFiles,
  type FileUploadProgress,
} from '@/shared/files';
import { getAccessToken, removeAccessToken, setAccessToken } from '@/features/auth/api/token-storage';
import { buildBillResourceContent } from '@/features/billing/api/bill-resource.api';
import {
  readVehicleAttachments,
  readVehicleInsuranceAttachments,
  updateVehicleAttachments,
  updateVehicleInsuranceAttachments,
} from '@/features/billing/api/vehicle-resource.api';
import { readMemberAttachments, updateMemberAttachments } from '@/features/members/api/member-resource.api';
import { cancelReceipt, correctReceipt, parseBillResource } from '@/features/receipts/api/bill-resource.api';
import { archiveGeneratedBillPdf, buildReceiptPdfFilename } from '@/features/receipts/services/receipt-pdf-archive';

const ROOT = process.cwd();

function setupBrowserGlobals() {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  const originalXhr = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;

  const storage = new Map<string, string>();
  const dispatchedEvents: string[] = [];

  globalThis.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => storage.clear(),
    key: () => null,
    get length() {
      return storage.size;
    },
  };

  // @ts-expect-error Mocking browser window for node:test
  globalThis.window = {
    dispatchEvent: (event: Event) => {
      dispatchedEvents.push(event.type);
      return true;
    },
  };

  return {
    dispatchedEvents,
    restore: () => {
      removeAccessToken();
      globalThis.fetch = originalFetch;
      globalThis.localStorage = originalLocalStorage;
      globalThis.window = originalWindow;
      if (originalXhr === undefined) {
        delete (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
      } else {
        (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = originalXhr;
      }
    },
  };
}

describe('Centralized File Module', () => {
  test('endpoints expose centralized upload and public file URLs', () => {
    assert.equal(endpoints.files.upload, 'files/upload');
    assert.equal(endpoints.files.publicFile('sample-receipt.pdf'), '/files/sample-receipt.pdf');
    assert.equal(endpoints.files.publicUpload('sample receipt.pdf'), '/uploads/sample%20receipt.pdf');
  });

  test('parseFileUploadResponse parses backend response contract and rejects invalid payloads', () => {
    const parsed = parseFileUploadResponse({
      success: true,
      id: 1,
      storedName: 'sample-receipt.pdf',
      url: '/files/sample-receipt.pdf',
      sampleFiles: [],
    });

    assert.deepEqual(parsed, {
      id: 1,
      storedName: 'sample-receipt.pdf',
      url: '/files/sample-receipt.pdf',
    });

    const coerced = parseFileUploadResponse({
      data: {
        id: '42',
        storedName: 'policy.png',
      },
    });
    assert.deepEqual(coerced, {
      id: 42,
      storedName: 'policy.png',
      url: '/files/policy.png',
    });

    assert.throws(
      () => parseFileUploadResponse({ success: false, id: 1, storedName: 'a.pdf', message: 'Upload denied' }),
      /Upload denied/,
    );
    assert.throws(() => parseFileUploadResponse({ success: true }), /ढाँचा मान्य छैन/);
  });

  test('parseStoredFileReferences filters invalid items cleanly', () => {
    const refs = parseStoredFileReferences([
      { id: 7, storedName: 'doc.pdf', url: '/files/doc.pdf' },
      { id: -1, storedName: 'bad.pdf', url: '/files/bad.pdf' },
      { storedName: 'missing-id.png', url: '/files/missing-id.png' },
      { id: '9', storedName: 'photo.jpg', url: '/files/photo.jpg' },
    ]);

    assert.deepEqual(refs, [
      { id: 7, storedName: 'doc.pdf', url: '/files/doc.pdf' },
      { id: 9, storedName: 'photo.jpg', url: '/files/photo.jpg' },
    ]);
  });

  test('validation helpers validate single files, batches, existing counts, and accept strings', () => {
    const validPdf = new File(['%PDF-1.4'], 'receipt.pdf', { type: 'application/pdf' });
    const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
    const badExt = new File(['console.log(1)'], 'script.js', { type: 'application/javascript' });
    const bigFile = new File([new Uint8Array(200)], 'huge.png', { type: 'image/png' });

    assert.equal(validateFile(validPdf), null);
    assert.equal(validateFile(emptyFile)?.code, 'EMPTY_FILE');
    assert.equal(validateFile(badExt)?.code, 'UNSUPPORTED_TYPE');
    assert.equal(validateFile(bigFile, { maxSizeBytes: 100 })?.code, 'FILE_TOO_LARGE');

    const batch = validateFiles([badExt, validPdf, validPdf], { existingCount: 9, maxFiles: 10 });
    assert.equal(batch.valid.length, 1);
    assert.equal(batch.errors.length, 2);
    assert.equal(batch.errors[0].code, 'UNSUPPORTED_TYPE');
    assert.equal(batch.errors[1].code, 'MAX_FILES_EXCEEDED');
    assert.ok(buildAcceptAttribute()?.includes('application/pdf'));
    assert.ok(buildAcceptAttribute()?.includes('.png'));
  });

  test('public file URL helpers resolve without auth and support external integrations', () => {
    assert.equal(buildPublicFilePath('sample receipt.pdf'), '/files/sample%20receipt.pdf');
    assert.equal(buildPublicUploadPath('sample receipt.pdf'), '/uploads/sample%20receipt.pdf');
    assert.equal(extractFilenameFromFileUrl('/files/sample-receipt.pdf'), 'sample-receipt.pdf');
    assert.equal(extractFilenameFromFileUrl('https://tqms.example.com/uploads/policy%201.png'), 'policy 1.png');
    assert.equal(extractFilenameFromFileUrl('/files/../secret.txt'), null);

    assert.equal(
      resolvePublicFileUrl({ storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' }),
      '/files/sample-receipt.pdf',
    );
    assert.equal(
      resolvePublicFileUrl(
        { storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' },
        { publicBaseUrl: 'https://files.narayanisangh.org/' },
      ),
      'https://files.narayanisangh.org/files/sample-receipt.pdf',
    );
    assert.equal(
      resolvePublicFileUrl('https://testapi.lodbod.com/media/images/doc.png', {
        publicBaseUrl: 'https://files.narayanisangh.org',
      }),
      'https://testapi.lodbod.com/media/images/doc.png',
    );
    assert.equal(
      resolvePublicFileUrl('/backend-api/files/sample-receipt.pdf'),
      '/files/sample-receipt.pdf',
    );

    assert.equal(getFilePreviewKind({ storedName: 'photo.webp', url: '/files/photo.webp' }), 'image');
    assert.equal(getFilePreviewKind({ storedName: 'bill.pdf', url: '/files/bill.pdf' }), 'pdf');
    assert.equal(getFilePreviewKind('archive.zip'), 'other');

    assert.deepEqual(
      toStoredFileReference({
        id: 5,
        storedName: 'doc.pdf',
        url: '/files/doc.pdf',
      }),
      { id: 5, storedName: 'doc.pdf', url: '/files/doc.pdf' },
    );
  });

  test('public file proxy helper rejects path traversal and resolves backend origin cleanly', () => {
    const previousTarget = process.env.API_PROXY_TARGET;
    process.env.API_PROXY_TARGET = 'https://backend.example.com/api/v1';

    try {
      assert.equal(validatePublicFilename('sample-receipt.pdf'), 'sample-receipt.pdf');
      assert.equal(validatePublicFilename('../etc/passwd'), null);
      assert.equal(validatePublicFilename('sub/file.pdf'), null);
      assert.equal(validatePublicFilename('bad\\file.pdf'), null);

      const filesUrl = buildBackendPublicFileUrl('files', 'sample-receipt.pdf');
      assert.equal(filesUrl.toString(), 'https://backend.example.com/files/sample-receipt.pdf');

      const uploadsUrl = buildBackendPublicFileUrl('uploads', 'sample receipt.pdf');
      assert.equal(uploadsUrl.toString(), 'https://backend.example.com/uploads/sample%20receipt.pdf');
    } finally {
      if (previousTarget === undefined) delete process.env.API_PROXY_TARGET;
      else process.env.API_PROXY_TARGET = previousTarget;
    }
  });

  test('uploadFile sends Bearer JWT multipart/form-data to POST /backend-api/files/upload and retains id, storedName, url', async () => {
    const env = setupBrowserGlobals();
    setAccessToken('jwt-token-123');

    let capturedUrl = '';
    let capturedMethod = '';
    let capturedAuth = '';
    let capturedContentType: string | null = '';
    let uploadedFieldFile: File | null = null;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') ?? '';
      capturedContentType = headers.get('Content-Type');
      const formData = init?.body as FormData;
      assert.ok(formData instanceof FormData);
      const entry = formData.get('file');
      assert.ok(entry instanceof File);
      uploadedFieldFile = entry;

      return new Response(JSON.stringify({
        success: true,
        id: 1,
        storedName: 'sample-receipt.pdf',
        url: '/files/sample-receipt.pdf',
        sampleFiles: [],
      }), { status: 200 });
    };

    try {
      const file = new File(['hello-pdf'], 'receipt.pdf', { type: 'application/pdf' });
      const result = await uploadFile(file);

      assert.equal(capturedUrl, '/backend-api/files/upload');
      assert.equal(capturedMethod, 'POST');
      assert.equal(capturedAuth, 'Bearer jwt-token-123');
      assert.equal(capturedContentType, null);
      assert.equal((uploadedFieldFile as File | null)?.name, 'receipt.pdf');
      assert.deepEqual(result, {
        id: 1,
        storedName: 'sample-receipt.pdf',
        url: '/files/sample-receipt.pdf',
        originalName: 'receipt.pdf',
        mimeType: 'application/pdf',
        size: file.size,
      });
    } finally {
      env.restore();
    }
  });

  test('uploadFile supports binary mode with X-File-Name, XHR upload progress, and 401 unauthorized handling', async () => {
    const env = setupBrowserGlobals();
    setAccessToken('jwt-progress-token');

    const progressEvents: FileUploadProgress[] = [];
    let xhrMethod = '';
    let xhrUrl = '';
    const xhrHeaders: Record<string, string> = {};

    class MockXmlHttpRequest {
      status = 200;
      responseText = JSON.stringify({
        success: true,
        id: 14,
        storedName: 'bluebook.png',
        url: '/files/bluebook.png',
      });
      upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
        onprogress: null,
      };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      open(method: string, url: string) {
        xhrMethod = method;
        xhrUrl = url;
      }

      setRequestHeader(name: string, value: string) {
        xhrHeaders[name] = value;
      }

      send() {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
        this.onload?.();
      }

      abort() {
        this.onabort?.();
      }
    }

    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = MockXmlHttpRequest;

    try {
      const file = new File(['0123456789'], 'bluebook.png', { type: 'image/png' });
      const result = await uploadFile(file, {
        mode: 'binary',
        onProgress: (progress) => progressEvents.push(progress),
      });

      assert.equal(xhrMethod, 'POST');
      assert.equal(xhrUrl, '/backend-api/files/upload');
      assert.equal(xhrHeaders.Authorization, 'Bearer jwt-progress-token');
      assert.equal(xhrHeaders['X-File-Name'], 'bluebook.png');
      assert.equal(progressEvents[0].percentage, 50);
      assert.equal(progressEvents[progressEvents.length - 1].percentage, 100);
      assert.equal(result.id, 14);
      assert.equal(result.storedName, 'bluebook.png');

      // Verify 401 token clear + auth:unauthorized event
      delete (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
      globalThis.fetch = async () => new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
      await assert.rejects(() => uploadFile(file), /401/);
      assert.equal(getAccessToken(), null);
      assert.ok(env.dispatchedEvents.includes('auth:unauthorized'));
    } finally {
      env.restore();
    }
  });

  test('uploadFiles uploads valid files and isolates validation/upload failures', async () => {
    const env = setupBrowserGlobals();
    setAccessToken('batch-token');
    let nextId = 100;

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const formData = init?.body as FormData;
      const file = formData.get('file') as File;
      if (file.name === 'fail.png') {
        return new Response(JSON.stringify({ message: 'Server error' }), { status: 500 });
      }
      nextId += 1;
      return new Response(JSON.stringify({
        success: true,
        id: nextId,
        storedName: `stored-${file.name}`,
        url: `/files/stored-${file.name}`,
      }), { status: 200 });
    };

    try {
      const okFile = new File(['ok'], 'doc1.pdf', { type: 'application/pdf' });
      const invalidFile = new File(['bad'], 'malware.exe', { type: 'application/octet-stream' });
      const serverFailFile = new File(['png'], 'fail.png', { type: 'image/png' });

      const result = await uploadFiles([okFile, invalidFile, serverFailFile]);
      assert.equal(result.uploaded.length, 1);
      assert.equal(result.uploaded[0].storedName, 'stored-doc1.pdf');
      assert.equal(result.failed.length, 2);
      assert.match(result.failed[0].error, /समर्थित छैन/);
      assert.match(result.failed[1].error, /500/);
    } finally {
      env.restore();
    }
  });

  test('associates file references cleanly with BillResource without altering empty payloads', () => {
    const baseInput = {
      details: {
        branchId: '1',
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        branchAddress: 'Hetauda',
        branchPhone: '9800000000',
        branchContactPerson: 'Admin',
        allowManualReceiptAmountOverride: false,
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-11-28',
        periodStart: '2083-08-01',
        periodEnd: '2083-08-30',
        billingMonths: 1,
      },
      vehicle: {
        id: 'v-1',
        tqmsVehicleId: '36113',
        tqmsVehicleTypeId: 'vt-1',
        vehicleNumber: 'Province-6-08-743-PHA-1846',
        vehicleType: 'Truck',
        ownerName: 'Sushant Khadka',
        ownerAddress: 'Sindhupalchok',
        phone: '9878333025',
        smsPhone: '9878333025',
        branch: 'Main Branch',
        fiscalYear: '2083/84',
        billingDate: '2026-11-28',
        periodStart: '2083-08-01',
        periodEnd: '2083-08-30',
        billingMonths: 1,
        company: 'संघ',
        companyShare: '100%',
        rate: '500',
        rateDate: '2083-08-01',
        previousPeriod: '',
        remainingPeriod: '',
        resourceContent: {},
      },
      items: [{
        id: 'item-1',
        title: 'मासिक शुल्क',
        amount: 500,
        entity: 'संघ',
        entityId: '1',
        feeHeadId: 'fh-1',
      }],
      subtotal: 500,
      discount: 0,
      paymentMethod: 'नगद',
      note: 'test',
    };

    const payloadWithoutAttachments = buildBillResourceContent(baseInput);
    assert.equal('attachments' in payloadWithoutAttachments, false);
    assert.equal('fiscalYearId' in payloadWithoutAttachments, false);
    assert.equal(payloadWithoutAttachments.fiscalYear, '2083/84');

    const payloadWithAttachments = buildBillResourceContent({
      ...baseInput,
      attachments: [
        { id: 1, storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' },
        { id: 1, storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' },
      ],
    });
    assert.deepEqual(payloadWithAttachments.attachments, [
      { id: 1, storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' },
    ]);

    const parsedReceipt = parseBillResource({
      id: 77,
      resource_name: 'BillResource',
      inner_content: {
        ...payloadWithAttachments,
        fiscalYearName: '2083/84',
      },
      external_content: null,
    });
    assert.deepEqual(parsedReceipt.bill.content.attachments, [
      { id: 1, storedName: 'sample-receipt.pdf', url: '/files/sample-receipt.pdf' },
    ]);
  });

  test('archives generated bill PDF via centralized upload and persists receiptPdf on BillResource', async () => {
    const env = setupBrowserGlobals();
    setAccessToken('archive-token');

    assert.equal(buildReceiptPdfFilename('MAIN.12'), 'receipt-MAIN.12.pdf');

    let uploadedFile: File | null = null;
    let updatedPayload: Record<string, unknown> | null = null;
    let updatedUrl = '';
    let repairedPayload: Record<string, unknown> | null = null;
    let repairedUrl = '';

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url === '/backend-api/files/upload') {
        const formData = init?.body as FormData;
        const entry = formData.get('file');
        assert.ok(entry instanceof File);
        uploadedFile = entry;
        return new Response(JSON.stringify({
          success: true,
          id: 91,
          storedName: 'receipt-MAIN.12.pdf',
          url: '/files/receipt-MAIN.12.pdf',
        }), { status: 200 });
      }
      if (method === 'PUT' && url.includes('/update/BillResource/12')) {
        updatedUrl = url;
        updatedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(JSON.stringify(updatedPayload), { status: 200 });
      }
      if (method === 'PUT' && url === '/backend-api/bills/repair/12') {
        repairedUrl = url;
        repairedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(JSON.stringify({
          success: true,
          billId: 12,
          archivedBillId: 99,
          changedFields: ['periodEnd', 'items'],
        }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    };

    try {
      const generalBill = {
        id: '12',
        receiptNumber: 'MAIN.12',
        createdAt: '2026-11-29T08:00:00Z',
        content: {
          billingType: 'GENERAL' as const,
          customer: { name: 'Ram Thapa', phone: '9800000000', address: 'Hetauda', panNumber: '' },
          vehicle: { id: '', vehicleNumber: '', vehicleType: '', ownerName: 'Ram Thapa', phone: '9800000000', address: 'Hetauda' },
          branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN', address: 'Hetauda', phone: '057', contactPerson: 'Admin' },
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          billingDate: '2026-11-29',
          periodStart: '',
          periodEnd: '',
          billingMonths: 0,
          items: [{ feeHeadId: '', title: 'नगद रसिद', amount: 500, billingEntityId: '1', billingEntity: 'संघ', ruleId: null }],
          subtotal: 500,
          discount: 0,
          total: 500,
          paymentMethod: 'नगद',
          note: 'test',
          attachments: [{ id: 1, storedName: 'supporting.png', url: '/files/supporting.png' }],
        },
      };

      const archived = await archiveGeneratedBillPdf(generalBill, {
        createPdfBlob: async () => new Blob(['%PDF-1.4-mock'], { type: 'application/pdf' }),
      });

      assert.equal((uploadedFile as File | null)?.name, 'receipt-MAIN.12.pdf');
      assert.equal((uploadedFile as File | null)?.type, 'application/pdf');
      assert.ok(updatedUrl.includes('update/BillResource/12'));

      const persistedInner = (updatedPayload as Record<string, unknown> | null)?.inner_content as Record<string, unknown>;
      assert.equal('vehicle' in persistedInner, false);
      assert.equal('fiscalYearName' in persistedInner, false);
      assert.equal('fiscalYearId' in persistedInner, false);
      assert.equal(persistedInner.fiscalYear, '2083/84');
      assert.deepEqual(persistedInner.attachments, [{ id: 1, storedName: 'supporting.png', url: '/files/supporting.png' }]);
      assert.deepEqual(persistedInner.receiptPdf, { id: 91, storedName: 'receipt-MAIN.12.pdf', url: '/files/receipt-MAIN.12.pdf' });
      assert.deepEqual(archived.content.receiptPdf, { id: 91, storedName: 'receipt-MAIN.12.pdf', url: '/files/receipt-MAIN.12.pdf' });

      const parsedReceipt = parseBillResource({
        id: 12,
        resource_name: 'BillResource',
        inner_content: {
          ...persistedInner,
          fiscalYearName: '2083/84',
        },
        external_content: null,
      });
      assert.deepEqual(parsedReceipt.bill.content.receiptPdf, {
        id: 91,
        storedName: 'receipt-MAIN.12.pdf',
        url: '/files/receipt-MAIN.12.pdf',
      });

      await cancelReceipt(parsedReceipt, 'रद्द परीक्षण');
      const cancelledInner = (updatedPayload as Record<string, unknown> | null)?.inner_content as Record<string, unknown>;
      assert.equal('receiptPdf' in cancelledInner, false);

      const membershipReceipt = parseBillResource({
        id: 12,
        resource_name: 'BillResource',
        inner_content: {
          ...persistedInner,
          billingType: 'MEMBERSHIP',
          customer: undefined,
          vehicle: { id: '36113', vehicleNumber: 'BA-01-KA-1234', vehicleType: 'Truck', ownerName: 'Owner', phone: '980', address: 'Hetauda' },
          fiscalYearName: '2083/84',
        },
        external_content: null,
      });
      await correctReceipt(
        membershipReceipt,
        {
          billingDate: '2026-11-29',
          periodStart: '2026-11-01',
          periodEnd: '2026-11-30',
          paymentMethod: 'नगद',
          items: [{ feeHeadId: 'fh-1', title: 'शुल्क', billingEntityId: '1', billingEntity: 'संघ', ruleId: null, amount: 600 }],
          note: 'सुधार',
        },
        'रकम र टिप्पणी सुधार परीक्षण',
      );
      assert.equal(repairedUrl, '/backend-api/bills/repair/12');
      const repairedItems = (repairedPayload as { items?: Array<{ amount: number }> } | null)?.items;
      assert.equal(repairedItems?.[0]?.amount, 600);
    } finally {
      env.restore();
    }
  });

  test('associates attachments with Vehicle, Member, and Insurance via existing VehicleResource contract', async () => {
    const env = setupBrowserGlobals();
    setAccessToken('resource-token');

    let storedResource: Record<string, unknown> = {
      id: 88,
      resource_name: 'VehicleResource',
      inner_content: {
        VehicleId: '36113',
        VehicleNumber: 'BA-01-KA-1234',
        metadata: {
          tags: ['sangh'],
          existingKey: 'kept',
        },
      },
      external_content: {
        tqmsSynced: true,
      },
    };

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('search/VehicleResource/VehicleId/36113')) {
        return new Response(JSON.stringify([storedResource]), { status: 200 });
      }
      if (method === 'PUT' && url.includes('update/VehicleResource/88')) {
        storedResource = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(JSON.stringify(storedResource), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    };

    try {
      const vehicleFile = { id: 10, storedName: 'bluebook.pdf', url: '/files/bluebook.pdf' };
      const insuranceFile = { id: 11, storedName: 'insurance.png', url: '/files/insurance.png' };

      await updateMemberAttachments('36113', 'BA-01-KA-1234', [vehicleFile]);
      assert.deepEqual(await readMemberAttachments('36113', 'BA-01-KA-1234'), [vehicleFile]);
      assert.deepEqual(await readVehicleAttachments('36113', 'BA-01-KA-1234'), [vehicleFile]);

      await updateVehicleInsuranceAttachments('36113', 'BA-01-KA-1234', [insuranceFile]);
      assert.deepEqual(await readVehicleInsuranceAttachments('36113', 'BA-01-KA-1234'), [insuranceFile]);

      // Confirm unrelated metadata, tags, and external_content remain intact
      const inner = storedResource.inner_content as Record<string, unknown>;
      const meta = inner.metadata as Record<string, unknown>;
      assert.deepEqual(meta.tags, ['sangh']);
      assert.equal(meta.existingKey, 'kept');
      assert.deepEqual(meta.attachments, [vehicleFile]);
      assert.deepEqual(meta.insuranceAttachments, [insuranceFile]);
      assert.deepEqual(storedResource.external_content, { tqmsSynced: true });

      await updateVehicleAttachments('36113', 'BA-01-KA-1234', []);
      assert.deepEqual(await readVehicleAttachments('36113', 'BA-01-KA-1234'), []);
    } finally {
      env.restore();
    }
  });

  test('architecture guard: no feature implements separate files/upload API calls', () => {
    const featuresDir = path.join(ROOT, 'features');
    const stack = [featuresDir];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (/\.(ts|tsx)$/u.test(entry.name)) {
          const content = fs.readFileSync(fullPath, 'utf8');
          assert.doesNotMatch(
            content,
            /files\/upload/u,
            `${path.relative(ROOT, fullPath)} must use centralized uploadFile/uploadFiles from @/shared/files`,
          );
        }
      }
    }
  });
});
