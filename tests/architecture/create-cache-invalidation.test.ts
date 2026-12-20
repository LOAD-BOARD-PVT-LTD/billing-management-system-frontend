import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { clearApiInterceptors } from '@/lib/api/interceptors';
import { apiRequest, clearInFlightGetRequests, isResourceCreateRequest } from '@/lib/api/request';
import {
  invalidateAllFrontendCachesLazily,
  registerCreateCacheInvalidation,
} from '@/lib/query/create-cache-invalidation';
import { createQueryClient } from '@/lib/query/query-client';
import {
  administrationKeys,
  dashboardKeys,
  receiptsKeys,
  reportsKeys,
  vehicleResourceKeys,
} from '@/lib/query/query-keys';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function listSourceFilesUnder(relativeDir: string): string[] {
  const root = join(process.cwd(), relativeDir);
  const results: string[] = [];
  const walk = (dir: string, relPrefix: string) => {
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const relPath = relPrefix ? `${relPrefix}/${entry}` : entry;
      const stats = statSync(fullPath);
      if (stats.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
        results.push(relPath);
      }
    }
  };
  walk(root, relativeDir);
  return results;
}

const originalFetch = globalThis.fetch;

describe('Centralized lazy cache invalidation on resource create', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearApiInterceptors();
    clearInFlightGetRequests();
  });

  it('identifies resource creation POST requests accurately while ignoring non-create POSTs and reads', () => {
    assert.equal(isResourceCreateRequest('POST', 'create/BillResource'), true);
    assert.equal(isResourceCreateRequest('post', '/create/BranchResource'), true);
    assert.equal(isResourceCreateRequest('POST', 'create/UserResource?tenant=main'), true);
    assert.equal(isResourceCreateRequest('POST', 'create/CustomResource'), true);
    assert.equal(isResourceCreateRequest('POST', 'bills/create'), true);
    assert.equal(isResourceCreateRequest('POST', 'permissions'), true);
    assert.equal(isResourceCreateRequest('POST', 'access/permission'), true);
    assert.equal(isResourceCreateRequest('POST', 'vehicles/history'), true);
    assert.equal(isResourceCreateRequest('POST', 'access/branches/user/5'), true);

    assert.equal(isResourceCreateRequest('GET', 'create/BillResource'), false);
    assert.equal(isResourceCreateRequest('PUT', 'update/BillResource/1'), false);
    assert.equal(isResourceCreateRequest('DELETE', 'delete/BillResource/1'), false);
    assert.equal(isResourceCreateRequest('POST', 'auth/login'), false);
    assert.equal(isResourceCreateRequest('POST', 'auth/logout'), false);
    assert.equal(isResourceCreateRequest('POST', 'reports/mahasang'), false);
    assert.equal(isResourceCreateRequest('POST', 'tqms/vehicle_search'), false);
    assert.equal(isResourceCreateRequest('POST', 'permissions/check'), false);
    assert.equal(isResourceCreateRequest('POST', 'settings/calculate-vat'), false);
    assert.equal(isResourceCreateRequest('POST', 'sms/send'), false);
  });

  it('invalidates every cached query lazily on successful create without triggering eager refetches', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 10 * 60 * 1000,
          gcTime: Infinity,
        },
      },
    });
    const unsubscribe = registerCreateCacheInvalidation(queryClient);

    const fetchCounts = {
      branches: 0,
      receipts: 0,
      dashboard: 0,
      incomeReport: 0,
      vehicles: 0,
    };

    const cachedEntries: Array<{
      name: keyof typeof fetchCounts;
      queryKey: readonly unknown[];
      queryFn: () => Promise<unknown>;
    }> = [
      {
        name: 'branches' as const,
        queryKey: administrationKeys.branches(),
        queryFn: async () => {
          fetchCounts.branches += 1;
          return [{ id: '1', name: `Branch v${fetchCounts.branches}` }];
        },
      },
      {
        name: 'receipts' as const,
        queryKey: receiptsKeys.lists(),
        queryFn: async () => {
          fetchCounts.receipts += 1;
          return [{ id: 'r1', count: fetchCounts.receipts }];
        },
      },
      {
        name: 'dashboard' as const,
        queryKey: dashboardKeys.statistics('2083/84'),
        queryFn: async () => {
          fetchCounts.dashboard += 1;
          return { total: fetchCounts.dashboard };
        },
      },
      {
        name: 'incomeReport' as const,
        queryKey: reportsKeys.income({ fiscalYear: '2083/84' }),
        queryFn: async () => {
          fetchCounts.incomeReport += 1;
          return [{ amount: fetchCounts.incomeReport }];
        },
      },
      {
        name: 'vehicles' as const,
        queryKey: vehicleResourceKeys.list(),
        queryFn: async () => {
          fetchCounts.vehicles += 1;
          return [{ id: 'v1', version: fetchCounts.vehicles }];
        },
      },
    ];

    for (const entry of cachedEntries) {
      await queryClient.fetchQuery({
        queryKey: entry.queryKey,
        queryFn: entry.queryFn,
        staleTime: 10 * 60 * 1000,
      });
    }

    // Confirm all queries start fresh (not invalidated, not stale).
    for (const entry of cachedEntries) {
      const state = queryClient.getQueryState(entry.queryKey);
      assert.equal(state?.isInvalidated, false);
      assert.equal(queryClient.getQueryCache().find({ queryKey: entry.queryKey })?.isStale(), false);
    }

    // Failed create (400) must NOT invalidate cached entries.
    globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Validation failed' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(() => apiRequest('create/BranchResource', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '' }),
    }));

    for (const entry of cachedEntries) {
      const state = queryClient.getQueryState(entry.queryKey);
      assert.equal(state?.isInvalidated, false, `${entry.name} should stay fresh on failed create`);
    }

    // Non-create POST (e.g. report query or VAT calculator) must NOT invalidate cached entries.
    globalThis.fetch = async () => new Response(JSON.stringify({ rows: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await apiRequest('reports/mahasang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fiscalYear: '2083/84' }),
    });

    for (const entry of cachedEntries) {
      const state = queryClient.getQueryState(entry.queryKey);
      assert.equal(state?.isInvalidated, false, `${entry.name} should stay fresh on non-create POST`);
    }

    // Successful create (201) invalidates EVERY cached query lazily (zero eager refetches).
    globalThis.fetch = async () => new Response(JSON.stringify({ id: '99' }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
    await apiRequest('create/BranchResource', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Pokhara' }),
    });
    await Promise.resolve();

    assert.deepEqual(fetchCounts, {
      branches: 1,
      receipts: 1,
      dashboard: 1,
      incomeReport: 1,
      vehicles: 1,
    });

    for (const entry of cachedEntries) {
      const query = queryClient.getQueryCache().find({ queryKey: entry.queryKey });
      assert.equal(query?.state.isInvalidated, true, `${entry.name} should be invalidated after create`);
      assert.equal(query?.isStale(), true, `${entry.name} should be stale after create`);
    }

    // Lazy load: accessing `branches` refetches fresh data; untouched queries remain un-fetched.
    const freshBranches = await queryClient.fetchQuery({
      queryKey: cachedEntries[0].queryKey,
      queryFn: cachedEntries[0].queryFn,
      staleTime: 10 * 60 * 1000,
    });
    assert.deepEqual(freshBranches, [{ id: '1', name: 'Branch v2' }]);
    assert.deepEqual(fetchCounts, {
      branches: 2,
      receipts: 1,
      dashboard: 1,
      incomeReport: 1,
      vehicles: 1,
    });

    // Unsubscribing stops invalidating on subsequent creates.
    unsubscribe();
    await queryClient.fetchQuery<unknown>({
      queryKey: cachedEntries[1].queryKey,
      queryFn: cachedEntries[1].queryFn,
      staleTime: 10 * 60 * 1000,
    });
    assert.equal(queryClient.getQueryState(cachedEntries[1].queryKey)?.isInvalidated, false);
    await apiRequest('create/UserResource', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com' }),
    });
    await Promise.resolve();
    assert.equal(queryClient.getQueryState(cachedEntries[1].queryKey)?.isInvalidated, false);

    // Direct helper call also performs lazy invalidation cleanly.
    await invalidateAllFrontendCachesLazily(queryClient);
    assert.equal(queryClient.getQueryState(cachedEntries[1].queryKey)?.isInvalidated, true);
    queryClient.clear();
  });

  it('registers create cache invalidation in root Providers', () => {
    const providersSource = readWorkspaceFile('provider', 'app-providers.tsx');
    assert.ok(providersSource.includes('registerCreateCacheInvalidation(queryClient)'));
  });

  it('sends cache: no-store by default in authenticatedFetch while respecting explicit cache overrides', async () => {
    const recordedCacheModes: Array<RequestCache | undefined> = [];
    globalThis.fetch = async (_input, init) => {
      recordedCacheModes.push(init?.cache);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await authenticatedFetch('/backend-api/read/BillingRuleResource/all');
    await authenticatedFetch('/backend-api/read/BillingRuleResource/all', { cache: 'reload' });

    assert.deepEqual(recordedCacheModes, ['no-store', 'reload']);
  });

  it('uses ETag-friendly private revalidation in backend-api proxy headers while disabling streaming cache', () => {
    const proxySource = readWorkspaceFile('app', 'backend-api', '[...path]', 'route.ts');
    assert.ok(proxySource.includes("export const dynamic = 'force-dynamic';"));
    assert.ok(proxySource.includes("headers.set('cache-control', 'no-store, no-cache, must-revalidate')"));
    assert.ok(proxySource.includes("headers.set('cache-control', 'private, no-cache')"));
    assert.ok(proxySource.includes("headers.set('pragma', 'no-cache')"));
    assert.ok(proxySource.includes("pathSegments[0] !== 'public'"));
  });

  it('configures QueryClient defaults to staleTime 15s, refetchOnMount true, and gcTime 5m in browser', () => {
    const ssrQueryClient = createQueryClient();
    const ssrDefaults = ssrQueryClient.getDefaultOptions().queries;
    assert.equal(ssrDefaults?.staleTime, 15_000);
    assert.equal(ssrDefaults?.gcTime, Infinity);
    assert.equal(ssrDefaults?.refetchOnMount, true);
    ssrQueryClient.clear();

    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      value: {} as Window & typeof globalThis,
      configurable: true,
    });
    try {
      const browserQueryClient = createQueryClient();
      const browserDefaults = browserQueryClient.getDefaultOptions().queries;
      assert.equal(browserDefaults?.staleTime, 15_000);
      assert.equal(browserDefaults?.gcTime, 5 * 60_000);
      assert.equal(browserDefaults?.refetchOnMount, true);
      browserQueryClient.clear();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
      });
    }
  });

  it('keeps bounded staleTime/gcTime across frontend source roots', () => {
    const roots = ['app', 'components', 'contexts', 'features', 'hooks', 'lib', 'provider'] as const;
    const files = roots.flatMap((dir) => listSourceFilesUnder(dir));
    for (const file of files) {
      const content = readWorkspaceFile(file);
      assert.equal(
        /\bstaleTime:(?![ \t]*(?:0|15_000|60_000)(?:\b|[,}]))/u.test(content),
        false,
        `Unexpected staleTime in ${file}`,
      );
      assert.equal(
        /\bgcTime:\s*/u.test(content) && !content.includes("typeof window === 'undefined' ? Infinity : 5 * 60_000"),
        false,
        `Unexpected gcTime in ${file}`,
      );
      assert.equal(
        /refetchOnMount:\s*false/u.test(content),
        false,
        `Unexpected refetchOnMount: false in ${file}`,
      );
      assert.equal(
        /cache:\s*['"]no-cache['"]/u.test(content),
        false,
        `Unexpected cache: 'no-cache' in ${file}`,
      );
    }
  });

  it('clears inFlightGetRequests across non-GET mutations including PUT, PATCH, DELETE, and POST', async () => {
    const mutationMethods = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;
    for (const method of mutationMethods) {
      let getCallCount = 0;
      let releaseFirstGet!: () => void;
      const firstGetGate = new Promise<void>((resolve) => {
        releaseFirstGet = resolve;
      });

      globalThis.fetch = async (_input, init) => {
        const requestMethod = (init?.method ?? 'GET').toUpperCase();
        if (requestMethod === 'GET') {
          getCallCount += 1;
          const currentCall = getCallCount;
          if (currentCall === 1) {
            await firstGetGate;
          }
          return new Response(JSON.stringify({ call: currentCall }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const firstGetPromise = apiRequest<{ call: number }>('read/BranchResource/all');
      await new Promise((resolve) => setTimeout(resolve, 10));

      await apiRequest('update/BranchResource/1', {
        method,
        body: JSON.stringify({ name: 'Updated' }),
      });

      const postMutationGet = await apiRequest<{ call: number }>('read/BranchResource/all');
      assert.equal(postMutationGet.call, 2, `${method} mutation must clear in-flight GET cache`);

      releaseFirstGet();
      const firstGetResult = await firstGetPromise;
      assert.equal(firstGetResult.call, 1);
    }
  });
});
