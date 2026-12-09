import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { QueryClient } from '@tanstack/react-query';

import { UserForm } from '@/features/administration/users/components/UserForm';
import { userFormSchema } from '@/features/administration/users/schemas/user.schema';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { normalizeRole } from '@/features/auth/api/auth-client';
import {
  assignUserSthaniyaBranches,
  fetchSelectableSthaniyaBranches,
  replaceUserSthaniyaBranches,
} from '@/features/permissions/api/access-branches.api';
import { runBackendMigrations } from '@/features/platform/api/platform-migrations.api';
import { fetchMemberResources } from '@/features/members/api/member-resource.api';
import {
  fetchReceipts,
  fetchReceiptsByVehicle,
  streamReceipts,
} from '@/features/receipts/api/bill-resource.api';
import type { FiscalYearManagementDocument } from '@/features/settings/api/fiscal-year-management.api';
import { DEFAULT_GROUPED_SETTINGS } from '@/features/settings/api/grouped-settings.api';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  extractStreamRows,
  fetchAllResourceRows,
  parseStreamedPayload,
  readStreamResponse,
  searchResourceFast,
  streamReadResource,
  streamSearchResource,
} from '@/lib/api/stream-resource';
import { executeGlobalSearch } from '@/lib/search/global-search.service';
import { billingRulesKeys } from '@/lib/query/query-keys';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { Role } from '@/types/auth';

const originalGet = apiClient.get;
const originalPost = apiClient.post;
const originalPut = apiClient.put;

afterEach(() => {
  apiClient.get = originalGet;
  apiClient.post = originalPost;
  apiClient.put = originalPut;
});

const sampleBranches: BranchRecord[] = [
  {
    id: '10',
    name: 'Main Office',
    code: 'MAIN',
    address: 'Hetauda',
    phone: '057-520000',
    contactPerson: 'Admin',
    billingEntityIds: [],
    allowManualReceiptAmountOverride: false,
    status: 'ACTIVE',
  },
];

