import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { RouteErrorFallback } from '@/components/feedback/RouteErrorFallback';
import { ForbiddenState } from '@/features/permissions/components/ForbiddenState';
import { fetchMyPermissions } from '@/features/permissions/api/permission-resource.api';
import { apiClient } from '@/lib/api/client';
import {
  clearApiInterceptors,
  registerErrorInterceptor,
  registerRequestInterceptor,
  registerResponseInterceptor,
} from '@/lib/api/interceptors';
import { apiRequest } from '@/lib/api/request';
import {
  clearApiRequestContext,
  getApiRequestContext,
  resolveTenantHeaderValue,
  setApiRequestContext,
} from '@/lib/api/request-context';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { removeAccessToken, setAccessToken } from '@/features/auth/api/token-storage';
import {
  clearApiMetrics,
  getApiMetricsSummary,
  registerErrorReporter,
  reportError,
  sanitizeLogContext,
} from '@/lib/observability';
import { Role } from '@/types/auth';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

const originalGet = apiClient.get;
const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;
const originalWindow = globalThis.window;

afterEach(() => {
  apiClient.get = originalGet;
  globalThis.fetch = originalFetch;
  globalThis.localStorage = originalLocalStorage;
  globalThis.window = originalWindow;
  clearApiRequestContext();
  clearApiInterceptors();
  clearApiMetrics();
});

