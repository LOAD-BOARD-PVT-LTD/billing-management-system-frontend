import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessPlatformControlPlane,
  mergeAvailableTenants,
  slugifyTenantId,
} from '@/features/platform/utils/platform-access';
import { onboardSanghTenant } from '@/features/platform/api/platform-tenants.api';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import { apiClient } from '@/lib/api/client';
import { apiRequest } from '@/lib/api/request';
import { clearApiRequestContext, setApiRequestContext } from '@/lib/api/request-context';
import { Role } from '@/types/auth';

function makePermissions(overrides: Partial<NormalizedPermissions> = {}): NormalizedPermissions {
  return {
    loaded: true,
    source: 'v1',
    schemaVersion: '1.0',
    status: 'ACTIVE',
    role: 'Cashier',
    tenantId: 'loadboard-sthaniya',
    branchIds: ['1'],
    allow: {},
    deny: {},
    requireAudit: [],
    ...overrides,
  };
}

describe('Platform SuperAdmin multi-tenant management', () => {
  const originalPost = apiClient.post;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    apiClient.post = originalPost;
    globalThis.fetch = originalFetch;
    clearApiRequestContext();
  });

  test('slugifyTenantId generates stable tenant slugs for ASCII and Devanagari Sangh names', () => {
    assert.equal(slugifyTenantId('Loadboard sthaniya'), 'loadboard-sthaniya');
    assert.equal(slugifyTenantId('  Narayani   Transport '), 'narayani-transport');

    const narayaniNepali = slugifyTenantId('नारायणी यातायात व्यवसायी संघ');
    const lumbiniNepali = slugifyTenantId('लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.match(narayaniNepali, /^sangh-[a-z0-9]+$/u);
    assert.match(lumbiniNepali, /^sangh-[a-z0-9]+$/u);
    assert.notEqual(narayaniNepali, lumbiniNepali);
  });

  test('mergeAvailableTenants trims, removes empties, and deduplicates case-insensitively', () => {
    const merged = mergeAvailableTenants({
      currentSanghBranch: 'नारायणी यातायात व्यवसायी संघ',
      fallbackSanghBranch: 'Loadboard sthaniya',
      sthaniyaBranches: [
        'loadboard sthaniya',
        '  लुम्बिनी ट्रक यातायात व्यवसायी संघ  ',
        '',
      ],
      extraTenants: ['One Truck Sthaniya', 'ONE TRUCK STHANIYA'],
    });

    assert.deepEqual(merged, [
      'नारायणी यातायात व्यवसायी संघ',
      'Loadboard sthaniya',
      'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
      'One Truck Sthaniya',
    ]);
  });

  test('canAccessPlatformControlPlane authorizes SuperAdmin and MANAGE policy roles while blocking regular cashiers', () => {
    assert.equal(
      canAccessPlatformControlPlane({ role: Role.SuperAdmin }, makePermissions({ loaded: false })),
      true,
    );
    assert.equal(
      canAccessPlatformControlPlane(
        { role: Role.Admin },
        makePermissions({
          role: 'Admin',
          allow: { PermissionResource: ['MANAGE'] },
        }),
      ),
      true,
    );
    assert.equal(
      canAccessPlatformControlPlane(
        { role: Role.Cashier },
        makePermissions({
          role: 'Cashier',
          allow: { BillResource: ['CREATE', 'READ'] },
        }),
      ),
      false,
    );
    assert.equal(canAccessPlatformControlPlane(null, makePermissions()), false);
  });

  test('onboardSanghTenant sends explicit X-Tenant-Id header across BillingEntityResource, BranchResource, RBAC seed, and User access endpoints', async () => {
    const postCalls: Array<{
      path: string;
      headers: Headers;
      body: Record<string, unknown>;
    }> = [];

    apiClient.post = (async <T,>(path: string, body?: unknown, init?: RequestInit) => {
      postCalls.push({
        path,
        headers: new Headers(init?.headers),
        body: (body ?? {}) as Record<string, unknown>,
      });
      if (path === 'create/BillingEntityResource') return { id: 41 } as T;
      if (path === 'create/BranchResource') return { id: 12 } as T;
      if (path === 'create/UserResource') return { id: 88 } as T;
      return { ok: true } as T;
    }) as typeof apiClient.post;

    const targetSangh = 'Lumbini Truck Sthaniya';
    const displayTitle = 'लुम्बिनी ट्रक यातायात व्यवसायी संघ';
    const result = await onboardSanghTenant({
      sanghBranch: targetSangh,
      organizationName: displayTitle,
      panNumber: '609876543',
      address: 'Butwal, Rupandehi',
      initialBranchName: 'Butwal Counter',
      initialBranchCode: '2',
      seedDefaultPolicies: true,
      adminName: 'Lumbini Admin',
      adminEmail: 'admin@lumbinitruck.com',
      adminPassword: 'ChangeMe@123',
    });

    assert.equal(result.sanghBranch, targetSangh);
    assert.equal(result.entityId, 41);
    assert.equal(result.branchId, 12);
    assert.equal(result.adminUserId, 88);
    assert.equal(postCalls.length, 5);

    for (const call of postCalls) {
      assert.equal(call.headers.get('x-tenant-id'), targetSangh);
    }

    assert.equal(postCalls[0]?.path, 'create/BillingEntityResource');
    assert.equal(postCalls[0]?.body.sanghBranch, targetSangh);
    assert.equal(
      (postCalls[0]?.body.inner_content as Record<string, unknown>).entity,
      displayTitle,
    );
    assert.equal(postCalls[1]?.path, 'create/BranchResource');
    assert.deepEqual(
      (postCalls[1]?.body.inner_content as Record<string, unknown>).billingEntityIds,
      [41],
    );
    assert.equal(postCalls[2]?.path, 'permissions/seed-defaults');
    assert.deepEqual(postCalls[2]?.body.cashierBranchIds, [12]);
    assert.equal(postCalls[3]?.path, 'create/UserResource');
    assert.equal(postCalls[4]?.path, 'access/user/88/branches');
    assert.deepEqual(postCalls[4]?.body.sthaniyaBranches, [targetSangh]);
  });

  test('apiRequest GET deduplication isolates concurrent GET requests with different explicit X-Tenant-Id headers', async () => {
    setApiRequestContext({ tenantId: 'Loadboard sthaniya', branchId: '1' });
    const seenTenants: string[] = [];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const tenant = headers.get('x-tenant-id') ?? '';
      seenTenants.push(tenant);
      await new Promise((resolve) => setTimeout(resolve, 15));
      return new Response(JSON.stringify({ tenant }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const [first, second] = await Promise.all([
      apiRequest<{ tenant: string }>('read/BranchResource/all', {
        headers: { 'X-Tenant-Id': 'Narayani Sthaniya' },
      }),
      apiRequest<{ tenant: string }>('read/BranchResource/all', {
        headers: { 'X-Tenant-Id': 'Lumbini Truck Sthaniya' },
      }),
    ]);

    assert.equal(seenTenants.length, 2);
    assert.equal(first.tenant, 'Narayani Sthaniya');
    assert.equal(second.tenant, 'Lumbini Truck Sthaniya');
  });
});