describe('Streaming API Optimization & User PermissionResource Configuration', () => {
  test('parseStreamedPayload & extractStreamRows handle JSON arrays, Rust tuples, NDJSON, and SSE frames', () => {
    const jsonArray = parseStreamedPayload('[{"id":"1"},{"id":"2"}]');
    assert.deepEqual(extractStreamRows(jsonArray), [{ id: '1' }, { id: '2' }]);

    const rustTuple = parseStreamedPayload('[[{"id":"9"}],1]');
    assert.deepEqual(extractStreamRows(rustTuple), [{ id: '9' }]);

    const ndjson = parseStreamedPayload('{"id":"10","name":"A"}\n{"id":"11","name":"B"}\n');
    assert.deepEqual(extractStreamRows(ndjson), [
      { id: '10', name: 'A' },
      { id: '11', name: 'B' },
    ]);

    const sse = parseStreamedPayload(': keepalive\nevent: row\ndata: {"id":"20"}\n\ndata: {"id":"21"}\ndata: [DONE]\n\n');
    assert.deepEqual(extractStreamRows(sse), [{ id: '20' }, { id: '21' }]);
  });

  test('fetchAllResourceRows uses /read/{Resource}/all, deduplicates IDs, and returns [] on 404 empty errors', async () => {
    const requestedPaths: string[] = [];
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      requestedPaths.push(String(reqPath));
      return [{ id: '1' }, { id: '2' }, { id: '2' }, { id: '3' }] as T;
    };

    const rows = await fetchAllResourceRows(endpoints.resources.bill);
    assert.deepEqual(requestedPaths, ['read/BillResource/all']);
    assert.deepEqual(rows, [{ id: '1' }, { id: '2' }, { id: '3' }]);

    apiClient.get = async <T>(): Promise<T> => {
      throw new Error('Request failed (404): No resources found for resource name: BillResource');
    };
    const emptyRows = await fetchAllResourceRows(endpoints.resources.bill, {
      isEmptyError: (error) => (
        error instanceof Error
        && /^Request failed \(404\):\s*No resources found/iu.test(error.message)
      ),
    });
    assert.deepEqual(emptyRows, []);
  });

  test('endpoints wire /streams/read, /streams/search, /access/branches, /migrations/run, and Lodbod integration with ReadableStream proxying', () => {
    assert.equal(endpoints.resources.bill.list(), 'read/BillResource/all');
    assert.equal(endpoints.resources.bill.streamRead(), 'streams/read/BillResource/100/none/all');
    assert.equal(endpoints.resources.bill.streamRead(25, 0, 4), 'streams/read/BillResource/25/0/4');
    assert.equal(
      endpoints.resources.bill.streamSearch('fiscalYear', '2082/2083', 50, 0),
      'streams/search/BillResource/fiscalYear/2082%2F2083/50/0',
    );
    assert.equal(endpoints.resources.vehicle.search('VehicleId', '42'), 'search/VehicleResource/VehicleId/42/50');
    assert.equal(endpoints.resources.vehicle.search('isBlacklisted', 'true', 'all'), 'search/VehicleResource/isBlacklisted/true/all');
    assert.equal(endpoints.access.branches, 'access/branches');
    assert.equal(endpoints.access.userBranches('12'), 'access/user/12/branches');
    assert.equal(endpoints.migrations.run, 'migrations/run');
    assert.equal(endpoints.lodbod.submitPaymentReceipt, 'integrations/lodbod/v1/payments/vehicle-receipts');

    const proxySource = readWorkspaceFile('app', 'backend-api', '[...path]', 'route.ts');
    assert.ok(proxySource.includes('new ReadableStream<Uint8Array>('));
    assert.ok(proxySource.includes("startsWith('streams/')"));
    assert.ok(proxySource.includes("path[0] === 'integrations'"));
    assertNoForbiddenPatterns(proxySource, ['Buffer.concat(chunks)'], 'app/backend-api/[...path]/route.ts');

    const blacklistSource = readWorkspaceFile('features', 'vehicle', 'blacklist', 'api', 'vehicle-blacklist.api.ts');
    assertNoForbiddenPatterns(blacklistSource, ['searchThenStreamResource', 'streamAllResourcePages', '.list()'], 'vehicle-blacklist.api.ts');
  });

  test('streamReadResource emits progressive deduplicated SSE batches and falls back to /read/{Resource}/all on 404', async () => {
    const originalFetch = globalThis.fetch;
    const batches: unknown[][] = [];
    const encoder = new TextEncoder();

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      assert.equal(url, '/backend-api/streams/read/VehicleResource/50/none/all');
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"data":[{"id":"1","name":"One"}]}\n\n'));
          controller.enqueue(encoder.encode('data: {"data":[{"id":"1","name":"One"},{"id":"2","name":"Two"}]}\n\ndata: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };

    try {
      const streamed = await streamReadResource(endpoints.resources.vehicle, {
        batchSize: 50,
        onBatch: (accumulated) => batches.push(accumulated),
      });
      assert.deepEqual(streamed, [
        { id: '1', name: 'One' },
        { id: '2', name: 'Two' },
      ]);
      assert.equal(batches.length, 2);
      assert.equal(batches[0]?.length, 1);
      assert.equal(batches[1]?.length, 2);

      const fallbackPaths: string[] = [];
      globalThis.fetch = async () => new Response('Not found', { status: 404 });
      apiClient.get = async <T>(reqPath: string): Promise<T> => {
        fallbackPaths.push(String(reqPath));
        return [{ id: '99' }] as T;
      };

      const fallbackRows = await streamReadResource(endpoints.resources.vehicle, { batchSize: 100 });
      assert.deepEqual(fallbackPaths, ['read/VehicleResource/all']);
      assert.deepEqual(fallbackRows, [{ id: '99' }]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('streamSearchResource streams NDJSON field searches and falls back to /search on 404', async () => {
    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      assert.equal(url, '/backend-api/streams/search/BillResource/fiscalYear/2082%2F2083/100/0');
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('{"id":"b1"}\n{"id":"b2"}\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'application/x-ndjson' },
      });
    };

    try {
      const rows = await streamSearchResource(endpoints.resources.bill, {
        field: 'fiscalYear',
        value: '2082/2083',
      });
      assert.deepEqual(rows, [{ id: 'b1' }, { id: 'b2' }]);

      const fallbackCalls: string[] = [];
      globalThis.fetch = async () => new Response('Not found', { status: 404 });
      apiClient.get = async <T>(reqPath: string): Promise<T> => {
        fallbackCalls.push(String(reqPath));
        return [{ id: 'b3' }] as T;
      };

      const fallback = await streamSearchResource(endpoints.resources.bill, {
        field: 'fiscalYear',
        value: '2082/2083',
      });
      assert.deepEqual(fallbackCalls, ['search/BillResource/fiscalYear/2082%2F2083/all']);
      assert.deepEqual(fallback, [{ id: 'b3' }]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('SuperAdmin role normalization, Sthaniya branch access APIs, migrations API, and UI render optimizations', async () => {
    assert.equal(normalizeRole('SuperAdmin'), Role.SuperAdmin);
    assert.equal(normalizeRole('super_admin'), Role.SuperAdmin);
    assert.equal(normalizeRole('super-admin'), Role.SuperAdmin);

    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      calls.push({ method: 'GET', path: reqPath });
      return {
        sthaniyaBranches: ['Main Branch', 'Birgunj'],
        allBranches: false,
        canSelectAllBranches: true,
      } as T;
    };
    apiClient.post = async <T>(reqPath: string, body?: unknown): Promise<T> => {
      calls.push({ method: 'POST', path: reqPath, body });
      return { message: 'Migrations executed', sthaniyaBranches: ['Birgunj'], allBranches: false } as T;
    };
    apiClient.put = async <T>(reqPath: string, body?: unknown): Promise<T> => {
      calls.push({ method: 'PUT', path: reqPath, body });
      return { sthaniyaBranches: ['Main Branch'], allBranches: true } as T;
    };

    const selectable = await fetchSelectableSthaniyaBranches();
    assert.deepEqual(selectable, {
      sthaniyaBranches: ['Main Branch', 'Birgunj'],
      allBranches: false,
      canSelectAllBranches: true,
    });

    await assignUserSthaniyaBranches('7', { sthaniyaBranches: ['Birgunj'], allBranches: false });
    await replaceUserSthaniyaBranches('7', { sthaniyaBranches: ['Main Branch'], allBranches: true });
    const migration = await runBackendMigrations();

    assert.equal(migration.message, 'Migrations executed');
    assert.deepEqual(calls, [
      { method: 'GET', path: 'access/branches' },
      { method: 'POST', path: 'access/user/7/branches', body: { mode: 'add', sthaniyaBranches: ['Birgunj'], allBranches: false } },
      { method: 'PUT', path: 'access/user/7/branches', body: { mode: 'replace', sthaniyaBranches: ['Main Branch'], allBranches: true } },
      { method: 'POST', path: 'migrations/run', body: {} },
    ]);

    const tqmsRegistrySource = readWorkspaceFile('features', 'vehicle', 'tqms', 'components', 'TqmsMemberRegistryPage.tsx');
    assertNoForbiddenPatterns(tqmsRegistrySource, ['left-[-10000px]', 'pdfContentRef'], 'TqmsMemberRegistryPage.tsx');

    const incomeReportSource = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    assertNoForbiddenPatterns(incomeReportSource, ['const amdaniExportRows = useMemo'], 'IncomeReportPage.tsx');
  });

  test('UserForm renders Nepali Access tab (रसिद सुधार पहुँच & सवारी नम्बर परिवर्तन पुष्टि) wired strictly to Permissions v1.0', () => {
    const html = renderComponentHtml(
      createElement(UserForm, {
        user: {
          id: 'u-aud',
          name: 'Auditor User',
          email: 'auditor@example.org',
          role: 'Auditor',
          status: 'Active',
          branchId: '10',
        },
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        tenantId: 'tenant-1',
        defaultTab: 'access',
        permissionCatalog: [
          { resource: 'BillResource', actions: ['CREATE', 'READ', 'PRINT'] },
          { resource: 'UserResource', actions: ['READ', 'UPDATE'] },
        ],
        permissionPolicies: [
          {
            id: 'pol-1',
            schemaVersion: '1.0',
            tenantId: 'tenant-1',
            role: 'Auditor',
            status: 'ACTIVE',
            branchIds: ['10'],
            allow: { BillResource: ['READ'] },
            deny: {},
            requireAudit: [],
          },
        ],
        canManagePermissions: true,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );

    assertContainsText(html, 'प्रोफाइल');
    assertContainsText(html, 'पहुँच');
    assertContainsText(html, 'रसिद सुधार पहुँच');
    assertContainsText(html, 'सवारी नम्बर परिवर्तन पुष्टि');
    assertContainsText(html, 'Auditor');
    assertContainsText(html, 'सक्रिय नीति');
    assertExcludesText(html, 'PermissionResource');
    assertExcludesText(html, 'यो फारमले custom permission/API access थप्दैन।');

    assert.equal(
      userFormSchema.safeParse({
        name: 'Cashier One',
        email: 'cashier@example.org',
        password: 'Password123',
        confirmPassword: 'Password123',
        role: 'Cashier',
        branchId: '10',
        status: 'Active',
      }).success,
      true,
    );

    const formSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UserForm.tsx');
    assert.ok(formSource.includes('Role.Cashier'));
    assert.ok(formSource.includes('users.tabs.access'));
    assert.ok(formSource.includes('value="access"'));

    const pageSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(pageSource.includes('usePermissionResources'));
    assert.ok(pageSource.includes('useRolePermissionPolicy'));
    assert.ok(pageSource.includes('createPolicy'));
    assert.ok(pageSource.includes('updatePolicy'));
  });

  test('searchResourceFast supports numeric and all limits without escalating to /streams/search', async () => {
    const fastCalls: string[] = [];
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      fastCalls.push(reqPath);
      return [{ id: '1' }, { id: '2' }] as T;
    };

    const fastRows = await searchResourceFast(endpoints.resources.vehicle, {
      field: 'isBlacklisted',
      value: 'true',
      limit: 10,
    });
    assert.deepEqual(fastCalls, ['search/VehicleResource/isBlacklisted/true/10']);
    assert.deepEqual(fastRows, [{ id: '1' }, { id: '2' }]);

    const allLimitCalls: string[] = [];
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      allLimitCalls.push(reqPath);
      return [{ id: '1' }, { id: '2' }, { id: '3' }] as T;
    };

    const allRows = await searchResourceFast(endpoints.resources.vehicle, {
      field: 'isBlacklisted',
      value: 'true',
      limit: 'all',
    });
    assert.deepEqual(allLimitCalls, ['search/VehicleResource/isBlacklisted/true/all']);
    assert.deepEqual(allRows, [{ id: '1' }, { id: '2' }, { id: '3' }]);
  });

  test('fetchReceiptsByVehicle and GlobalSearch query targeted /search routes without fetching /read/BillResource/all', async () => {
    const requestedPaths: string[] = [];
    const sampleBill = {
      id: '55',
      resource_name: 'BillResource',
      createdAt: '2026-01-15T10:00:00Z',
      inner_content: {
        billingType: 'MEMBERSHIP',
        vehicle: { id: 'v-55', vehicleNumber: 'NA-5-KHA-5555', ownerName: 'Sita KC' },
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        fiscalYear: '2082/83',
        billingDate: '2082-10-01',
        items: [{ title: 'Renewal', amount: 500 }],
        subtotal: 500,
        discount: 0,
        total: 500,
      },
    };
    const stubFiscalYearDoc: FiscalYearManagementDocument = {
      resourceId: 'set-1',
      currentFiscalYear: '2082/83',
      previousYearControl: { fiscalYear: '2081/82', status: 'CLOSED', updatedAt: null, updatedBy: null },
      nextYearControl: { fiscalYear: '2083/84', status: 'CLOSED', updatedAt: null, updatedBy: null },
      billingFiscalYears: [],
      fiscalYears: [{ id: '2082/83', code: '2082/83', name: '2082/83', startDate: '2025-07-17', endDate: '2026-07-16', status: 'ACTIVE', isDefault: true }],
      groupedSettings: DEFAULT_GROUPED_SETTINGS,
      rawSettingRecords: [],
    };

    // 1) Unified GET /api/v1/bills/by-vehicle returns deduplicated history (including backend-linked rename chain) in a single request
    const linkedRenameBill = {
      ...sampleBill,
      id: '56',
      inner_content: {
        ...sampleBill.inner_content,
        vehicle: { id: 'v-old-99', vehicleNumber: 'NA-4-KHA-4444', ownerName: 'Sita KC' },
      },
    };
    const unifiedPaths: string[] = [];
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      unifiedPaths.push(reqPath);
      if (reqPath.startsWith('bills/by-vehicle')) {
        return { items: [sampleBill, linkedRenameBill], total: 2 } as T;
      }
      return [] as T;
    };
    const unifiedReceipts = await fetchReceiptsByVehicle('NA-5-KHA-5555', 'v-55', {
      fiscalYearSettings: stubFiscalYearDoc,
      alternateVehicleNumbers: ['NA-5-KHA-OLD'],
    });
    assert.equal(unifiedReceipts.length, 2);
    assert.deepEqual(unifiedReceipts.map((r) => r.id), ['55', '56']);
    assert.equal(unifiedPaths.length, 1);
    assert.ok(unifiedPaths[0]?.startsWith('bills/by-vehicle?'));

    // 2) Graceful fallback to targeted /search routes when /bills/by-vehicle returns 404 (without fetching /read/BillResource/all)
    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      requestedPaths.push(reqPath);
      if (reqPath.startsWith('bills/by-vehicle')) {
        throw new Error('Request failed (404)');
      }
      if (reqPath.startsWith('search/BillResource/vehicleNumber/NA-5-KHA-5555/')) {
        return [sampleBill] as T;
      }
      if (reqPath === 'search/BillResource/id/v-55/50') {
        return [
          {
            ...sampleBill,
            id: '999',
            inner_content: {
              ...sampleBill.inner_content,
              branch: { id: 'v-55', name: 'Collision Branch', BranchCode: 'COL' },
              vehicle: { id: 'unrelated-v', vehicleNumber: 'BA-9-KA-9999', ownerName: 'Other' },
            },
          },
        ] as T;
      }
      return [] as T;
    };

    const vehicleReceipts = await fetchReceiptsByVehicle('NA-5-KHA-5555', 'v-55', {
      fiscalYearSettings: stubFiscalYearDoc,
      alternateVehicleNumbers: ['NA-5-KHA-OLD'],
    });
    assert.equal(vehicleReceipts.length, 1);
    assert.equal(vehicleReceipts[0]?.id, '55');
    assert.ok(requestedPaths.includes('search/BillResource/vehicleNumber/NA-5-KHA-5555/50'));
    assert.ok(requestedPaths.includes('search/BillResource/vehicleNumber/NA-5-KHA-OLD/50'));
    assert.ok(requestedPaths.includes('search/BillResource/id/v-55/50'));
    assert.ok(!requestedPaths.some((p) => p.includes('search/BillResource/vehicleId/')));
    assert.ok(!requestedPaths.some((p) => p.includes('read/BillResource/all')));

    // Verify GlobalSearch without cached receipts uses targeted search instead of loading all receipts
    apiClient.get = originalGet;
    const queryClient = new QueryClient();
    const originalFetch = globalThis.fetch;
    const fetchUrls: string[] = [];
    queryClient.setQueryData(billingRulesKeys.config(), {
      resourceId: 'r-1',
      config: { version: 1, feeHeads: [], fiscalYears: [], rules: [] },
    });
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchUrls.push(url);
      if (url.includes('search/BillResource/vehicleNumber/5555/8')) {
        return new Response(JSON.stringify([sampleBill]), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    try {
      const results = await executeGlobalSearch('5555', { queryClient });
      assert.equal(results.receipts.length, 1);
      assert.equal(results.receipts[0]?.vehicleNumber, 'NA-5-KHA-5555');
      assert.ok(fetchUrls.some((u) => u.includes('/backend-api/search/BillResource/vehicleNumber/5555/8')));
      assert.ok(!fetchUrls.some((u) => u.includes('read/BillResource/all')));
    } finally {
      globalThis.fetch = originalFetch;
      queryClient.clear();
    }
  });

  test('proxy uses keep-alive HTTP/HTTPS agents, no separate frontend stream routes exist, and heavy routes avoid mount waterfalls', () => {
    const proxySource = readWorkspaceFile('app', 'backend-api', '[...path]', 'route.ts');
    assert.ok(proxySource.includes('new ReadableStream<Uint8Array>('));
    assert.ok(proxySource.includes('sharedProxyAgent'));
    assert.ok(proxySource.includes('sharedHttpProxyAgent'));

    const appApiDir = path.join(process.cwd(), 'app', 'api');
    if (fs.existsSync(appApiDir)) {
      const entries = fs.readdirSync(appApiDir, { recursive: true }) as string[];
      assert.equal(
        entries.some((entry) => /stream/iu.test(String(entry))),
        false,
        'No separate frontend /app/api/stream* routes should exist',
      );
    }

    const billingWorkspaceSource = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
    assert.ok(billingWorkspaceSource.includes('useVehicleReceipts('));
    assertNoForbiddenPatterns(billingWorkspaceSource, ['useReceipts('], 'BillingWorkspace.tsx');

    const memberTxSource = readWorkspaceFile('features', 'reports', 'components', 'MemberTransactionReportPage.tsx');
    assert.ok(memberTxSource.includes('searchMemberTransactionVehicles'));
    assert.ok(memberTxSource.includes('useVehicleReceipts'));
    assertNoForbiddenPatterns(
      memberTxSource,
      ['useReceipts()', 'useTqmsMemberRegistry()', 'useMemberVehicles()'],
      'MemberTransactionReportPage.tsx',
    );

    const memberVehicleSource = readWorkspaceFile('features', 'members', 'api', 'member-vehicle.api.ts');
    assert.ok(memberVehicleSource.includes('fetchRawVehicleResources'));
    assertNoForbiddenPatterns(memberVehicleSource, ['streamAllResourcePages('], 'member-vehicle.api.ts');

    const registrySource = readWorkspaceFile('features', 'vehicle', 'tqms', 'api', 'tqms-member-registry.api.ts');
    assert.ok(registrySource.includes('fetchRawVehicleResources'));
    assertNoForbiddenPatterns(registrySource, ['streamAllResourcePages('], 'tqms-member-registry.api.ts');
  });

  test('SSE reader filters metadata/done/empty control events even when split across network chunks', async () => {
    const encoder = new TextEncoder();
    const ssePayload = [
      'id: 1\nevent: metadata\n',
      'data: {"resourceName":"BillResource","totalItems":2,"totalBatches":2}\n\n',
      'id: 2\nevent: data\ndata: {"resourceName":"BillResource","batchIndex":0,"items":[{"id":"101"}]}\n\n',
      'id: 3\nevent: data\ndata: {"resourceName":"BillResource","batchIndex":1,"items":[]}\n\n',
      'id: 4\nevent: done\ndata: {"resourceName":"BillResource","totalItems":2,"totalBatches":2}\n\n',
    ];
    assert.deepEqual(
      extractStreamRows(parseStreamedPayload(ssePayload.join(''))),
      [{ id: '101' }],
    );

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of ssePayload) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });
    const seenBatches: unknown[][] = [];
    const result = await readStreamResponse(
      new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      (batch) => seenBatches.push(batch),
    );
    assert.deepEqual(extractStreamRows(result), [{ id: '101' }]);
    assert.deepEqual(seenBatches, [[{ id: '101' }]]);
  });

  test('fetchReceipts, streamReceipts, and fetchMemberResources tolerate null or incomplete live DB rows without crashing', async () => {
    const stubFiscalYearDoc: FiscalYearManagementDocument = {
      resourceId: 'set-1',
      currentFiscalYear: '2083/84',
      previousYearControl: { fiscalYear: '2082/83', status: 'OPEN', updatedAt: null, updatedBy: null },
      nextYearControl: { fiscalYear: '2084/85', status: 'CLOSED', updatedAt: null, updatedBy: null },
      billingFiscalYears: [],
      fiscalYears: [{ id: '2083/84', code: '2083/84', name: '2083/84', startDate: '2026-07-17', endDate: '2027-07-16', status: 'ACTIVE', isDefault: true }],
      groupedSettings: DEFAULT_GROUPED_SETTINGS,
      rawSettingRecords: [],
    };
    const validBill = {
      id: 300,
      resource_name: 'BillResource',
      external_content: { createdTime: '2026-12-01T06:45:00Z' },
      inner_content: {
        billingType: 'MEMBERSHIP',
        vehicle: { id: 'v-300', vehicleNumber: 'BA-09-KHA-5558', ownerName: 'Dinesh' },
        branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
        fiscalYear: '2083/84',
        billingDate: '2026-11-30',
        items: [{ title: 'Fee', amount: 1000 }],
        subtotal: 1000,
        discount: 0,
        total: 1000,
      },
    };
    const nullTombstoneBill = {
      id: 323,
      resource_name: 'BillResource',
      inner_content: null,
      external_content: { createdTime: '2026-12-01T06:48:12Z' },
    };

    apiClient.get = async <T>(reqPath: string): Promise<T> => {
      if (reqPath === 'read/BillResource/all') {
        return [validBill, nullTombstoneBill] as T;
      }
      if (reqPath === 'read/MemberResource/all') {
        return [
          {
            id: 2,
            resource_name: 'MemberResource',
            inner_content: { vehicleId: '36028', vehicleNumber: 'NA-5-KHA-1111', status: 'DISPLACED', isDisplaced: true },
          },
          {
            id: 6,
            resource_name: 'MemberResource',
            inner_content: { name: 'Sample Member', vehicleNumber: 'NA-5-KHA-1234', sanghBranch: 'Loadboard sthaniya' },
          },
        ] as T;
      }
      return [] as T;
    };

    const fetchedBills = await fetchReceipts(undefined, stubFiscalYearDoc);
    assert.equal(fetchedBills.length, 1);
    assert.equal(fetchedBills[0]?.id, '300');

    const originalFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    globalThis.fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          `event: metadata\ndata: {"resourceName":"BillResource","totalItems":2}\n\n`
          + `event: data\ndata: ${JSON.stringify({ items: [validBill, nullTombstoneBill] })}\n\n`
          + `event: done\ndata: {"totalItems":2}\n\n`,
        ));
        controller.close();
      },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

    try {
      const streamedBatches: number[] = [];
      const streamedBills = await streamReceipts({
        fiscalYearSettings: stubFiscalYearDoc,
        onBatch: (records) => streamedBatches.push(records.length),
      });
      assert.equal(streamedBills.length, 1);
      assert.equal(streamedBills[0]?.id, '300');
      assert.deepEqual(streamedBatches, [1]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    const members = await fetchMemberResources();
    assert.equal(members.length, 1);
    assert.equal(members[0]?.id, '2');
    assert.equal(members[0]?.vehicleId, '36028');
  });
});
