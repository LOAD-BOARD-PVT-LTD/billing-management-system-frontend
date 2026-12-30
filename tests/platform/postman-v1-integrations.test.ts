import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  fetchLodbodSanghBranches,
  normalizeLodbodSanghBranchesResponse,
} from '@/features/platform/api/lodbod-branches.api';
import {
  fetchBillLogs,
  normalizeBillLogEntry,
  rollbackBillV1,
} from '@/features/billing/api/bills-v1.api';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  BillLogsRollbackPanelContent,
  matchesBillRollbackConfirmation,
} from '@/features/audit/components/BillLogsRollbackPanel';
import { onboardSanghTenant } from '@/features/platform/api/platform-tenants.api';
import { apiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('Postman v1 Integrations (Lodbod Sangh Branches, Bill Logs/Rollback, Onboarding Step 4f & 4g)', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.put = originalPut;
    globalThis.fetch = originalFetch;
  });

  test('fetchLodbodSanghBranches calls integrations/lodbod/v1/sangh-branches and normalizes logoUrl and rule counts', async () => {
    let capturedUrl = '';
    apiClient.get = async <T>(url: string): Promise<T> => {
      capturedUrl = url;
      return {
        Data: {
          sanghBranches: [
            {
              sanghBranch: 'Lumbini Sangh',
              sanghCode: 'LMB',
              organizationName: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
              logoUrl: '/files/lumbini-logo.png',
              activeRuleCount: 4,
            },
            {
              branchName: 'Unsafe Logo Branch',
              logo_url: 'javascript:alert(1)',
              ruleCount: 1,
            },
          ],
        },
      } as T;
    };

    const branches = await fetchLodbodSanghBranches();
    assert.equal(capturedUrl, 'integrations/lodbod/v1/sangh-branches');
    assert.equal(branches.length, 2);
    assert.equal(branches[0]?.sanghBranch, 'Lumbini Sangh');
    assert.equal(branches[0]?.sanghCode, 'LMB');
    assert.equal(branches[0]?.logoUrl, '/files/lumbini-logo.png');
    assert.equal(branches[0]?.hasLogo, true);
    assert.equal(branches[0]?.activeRuleCount, 4);
    assert.equal(branches[1]?.logoUrl, '');
    assert.equal(branches[1]?.hasLogo, false);

    assert.equal(normalizeLodbodSanghBranchesResponse(['Narayani Sangh'])[0]?.sanghBranch, 'Narayani Sangh');

    const integrationsSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformIntegrationsConsole.tsx');
    assert.ok(integrationsSource.includes('fetchLodbodSanghBranches'));
    assert.ok(integrationsSource.includes('TenantLogoAvatar'));
    assertNoForbiddenPatterns(
      integrationsSource,
      ['@/components/ui/dialog', '<Dialog', 'violet-', 'indigo-', 'sticky top-0'],
      'PlatformIntegrationsConsole.tsx',
    );
  });

  test('fetchBillLogs unwraps defensive envelopes & 404 -> [], normalizeBillLogEntry preserves snapshots, and rollbackBillV1 posts reason', async () => {
    const requestedUrls: string[] = [];
    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrls.push(url);
      if (url === 'bills/logs/999') {
        throw new ApiError('Not Found', 404);
      }
      return {
        Data: {
          logs: [
            {
              id: 501,
              billId: 88,
              receiptNumber: 'MAIN-0088',
              action: 'REPAIR',
              actorName: 'SuperAdmin',
              previousTotal: 2000,
              newTotal: 2500,
              archivedBillId: 77,
              rolledBack: false,
              beforeSnapshot: { total: 2000, receiptNumber: 'MAIN-0088' },
              afterSnapshot: { total: 2500 },
              remarks: 'Fixed amount',
              createdAt: '2026-12-28T10:00:00Z',
            },
          ],
        },
      } as T;
    };

    const logs = await fetchBillLogs();
    assert.equal(requestedUrls[0], 'bills/logs');
    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.billId, '88');
    assert.equal(logs[0]?.receiptNumber, 'MAIN-0088');
    assert.equal(logs[0]?.archivedBillId, '77');
    assert.equal(logs[0]?.rolledBack, false);
    assert.deepEqual(logs[0]?.beforeSnapshot, { total: 2000, receiptNumber: 'MAIN-0088' });
    assert.deepEqual(logs[0]?.afterSnapshot, { total: 2500 });

    const notFoundLogs = await fetchBillLogs('999');
    assert.deepEqual(notFoundLogs, []);

    const fallbackReceipt = normalizeBillLogEntry({
      id: 2,
      bill_id: 90,
      before_snapshot: { receipt_number: 'MAIN-0090' },
    });
    assert.equal(fallbackReceipt.receiptNumber, 'MAIN-0090');

    let rollbackUrl = '';
    let rollbackBody: unknown;
    apiClient.post = async <T>(url: string, body?: unknown): Promise<T> => {
      rollbackUrl = url;
      rollbackBody = body;
      return { success: true } as T;
    };
    await rollbackBillV1('88', 'Undo accidental repair');
    assert.equal(rollbackUrl, 'bills/rollback/88');
    assert.deepEqual(rollbackBody, { reason: 'Undo accidental repair' });
  });

  test('BillLogsRollbackPanel enforces SuperAdmin-only rendering, exact confirmation, and platform UI invariants', () => {
    const nonSuperAdminHtml = renderComponentHtml(
      createElement(BillLogsRollbackPanelContent, { isSuperAdmin: false }),
    );
    assert.equal(nonSuperAdminHtml, '');

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const superAdminHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(BillLogsRollbackPanelContent, { isSuperAdmin: true }),
      ),
    );
    assertContainsText(superAdminHtml, 'Bill Logs');
    assertContainsText(superAdminHtml, '/api/v1/bills/logs');

    assert.equal(
      matchesBillRollbackConfirmation({ billId: '88', receiptNumber: 'MAIN-0088' }, '88'),
      true,
    );
    assert.equal(
      matchesBillRollbackConfirmation({ billId: '88', receiptNumber: 'MAIN-0088' }, 'MAIN-0088'),
      true,
    );
    assert.equal(
      matchesBillRollbackConfirmation({ billId: '88', receiptNumber: 'MAIN-0088' }, '89'),
      false,
    );

    const panelSource = readWorkspaceFile('features', 'audit', 'components', 'BillLogsRollbackPanel.tsx');
    assertNoForbiddenPatterns(
      panelSource,
      ['@/components/ui/dialog', '<Dialog', 'violet-', 'indigo-', 'sticky top-0', 'overflow-auto'],
      'BillLogsRollbackPanel.tsx',
    );
    for (const key of [
      'billsV1Keys.all',
      'receiptsKeys.all',
      'auditKeys.all',
      'dashboardKeys.all',
      'reportsKeys.all',
      'memberKeys.all',
    ]) {
      assert.ok(panelSource.includes(key), `BillLogsRollbackPanel must invalidate ${key}`);
    }

    const auditConsoleSource = readWorkspaceFile('features', 'audit', 'components', 'AuditLogsConsole.tsx');
    assert.ok(auditConsoleSource.includes('<BillLogsRollbackPanel'));
    assertContainsText(auditConsoleSource, 'isSuperAdmin');
  });

  test('onboardSanghTenant executes Step 4f batch VehicleCategoryResource (with fallback) and Step 4g uploadTenantSanghLogo', async () => {
    const postCalls: Array<{ url: string; body: unknown }> = [];
    const fetchCalls: Array<{ url: string; method?: string; body?: unknown }> = [];

    apiClient.post = (async <T>(url: string, body?: unknown) => {
      postCalls.push({ url, body });
      if (url === 'platform/tenants/admin') {
        return {
          ids: {
            adminUserId: 11,
            settingId: 21,
            billingEntityIds: [31],
            billingRuleIds: [41, 42, 43],
            permissionPolicyIds: [51],
          },
        } as T;
      }
      if (url === 'create-batch/VehicleCategoryResource') {
        return { ids: [701, 702] } as T;
      }
      return { id: 90 } as T;
    }) as typeof apiClient.post;
    apiClient.put = (async <T>() => ({ id: 21 }) as T) as typeof apiClient.put;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchCalls.push({ url, method: init?.method, body: init?.body });
      if (url.includes('/platform/tenants/logo')) {
        return new Response(
          JSON.stringify({ id: 88, storedName: 'pokhara-logo.png', url: '/files/pokhara-logo.png' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/auth/login')) {
        return new Response(JSON.stringify({ token: 'new-tenant-jwt' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ user: { name: 'Admin', sanghBranch: 'Pokhara Sangh' }, branches: [{}], billingEntities: [{}], settingsResolved: {} }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const logoFile = new File([new Uint8Array([137, 80, 78, 71])], 'pokhara.png', { type: 'image/png' });
    const result = await onboardSanghTenant(
      {
        sanghBranch: 'Pokhara Sangh',
        sanghCode: 'PKR',
        organizationName: 'पोखरा यातायात संघ',
        initialBranchName: 'Main',
        adminEmail: 'admin@pokhara.org',
        adminPassword: 'Password#2083',
        logoFile,
        vehicleCategories: [
          { categoryName: 'Heavy', vehicleTypes: ['Truck 12 chakke 21 ton'] },
          { categoryName: 'Bus', vehicleTypes: ['Bus 27 seater'] },
        ],
      },
      { preFlightSanghCodes: [] },
    );

    const batchCall = postCalls.find((call) => call.url === 'create-batch/VehicleCategoryResource');
    assert.ok(batchCall, 'Expected Step 4f to call create-batch/VehicleCategoryResource');
    assert.deepEqual(batchCall.body, [
      {
        resource_name: 'VehicleCategoryResource',
        sangh_branch: 'Pokhara Sangh',
        inner_content: {
          category: 'Heavy',
          sanghBranch: 'Pokhara Sangh',
          vehicle_types: ['Truck 12 chakke 21 ton'],
        },
      },
      {
        resource_name: 'VehicleCategoryResource',
        sangh_branch: 'Pokhara Sangh',
        inner_content: {
          category: 'Bus',
          sanghBranch: 'Pokhara Sangh',
          vehicle_types: ['Bus 27 seater'],
        },
      },
    ]);
    assert.deepEqual(result.vehicleCategoryIds, [701, 702]);

    const logoUploadCall = fetchCalls.find((call) => call.url.includes('/platform/tenants/logo'));
    assert.ok(logoUploadCall, 'Expected Step 4g to call /platform/tenants/logo');
    assert.ok(logoUploadCall.body instanceof FormData);
    assert.equal(logoUploadCall.body.get('sanghBranch'), 'Pokhara Sangh');
    assert.equal(result.uploadedLogoUrl, '/files/pokhara-logo.png');

    // Verify 404 fallback on create-batch/VehicleCategoryResource
    const fallbackPostUrls: string[] = [];
    apiClient.post = (async <T>(url: string) => {
      fallbackPostUrls.push(url);
      if (url === 'platform/tenants/admin') {
        return {
          ids: { adminUserId: 11, settingId: 21, billingEntityIds: [31], billingRuleIds: [41, 42, 43], permissionPolicyIds: [] },
        } as T;
      }
      if (url === 'create-batch/VehicleCategoryResource') {
        throw new ApiError('Not Found', 404);
      }
      return { id: 805 } as T;
    }) as typeof apiClient.post;

    const fallbackResult = await onboardSanghTenant(
      {
        sanghBranch: 'Fallback Sangh',
        sanghCode: 'FBK',
        organizationName: 'Fallback Sangh',
        initialBranchName: 'Main',
        adminEmail: 'admin@fallback.org',
        adminPassword: 'Password#2083',
        vehicleCategories: [{ categoryName: 'Heavy', vehicleTypes: ['Truck'] }],
      },
      { preFlightSanghCodes: [] },
    );
    assert.ok(fallbackPostUrls.includes('create-batch/VehicleCategoryResource'));
    assert.ok(fallbackPostUrls.includes('create/VehicleCategoryResource'));
    assert.deepEqual(fallbackResult.vehicleCategoryIds, [805]);

    const onboardingSource = readWorkspaceFile('features', 'platform', 'components', 'TenantOnboardingPage.tsx');
    assert.ok(onboardingSource.includes('logoFile'));
    assert.ok(onboardingSource.includes('uploadFile'));
  });
});
