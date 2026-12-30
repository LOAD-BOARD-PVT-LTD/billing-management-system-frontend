import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextRequest } from 'next/server';

import { GET as getReceiptPdfRoute } from '@/app/receipts/[receiptId]/pdf/route';
import { extractResolvedLogoUrl } from '@/features/bootstrap/api/bootstrap.api';
import {
  TENANT_LOGO_MAX_SIZE_BYTES,
  uploadTenantSanghLogo,
} from '@/features/platform/api/platform-logo.api';
import { OrganizationFormPanel } from '@/features/platform/components/OrganizationFormPanel';
import { ReceiptTemplateEditor } from '@/features/platform/components/ReceiptTemplateEditor';
import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  fetchGroupedSettingsDocument,
  updateGroupedSettingsSection,
} from '@/features/settings/api/grouped-settings.api';
import { saveReceiptTemplateSettings } from '@/features/settings/api/receipt-template.api';
import { clearInFlightGetRequests } from '@/lib/api/request';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

function createStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: () => null,
    get length() {
      return store.size;
    },
  };
}

function setupMockFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;

  globalThis.localStorage = createStorageMock();
  // @ts-expect-error node:test window mock
  globalThis.window = {
    dispatchEvent: () => true,
  };
  globalThis.fetch = handler;
  clearInFlightGetRequests();

  return () => {
    clearInFlightGetRequests();
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
    globalThis.window = originalWindow;
  };
}

function readHeader(headers: HeadersInit | undefined, name: string): string {
  if (!headers) return '';
  if (headers instanceof Headers) return headers.get(name) ?? '';
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1] ?? '';
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase() && typeof value === 'string') {
      return value;
    }
  }
  return '';
}