describe('Production Readiness: Silent Permissions, Tenant Context, Interceptors, Observability & Error Boundaries', () => {
  test('fetchMyPermissions deduplicates concurrent background calls to permissions/me', async () => {
    let callCount = 0;
    apiClient.get = async <T>(): Promise<T> => {
      callCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'Cashier',
        status: 'ACTIVE',
        branchIds: ['1'],
        allow: { BillResource: ['CREATE', 'READ'] },
        deny: {},
        requireAudit: [],
      } as T;
    };

    const user = { tenantId: 'loadboard-sthaniya', role: Role.Cashier, branchIds: ['1'] };
    const [first, second] = await Promise.all([
      fetchMyPermissions(user),
      fetchMyPermissions(user),
    ]);

    assert.equal(callCount, 1);
    assert.equal(first.status, 'ACTIVE');
    assert.equal(second.tenantId, 'loadboard-sthaniya');
  });

  test('permissions architecture runs silently without blocking spinners and exposes global context', () => {
    const guardSource = readWorkspaceFile('features', 'permissions', 'components', 'RoutePermissionGuard.tsx');
    assertNoForbiddenPatterns(
      guardSource,
      ['LoadingSpinner', 'अनुमति जाँच हुँदैछ...'],
      'RoutePermissionGuard.tsx',
    );
    assert.ok(guardSource.includes('if (isLoading) {\n    return null;'));

    const providersSource = readWorkspaceFile('provider', 'app-providers.tsx');
    assert.ok(providersSource.includes('<PermissionsProvider>'));
    assert.ok(providersSource.includes('<TenantProvider>'));

    const usePermissionsSource = readWorkspaceFile('features', 'permissions', 'hooks', 'usePermissions.ts');
    assert.ok(usePermissionsSource.includes('useContext(PermissionsContext)'));

    const authContextSource = readWorkspaceFile('contexts', 'auth-context.ts');
    assert.ok(authContextSource.includes('fetchMyPermissions'));
    assert.ok(authContextSource.includes('clearApiRequestContext()'));
    assert.ok(authContextSource.includes('resolveTenantHeaderValue'));

    const tenantContextSource = readWorkspaceFile('contexts', 'tenant-context.tsx');
    assert.ok(tenantContextSource.includes('resolveTenantHeaderValue'));
  });

  test('resolveTenantHeaderValue prioritizes sanghBranch for X-Tenant-Id and authenticatedFetch sends it', async () => {
    assert.equal(
      resolveTenantHeaderValue({
        sanghBranch: '  Loadboard sthaniya\r\n ',
        fallbackSanghBranch: 'Fallback Branch',
        tenantId: 'loadboard-sthaniya',
      }),
      'Loadboard sthaniya',
    );
    assert.equal(
      resolveTenantHeaderValue({
        sanghBranch: null,
        fallbackSanghBranch: 'Bootstrap Sangh',
        tenantId: 'loadboard-sthaniya',
      }),
      'Bootstrap Sangh',
    );
    assert.equal(
      resolveTenantHeaderValue({
        sanghBranch: null,
        fallbackSanghBranch: null,
        tenantId: 'loadboard-sthaniya',
      }),
      'loadboard-sthaniya',
    );

    let sentHeaders: Headers | undefined;
    const storage = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => storage.clear(),
      key: () => null,
      length: storage.size,
    };
    setAccessToken('tenant-jwt-token');
    setApiRequestContext({
      tenantId: resolveTenantHeaderValue({
        sanghBranch: 'Loadboard sthaniya',
        tenantId: 'loadboard-sthaniya',
      }),
      branchId: '10',
    });

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      await authenticatedFetch('/backend-api/tqms/search', { method: 'POST' });
      assert.equal(sentHeaders?.get('X-Tenant-Id'), 'Loadboard sthaniya');
      assert.equal(sentHeaders?.get('X-Branch-Id'), '10');
    } finally {
      removeAccessToken();
    }
  });

  test('authenticatedFetch injects tenant & branch headers and clears request context on 401', async () => {
    let sentHeaders: Headers | undefined;
    const storage = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => storage.clear(),
      key: () => null,
      length: storage.size,
    };
    let unauthorizedDispatched = false;
    // @ts-expect-error Minimal window stub for Node test
    globalThis.window = {
      dispatchEvent: (event: Event) => {
        if (event.type === 'auth:unauthorized') unauthorizedDispatched = true;
        return true;
      },
    };

    setAccessToken('tenant-jwt-token');
    setApiRequestContext({ tenantId: 'tenant-alpha', branchId: '7' });

    globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      await authenticatedFetch('/backend-api/reports/filter-options');
      assert.equal(sentHeaders?.get('Authorization'), 'Bearer tenant-jwt-token');
      assert.equal(sentHeaders?.get('X-Tenant-Id'), 'tenant-alpha');
      assert.equal(sentHeaders?.get('X-Branch-Id'), '7');

      globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });
      await authenticatedFetch('/backend-api/reports/filter-options');
      assert.equal(unauthorizedDispatched, true);
      assert.deepEqual(getApiRequestContext(), { tenantId: null, branchId: null });
    } finally {
      removeAccessToken();
    }
  });

  test('apiRequest coalesces concurrent GET calls, runs interceptors, and records metrics', async () => {
    let fetchCalls = 0;
    const events: string[] = [];

    const unsubReq = registerRequestInterceptor((ctx) => {
      events.push(`req:${ctx.path}`);
      return ctx;
    });
    const unsubRes = registerResponseInterceptor((ctx) => {
      events.push(`res:${ctx.method}:${ctx.response.status}`);
    });
    const unsubErr = registerErrorInterceptor((ctx) => {
      events.push(`err:${ctx.method}:${ctx.path}`);
    });

    globalThis.fetch = async () => {
      fetchCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return new Response(JSON.stringify({ branches: ['Main'] }), { status: 200 });
    };

    try {
      const [first, second] = await Promise.all([
        apiRequest<{ branches: string[] }>('reports/filter-options'),
        apiRequest<{ branches: string[] }>('reports/filter-options'),
      ]);

      assert.equal(fetchCalls, 1);
      assert.deepEqual(first, { branches: ['Main'] });
      assert.deepEqual(second, { branches: ['Main'] });

      const summary = getApiMetricsSummary();
      assert.equal(summary.totalRequests, 2);
      assert.equal(summary.deduplicatedCount, 1);
      assert.equal(summary.errorCount, 0);
      assert.ok(events.includes('res:GET:200'));

      unsubReq();
      unsubRes();
      events.length = 0;

      globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Server fault' }), { status: 500 });
      await assert.rejects(() => apiRequest('reports/income'));
      assert.deepEqual(events, ['err:GET:reports/income']);
    } finally {
      unsubReq();
      unsubRes();
      unsubErr();
    }
  });

  test('sanitizeLogContext redacts credentials and reportError dispatches sanitized context', () => {
    const sanitized = sanitizeLogContext({
      tenantId: 'tenant-1',
      password: 'secret-password',
      apiKey: 'key-123',
      nested: {
        token: 'jwt-abc',
        authorization: 'Bearer xxx',
        safeField: 'visible',
      },
    });

    assert.equal(sanitized?.tenantId, 'tenant-1');
    assert.equal(sanitized?.password, '[REDACTED]');
    assert.equal(sanitized?.apiKey, '[REDACTED]');
    assert.deepEqual(sanitized?.nested, {
      token: '[REDACTED]',
      authorization: '[REDACTED]',
      safeField: 'visible',
    });

    const reported: Array<{ message: string; context?: Record<string, unknown> }> = [];
    const unsubscribe = registerErrorReporter((error, context) => {
      reported.push({
        message: error instanceof Error ? error.message : String(error),
        context,
      });
    });

    try {
      reportError(new Error('Simulated failure'), {
        path: 'bills/create',
        token: 'raw-token',
      });
      assert.equal(reported.length, 1);
      assert.equal(reported[0]?.message, 'Simulated failure');
      assert.equal(reported[0]?.context?.path, 'bills/create');
      assert.equal(reported[0]?.context?.token, '[REDACTED]');
    } finally {
      unsubscribe();
    }
  });

  test('RouteErrorFallback renders accessible recovery UI without stack leaks across all error boundaries', () => {
    const sampleError = Object.assign(new Error('Database timeout'), { digest: 'ERR-504' });
    const html = renderComponentHtml(
      createElement(RouteErrorFallback, {
        error: sampleError,
        reset: () => {},
        backHref: '/dashboard',
      }),
    );

    assertContainsText(html, 'role="alert"');
    assertContainsText(html, 'केही प्राविधिक समस्या आयो');
    assertContainsText(html, 'Reference ID: ERR-504');
    assertContainsText(html, 'पुनः प्रयास गर्नुहोस्');
    assertExcludesText(html, 'at Object.');

    const rootBoundary = readWorkspaceFile('app', 'error.tsx');
    const dashboardBoundary = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'error.tsx');
    const platformBoundary = readWorkspaceFile('app', '(platform)', 'platform', 'error.tsx');
    assert.ok(rootBoundary.includes('RouteErrorFallback'));
    assert.ok(dashboardBoundary.includes('RouteErrorFallback'));
    assert.ok(platformBoundary.includes('RouteErrorFallback'));
  });

  test('apiRequest marks 5xx/network failures as handled for error reporting without breaking reporters', async () => {
    const reported: Array<{ message: string; context?: Record<string, unknown> }> = [];
    const unsubscribe = registerErrorReporter((error, context) => {
      reported.push({
        message: error instanceof Error ? error.message : String(error),
        context,
      });
    });

    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Bad Gateway', code: 'ECONNRESET' }), { status: 502 });
      await assert.rejects(() => apiRequest('permissions/me'));

      globalThis.fetch = async () => {
        throw new TypeError('Failed to fetch');
      };
      await assert.rejects(() => apiRequest('reports/income'));

      assert.equal(reported.length, 2);
      assert.equal(reported[0]?.context?.handled, true);
      assert.equal(reported[0]?.context?.status, 502);
      assert.equal(reported[1]?.context?.handled, true);

      const loggerSource = readWorkspaceFile('lib', 'observability', 'logger.ts');
      assert.ok(loggerSource.includes('if (context?.handled === true)'));
      assert.ok(loggerSource.includes('logger.warn(errorMessage, logPayload)'));
    } finally {
      unsubscribe();
    }
  });

  test('backend proxy retries idempotent requests once on retryable socket resets without retrying mutations', () => {
    const proxySource = readWorkspaceFile('app', 'backend-api', '[...path]', 'route.ts');
    assert.ok(proxySource.includes('RETRYABLE_PROXY_ERROR_CODES'));
    assert.ok(proxySource.includes("'ECONNRESET'"));
    assert.ok(proxySource.includes("method === 'GET' || normalized === 'HEAD'") || proxySource.includes("normalized === 'GET' || normalized === 'HEAD'"));
    assert.ok(proxySource.includes('executeAttempt(1)'));
    assert.ok(proxySource.includes(': false;'));
  });

  test('ForbiddenState renders optional retry action and PermissionsProvider configures reconnect recovery', () => {
    const htmlWithRetry = renderComponentHtml(
      createElement(ForbiddenState, {
        reason: 'अनुमति लोड गर्न सकिएन: Gateway timeout',
        onRetry: () => {},
      }),
    );
    assertContainsText(htmlWithRetry, 'पुनः प्रयास गर्नुहोस्');
    assertContainsText(htmlWithRetry, 'ड्यासबोर्डमा फर्कनुहोस्');

    const htmlWithoutRetry = renderComponentHtml(
      createElement(ForbiddenState, {
        reason: 'Access denied',
      }),
    );
    assertExcludesText(htmlWithoutRetry, 'पुनः प्रयास गर्नुहोस्');

    const guardSource = readWorkspaceFile('features', 'permissions', 'components', 'RoutePermissionGuard.tsx');
    assert.ok(guardSource.includes('onRetry={error ? () => { void refetch(); } : undefined}'));

    const permissionsCtxSource = readWorkspaceFile('contexts', 'permissions-context.tsx');
    assert.ok(permissionsCtxSource.includes('refetchOnReconnect: true'));
    assert.ok(permissionsCtxSource.includes('retryDelay'));
  });

  test('PlatformHeader and usePlatformOverview gate audit queries behind AuditTrailResource READ permission', () => {
    const headerSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformHeader.tsx');
    assert.ok(headerSource.includes("can('AuditTrailResource', 'READ')"));
    assert.ok(headerSource.includes('useAuditTrail(5, 0, canReadAudit)'));

    const overviewSource = readWorkspaceFile('features', 'platform', 'hooks', 'usePlatformOverview.ts');
    assert.ok(overviewSource.includes("can('AuditTrailResource', 'READ')"));
    assert.ok(overviewSource.includes('useAuditTrail(auditLimit, 0, canReadAudit)'));
    assert.ok(overviewSource.includes('useAuditSummary(canReadAudit)'));
    assert.ok(overviewSource.includes('auditTrailQuery.error.status === 403 || auditTrailQuery.error.status === 404'));
  });
});
