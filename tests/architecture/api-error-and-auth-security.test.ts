import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { canAccessDashboardPath } from '@/components/common/layout/navigation/sidebar-config';
import {
  currentUserRequest,
  loginRequest,
  logoutRequest,
  normalizeRole,
  parseUserFromAccessToken,
} from '@/features/auth/api/auth-client';
import {
  getAccessToken,
  getStoredSanghBranch,
  removeAccessToken,
  setAccessToken,
} from '@/features/auth/api/token-storage';
import {
  ApiError,
  isApiError,
  isForbiddenError,
  isNotFoundError,
  isUnauthorizedError,
} from '@/lib/api/errors';
import { buildPublicResponseHeaders } from '@/lib/api/public-file-proxy';
import { shouldRetryQuery } from '@/lib/query/query-client';
import { resolvePublicFileUrl } from '@/shared/files/utils/file-url';
import { Role } from '@/types/auth';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function encodeJwtPayload(claims: Record<string, unknown>): string {
  const json = JSON.stringify(claims);
  const base64Url = Buffer.from(json, 'utf8')
    .toString('base64')
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/u, '');
  return `header.${base64Url}.signature`;
}

describe('Phase 1: Core API Errors, Auth Security & Public File Proxy', () => {
  it('detects typed ApiError status helpers cleanly', () => {
    const notFound = new ApiError('Request failed (404)', 404, 'Not found', 'RESOURCE_NOT_FOUND');
    const unauthorized = new ApiError('Request failed (401)', 401);
    const forbidden = new ApiError('Request failed (403)', 403);

    assert.equal(isApiError(notFound), true);
    assert.equal(isNotFoundError(notFound), true);
    assert.equal(isUnauthorizedError(unauthorized), true);
    assert.equal(isForbiddenError(forbidden), true);
    assert.equal(isNotFoundError(new Error('Request failed (404): No resources found')), true);
  });

  it('skips React Query retries for 4xx client errors and retries transient 5xx once', () => {
    assert.equal(shouldRetryQuery(0, new ApiError('Unauthorized', 401)), false);
    assert.equal(shouldRetryQuery(0, new ApiError('Forbidden', 403)), false);
    assert.equal(shouldRetryQuery(0, new ApiError('Not Found', 404)), false);
    assert.equal(shouldRetryQuery(0, new ApiError('Server Error', 503)), true);
    assert.equal(shouldRetryQuery(1, new ApiError('Server Error', 503)), false);
  });

  it('decodes UTF-8 JWT claims, extracts tenant/branch metadata, and supports Cashier & custom roles', () => {
    assert.equal(normalizeRole('cashier'), Role.Cashier);
    assert.equal(normalizeRole('BranchManager'), 'BranchManager');

    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = encodeJwtPayload({
      sub: '42',
      email: 'cashier@narayani.test',
      name: 'राम बहादुर',
      role: 'Cashier',
      tenantId: 'loadboard-sthaniya',
      branchId: 1,
      branchIds: [1, 2],
      branchName: 'मुख्य शाखा',
      exp: futureExp,
    });

    const user = parseUserFromAccessToken(token);
    assert.deepEqual(user, {
      id: 'cashier@narayani.test',
      userId: '42',
      name: 'राम बहादुर',
      email: 'cashier@narayani.test',
      role: Role.Cashier,
      tenantId: 'loadboard-sthaniya',
      branchId: '1',
      branchIds: ['1', '2'],
      branchName: 'मुख्य शाखा',
    });

    const expiredToken = encodeJwtPayload({
      email: 'cashier@narayani.test',
      role: 'Cashier',
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    assert.equal(parseUserFromAccessToken(expiredToken), null);
  });

  it('extracts sanghBranch from JWT claims and persists login response sanghBranch across reloads', async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    for (const claimKey of ['sanghBranch', 'SanghBranch', 'sangh_branch'] as const) {
      const token = encodeJwtPayload({
        sub: 'admin@narayanisangh.com',
        user_id: 3,
        email: 'admin@narayanisangh.com',
        role: 'Admin',
        tenant_id: 'loadboard-sthaniya',
        [claimKey]: 'Loadboard sthaniya',
        exp: futureExp,
      });
      const parsed = parseUserFromAccessToken(token);
      assert.equal(parsed?.tenantId, 'loadboard-sthaniya');
      assert.equal(parsed?.sanghBranch, 'Loadboard sthaniya');
    }

    const originalFetch = globalThis.fetch;
    const originalLocalStorage = globalThis.localStorage;
    const originalWindow = globalThis.window;
    const storage = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => storage.clear(),
      key: () => null,
      length: storage.size,
    };
    // @ts-expect-error Minimal window stub for Node test
    globalThis.window = { dispatchEvent: () => true };

    const jwtWithoutSanghBranch = encodeJwtPayload({
      sub: 'admin@narayanisangh.com',
      user_id: 3,
      role: 'Admin',
      tenant_id: 'loadboard-sthaniya',
      exp: futureExp,
    });

    globalThis.fetch = async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/backend-api/auth/login')) {
        return new Response(
          JSON.stringify({
            id: 3,
            name: 'System Administrator',
            email: 'admin@narayanisangh.com',
            role: 'Admin',
            token: jwtWithoutSanghBranch,
            tenant_id: 'loadboard-sthaniya',
            sanghBranch: 'Loadboard sthaniya',
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 200 });
    };

    try {
      const loginResult = await loginRequest({
        email: 'admin@narayanisangh.com',
        password: 'secret',
      });
      assert.equal(loginResult.user.tenantId, 'loadboard-sthaniya');
      assert.equal(loginResult.user.sanghBranch, 'Loadboard sthaniya');
      assert.equal(getStoredSanghBranch(), 'Loadboard sthaniya');

      const reloadedUser = await currentUserRequest();
      assert.equal(reloadedUser?.tenantId, 'loadboard-sthaniya');
      assert.equal(reloadedUser?.sanghBranch, 'Loadboard sthaniya');

      await logoutRequest();
      assert.equal(getAccessToken(), null);
      assert.equal(getStoredSanghBranch(), null);
    } finally {
      removeAccessToken();
      globalThis.fetch = originalFetch;
      globalThis.localStorage = originalLocalStorage;
      globalThis.window = originalWindow;
    }
  });

  it('calls backend auth/logout endpoint and clears token even if logout request fails', async () => {
    const originalFetch = globalThis.fetch;
    const originalLocalStorage = globalThis.localStorage;
    const originalWindow = globalThis.window;

    const storage = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => storage.clear(),
      key: () => null,
      length: storage.size,
    };
    // @ts-expect-error Minimal window stub for Node test
    globalThis.window = { dispatchEvent: () => true };

    const calledUrls: string[] = [];
    setAccessToken('active-jwt-token');
    globalThis.fetch = async (input: RequestInfo | URL) => {
      calledUrls.push(String(input));
      return new Response(null, { status: 200 });
    };

    try {
      await logoutRequest();
      assert.ok(calledUrls.some((url) => url.endsWith('/backend-api/auth/logout')));
      assert.equal(getAccessToken(), null);

      setAccessToken('active-jwt-token-2');
      globalThis.fetch = async () => {
        throw new Error('Network down');
      };
      await logoutRequest();
      assert.equal(getAccessToken(), null);
    } finally {
      removeAccessToken();
      globalThis.fetch = originalFetch;
      globalThis.localStorage = originalLocalStorage;
      globalThis.window = originalWindow;
    }
  });

  it('enforces nosniff, CSP sandbox, and attachment disposition for scriptable public files', () => {
    const svgHeaders = buildPublicResponseHeaders({ 'content-type': 'image/svg+xml' });
    assert.equal(svgHeaders.get('x-content-type-options'), 'nosniff');
    assert.equal(svgHeaders.get('content-disposition'), 'attachment');
    assert.equal(svgHeaders.get('content-security-policy'), "sandbox; default-src 'none'");

    const htmlHeaders = buildPublicResponseHeaders({ 'content-type': 'text/html; charset=utf-8' });
    assert.equal(htmlHeaders.get('content-disposition'), 'attachment');
    assert.equal(htmlHeaders.get('content-security-policy'), "sandbox; default-src 'none'");

    const pdfHeaders = buildPublicResponseHeaders({ 'content-type': 'application/pdf' });
    assert.equal(pdfHeaders.get('x-content-type-options'), 'nosniff');
    assert.equal(pdfHeaders.get('content-disposition'), 'inline');
  });

  it('rejects protocol-relative and dangerous URI schemes in resolvePublicFileUrl', () => {
    assert.equal(resolvePublicFileUrl('//evil.example/payload.svg'), '');
    assert.equal(resolvePublicFileUrl('javascript:alert(1)'), '');
    assert.equal(
      resolvePublicFileUrl({ url: 'javascript:alert(1)', storedName: 'safe.png' }),
      '/files/safe.png',
    );
  });

  it('blocks /dashboard/notifications from non-admins and guards PlatformShell routes', () => {
    assert.equal(canAccessDashboardPath('/dashboard/notifications', false), false);
    assert.equal(canAccessDashboardPath('/dashboard/notifications', true), true);

    const platformShell = readWorkspaceFile('features', 'platform', 'components', 'PlatformShell.tsx');
    assert.ok(platformShell.includes('useAuth('), 'PlatformShell should verify authentication');
    assert.ok(platformShell.includes('RoutePermissionGuard'), 'PlatformShell should enforce RoutePermissionGuard');
  });
});