describe('Milestone 2: SuperAdmin Edit Tenant, Tenant Sangh Logo Upload & Embedded Receipt Template', () => {
  it('uploadTenantSanghLogo validates sanghBranch, MIME/size, and posts FormData to platform/tenants/logo', async () => {
    const validFile = new File([new Uint8Array([137, 80, 78, 71])], 'lumbini-logo.png', {
      type: 'image/png',
    });

    await assert.rejects(
      () => uploadTenantSanghLogo({ sanghBranch: 'all', file: validFile }),
      /Sangh Branch/u,
    );

    const invalidTypeFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await assert.rejects(
      () => uploadTenantSanghLogo({ sanghBranch: 'Lumbini-sangh', file: invalidTypeFile }),
      /PNG|JPG|WEBP|असमर्थित|फाइल/iu,
    );

    const oversizedFile = new File(
      [new Uint8Array(TENANT_LOGO_MAX_SIZE_BYTES + 1)],
      'huge.png',
      { type: 'image/png' },
    );
    await assert.rejects(
      () => uploadTenantSanghLogo({ sanghBranch: 'Lumbini-sangh', file: oversizedFile }),
      /5\s*MB|ठूलो|अधिकतम/iu,
    );

    let capturedUrl = '';
    let capturedMethod = '';
    let capturedContentType = '';
    let capturedBranch = '';
    let capturedFileName = '';
    const restore = setupMockFetch(async (input, init) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? 'GET';
      capturedContentType = readHeader(init?.headers, 'content-type');
      const form = init?.body as FormData;
      capturedBranch = String(form.get('sanghBranch') ?? '');
      const uploadedFile = form.get('file') as File | null;
      capturedFileName = uploadedFile?.name ?? '';

      return new Response(
        JSON.stringify({
          data: {
            id: 44,
            storedName: 'lumbini-sangh-logo.png',
            logoUrl: '/files/lumbini-sangh-logo.png',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    try {
      const result = await uploadTenantSanghLogo({
        sanghBranch: 'Lumbini-sangh',
        file: validFile,
      });

      assert.equal(capturedUrl, '/backend-api/platform/tenants/logo');
      assert.equal(capturedMethod, 'POST');
      assert.equal(capturedContentType, '', 'FormData upload must not manually set Content-Type');
      assert.equal(capturedBranch, 'Lumbini-sangh');
      assert.equal(capturedFileName, 'lumbini-logo.png');
      assert.equal(result.id, 44);
      assert.equal(result.storedName, 'lumbini-sangh-logo.png');
      assert.equal(result.url, '/files/lumbini-sangh-logo.png');
    } finally {
      restore();
    }
  });

  it('grouped-settings.api.ts forwards X-Sangh-Branch and X-Tenant-Id headers across GET and PUT and supports clearing logoUrl', async () => {
    const requests: Array<{ url: string; method: string; sanghHeader: string; tenantHeader: string; body?: string }> = [];
    const restore = setupMockFetch(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      requests.push({
        url,
        method,
        sanghHeader: readHeader(init?.headers, 'x-sangh-branch'),
        tenantHeader: readHeader(init?.headers, 'x-tenant-id'),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 71,
              resource_name: 'SettingResource',
              inner_content: {
                schemaVersion: 1,
                logoUrl: '/files/old-lumbini-logo.png',
                integrations: { tqms: { SanghBranch: 'Lumbini-sangh' } },
                receipts: {
                  template: {
                    ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
                    receiptTitle: 'पुरानो रसिद',
                  },
                },
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('', { status: 200 });
    });

    try {
      const doc = await fetchGroupedSettingsDocument('Lumbini-sangh');
      assert.equal(doc.resourceId, '71');
      assert.equal(doc.settings.logoUrl, '/files/old-lumbini-logo.png');
      assert.equal(doc.settings.receiptTemplate.receiptTitle, 'पुरानो रसिद');
      assert.equal(requests[0]?.sanghHeader, 'Lumbini-sangh');
      assert.equal(requests[0]?.tenantHeader, 'Lumbini-sangh');

      // Sibling template save preserves existing SettingResource.logoUrl
      await saveReceiptTemplateSettings(
        {
          ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
          receiptTitle: 'लुम्बिनी रसिद',
          layout: 'modern_bordered',
        },
        'Lumbini-sangh',
      );
      const putBody1 = JSON.parse(requests[2]?.body ?? '{}') as {
        inner_content?: { logoUrl?: string; receipts?: { template?: { receiptTitle?: string } } };
      };
      assert.equal(requests[2]?.method, 'PUT');
      assert.equal(requests[2]?.sanghHeader, 'Lumbini-sangh');
      assert.equal(requests[2]?.tenantHeader, 'Lumbini-sangh');
      assert.equal(putBody1.inner_content?.logoUrl, '/files/old-lumbini-logo.png');
      assert.equal(putBody1.inner_content?.receipts?.template?.receiptTitle, 'लुम्बिनी रसिद');

      // Explicit logo removal clears SettingResource.logoUrl to '' so fallback never resurrects it
      const cleared = await updateGroupedSettingsSection(
        (current) => ({ ...current, logoUrl: '' }),
        { sanghBranch: 'Lumbini-sangh' },
      );
      const putBody2 = JSON.parse(requests[4]?.body ?? '{}') as {
        inner_content?: { logoUrl?: string };
      };
      assert.equal(cleared.settings.logoUrl, '');
      assert.equal(putBody2.inner_content?.logoUrl, '');
      assert.equal(extractResolvedLogoUrl(putBody2.inner_content ?? null), undefined);
    } finally {
      restore();
    }
  });

  it('ReceiptTemplateEditor and OrganizationFormPanel render embedded template editor and unassigned guard cleanly', () => {
    const editorHtml = renderComponentHtml(
      createElement(ReceiptTemplateEditor, {
        template: {
          ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
          layout: 'modern_bordered',
          receiptTitle: 'लुम्बिनी नगदी रसिद',
          regionalOfficeText: '(शाखा: बुटवल, भैरहवा)',
          contactBranches: [{ name: 'बुटवल', phones: '071-555111' }],
          footerNote: 'धन्यवाद',
        },
        onChange: () => {},
        organizationName: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        officeAddress: 'बुटवल - ६, रूपन्देही',
        logoUrl: 'blob:http://localhost/lumbini-preview',
        panNumber: '609876543',
        registrationNumber: 'REG-LUM-01',
      }),
    );

    assertContainsText(editorHtml, 'Live Receipt Header Preview');
    assertContainsText(editorHtml, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assertContainsText(editorHtml, 'लुम्बिनी नगदी रसिद');
    assertContainsText(editorHtml, 'बुटवल: 071-555111');
    assertContainsText(editorHtml, 'blob:http://localhost/lumbini-preview');

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const assignedEditHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(OrganizationFormPanel, {
          mode: 'edit',
          isSaving: false,
          sanghBranch: 'Lumbini-sangh',
          initialValues: {
            entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
            registrationNumber: 'REG-LUM-01',
            panNumber: '609876543',
            contactPerson: 'Suman',
            email: 'info@lumbini.example',
            phoneNumber: '9841234567',
            hotlineNumber: '',
            website: '',
            logoUrl: '/files/lumbini-logo.png',
            sanghBranch: 'Lumbini-sangh',
            address: 'बुटवल - ६',
            status: 'ACTIVE',
            isDefault: true,
          },
          onSubmit: async () => {},
          onCancel: () => {},
        }),
      ),
    );

    assertContainsText(assignedEditHtml, 'Billing Receipt Template');
    assertContainsText(assignedEditHtml, 'Live Receipt Header Preview');
    assertExcludesText(assignedEditHtml, 'Assign a Sangh tenant');

    const unassignedEditHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(OrganizationFormPanel, {
          mode: 'edit',
          isSaving: false,
          initialValues: {
            entity: 'Unassigned Org',
            registrationNumber: '',
            panNumber: '',
            contactPerson: '',
            email: '',
            phoneNumber: '',
            hotlineNumber: '',
            website: '',
            logoUrl: '',
            sanghBranch: '',
            address: '',
            status: 'ACTIVE',
            isDefault: false,
          },
          onSubmit: async () => {},
          onCancel: () => {},
        }),
      ),
    );

    assertContainsText(unassignedEditHtml, 'Assign a Sangh tenant');
    assertExcludesText(unassignedEditHtml, 'Live Receipt Header Preview');
  });

  it('enforces Platform UI invariants, deferred upload, partial-failure handling, and Workspace sanghBranch wiring', () => {
    for (const file of [
      ['features', 'platform', 'components', 'ReceiptTemplateEditor.tsx'],
      ['features', 'platform', 'components', 'ReceiptTemplateControl.tsx'],
      ['features', 'platform', 'components', 'OrganizationFormPanel.tsx'],
      ['features', 'platform', 'components', 'OrganizationWorkspace.tsx'],
    ] as const) {
      const source = readWorkspaceFile(...file);
      assertNoForbiddenPatterns(
        source,
        ['violet-', 'indigo-', '@/components/ui/dialog', '<Dialog', 'sticky top-0'],
        file.join('/'),
      );
    }

    const formSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationFormPanel.tsx');
    assert.ok(formSource.includes('URL.createObjectURL'), 'Logo selection must preview via URL.createObjectURL');
    assert.ok(formSource.includes('uploadTenantSanghLogo'), 'Submit must upload via uploadTenantSanghLogo when branch is assigned');
    assert.ok(formSource.includes('uploadFile'), 'Submit must keep uploadFile fallback when branch is unassigned');
    assert.ok(
      formSource.includes('Organization details saved, but receipt template save failed:'),
      'Partial save failure must preserve draft and surface inline error',
    );
    assert.ok(formSource.includes('clearLogoUrl'), 'Removing logo must clear SettingResource.logoUrl');

    const workspaceSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationWorkspace.tsx');
    assert.ok(workspaceSource.includes('sanghBranch={organizationBranch}'));
    assert.ok(workspaceSource.includes('onSaved={() => setIsEditing(false)}'));

    const directorySource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationDirectory.tsx');
    assert.ok(
      directorySource.includes("sanghBranch={editorState.mode === 'edit' ? editorState.organization.sanghBranch || undefined : undefined}"),
      'OrganizationDirectory must pass sanghBranch when editing an organization',
    );
    assert.ok(
      directorySource.includes('onSaved={() => setEditorState(null)}'),
      'OrganizationDirectory must close editor via onSaved callback instead of inside handleSave',
    );
    const handleSaveMatch = /const handleSave = async [\s\S]*?\n  \};/u.exec(directorySource);
    assert.ok(handleSaveMatch, 'Expected handleSave definition in OrganizationDirectory.tsx');
    assert.equal(
      handleSaveMatch[0].includes('setEditorState(null)'),
      false,
      'OrganizationDirectory handleSave must NOT call setEditorState(null) prematurely',
    );

    const groupedHookSource = readWorkspaceFile('features', 'settings', 'hooks', 'useGroupedSettings.ts');
    assert.ok(groupedHookSource.includes('bypassBootstrapCache'), 'Explicit sanghBranch must bypass active bootstrap cache');
  });

  it('GET /receipts/[receiptId]/pdf reads settingsResolved.logoUrl fallback alongside receipts.template', async () => {
    const originalApiTarget = process.env.API_PROXY_TARGET;
    process.env.API_PROXY_TARGET = 'https://backend.example.com/api/v1';

    const requestedUrls: string[] = [];
    const restore = setupMockFetch(async (input) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('/read/BillResource/901')) {
        return new Response(
          JSON.stringify({
            id: 901,
            resource_name: 'BillResource',
            created_at: '2026-11-23T06:00:00.000Z',
            inner_content: {
              billingType: 'MEMBERSHIP',
              receiptNumber: 'LUM.901',
              fiscalYear: '2083/84',
              fiscalYearName: '2083/84',
              billingDate: '2026-11-23',
              periodStart: '2026-11-23',
              periodEnd: '2026-12-22',
              billingMonths: 1,
              paymentMethod: 'नगद',
              subtotal: 1500,
              discount: 0,
              total: 1500,
              branch: { id: '2', name: 'Butwal Branch', BranchCode: 'BTL', address: 'बुटवल', phone: '', contactPerson: '' },
              vehicle: { id: 'v-9', vehicleNumber: 'LU-1-KHA-5555', vehicleType: 'Truck', ownerName: 'Ramesh', phone: '9800000000' },
              items: [{ feeHeadId: '3', title: 'सदस्यता शुल्क', billingEntityId: 'ent-lum', billingEntity: 'लुम्बिनी', ruleId: '5', amount: 1500 }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/read/BillingEntityResource/ent-lum') || url.includes('/read/BillingEntityResource/all')) {
        return new Response(
          JSON.stringify([
            {
              id: 'ent-lum',
              resource_name: 'BillingEntityResource',
              inner_content: {
                Entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
                Address: 'बुटवल - ६, रूपन्देही',
                'PAN number': '609876543',
                'Registration Number': 'REG-LUM-01',
                Status: 'ACTIVE',
                Default: true,
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/settings/resolved')) {
        return new Response(
          JSON.stringify({
            logoUrl: '/files/lumbini-settings-logo.png',
            receipts: {
              template: {
                ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
                layout: 'modern_bordered',
                receiptTitle: 'लुम्बिनी रसिद',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/files/lumbini-settings-logo.png')) {
        // Minimal 1x1 valid PNG bytes
        const pngBytes = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        );
        return new Response(pngBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }

      return new Response('Not Found', { status: 404 });
    });

    try {
      const request = new NextRequest('http://localhost:3000/receipts/901/pdf?download=1', {
        headers: {
          Authorization: 'Bearer test-token',
          'X-Sangh-Branch': 'Lumbini-sangh',
        },
      });
      const response = await getReceiptPdfRoute(request, {
        params: Promise.resolve({ receiptId: '901' }),
      });

      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/pdf');
      assert.ok(requestedUrls.some((u) => u.includes('/settings/resolved')), 'Route must fetch settings/resolved');
      assert.ok(
        requestedUrls.some((u) => u.includes('/files/lumbini-settings-logo.png')),
        'Route must fetch fallback settingsResolved.logoUrl when BillingEntityResource has no logoUrl',
      );
    } finally {
      restore();
      if (originalApiTarget === undefined) {
        delete process.env.API_PROXY_TARGET;
      } else {
        process.env.API_PROXY_TARGET = originalApiTarget;
      }
    }
  });
});
