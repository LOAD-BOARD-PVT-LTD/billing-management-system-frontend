import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessPlatformControlPlane,
  mergeAvailableTenants,
  slugifyTenantId,
} from '@/features/platform/utils/platform-access';
import {
  onboardSanghTenant,
  runTenantOnboardingPreFlight,
} from '@/features/platform/api/platform-tenants.api';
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
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.put = originalPut;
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

  test('runTenantOnboardingPreFlight checks overview, permissions catalog, SettingResource sanghCodes, and TQMS vehicle types', async () => {
    apiClient.get = (async <T,>(reqPath: string) => {
      if (reqPath === 'platform/overview') return { tenantCount: 2 } as T;
      if (reqPath === 'permissions/catalog') {
        return { resources: [{ resource: 'BillResource', actions: ['READ', 'CREATE'] }] } as T;
      }
      if (reqPath === 'read/SettingResource/all') {
        return [
          { id: 13, resource_name: 'SettingResource', inner_content: { sanghCode: 'NRB', sanghBranch: 'Loadboard sthaniya' } },
          { id: 14, resource_name: 'SettingResource', sanghCode: 'lmb', sanghBranch: 'Lumbini Sangh' },
        ] as T;
      }
      if (reqPath === 'read_all/VehicleTypes') {
        return [{ id: 1, name: 'Container 10 Wheeler 17 Ton' }, { id: 2, name: 'Bus' }] as T;
      }
      throw new Error(`Unexpected GET ${reqPath}`);
    }) as typeof apiClient.get;

    const preFlight = await runTenantOnboardingPreFlight();
    assert.equal(preFlight.platformOverview.ok, true);
    assert.equal(preFlight.platformOverview.tenantCount, 2);
    assert.deepEqual(preFlight.permissionCatalog.resources, ['BillResource']);
    assert.deepEqual(preFlight.existingSanghCodes, ['LMB', 'NRB']);
    assert.deepEqual(preFlight.tqmsVehicleTypes, ['Container 10 Wheeler 17 Ton', 'Bus']);
  });

  test('onboardSanghTenant rejects duplicate sanghCode before calling /platform/tenants/admin', async () => {
    let atomicCalled = false;
    apiClient.post = (async <T,>() => {
      atomicCalled = true;
      return {} as T;
    }) as typeof apiClient.post;

    await assert.rejects(
      () => onboardSanghTenant(
        {
          sanghBranch: 'Pokhara Sangh',
          sanghCode: 'nrb',
          organizationName: 'पोखरा यातायात व्यवसायी संघ',
          initialBranchName: 'Mukhya sakha',
          adminEmail: 'admin@pokhara.narayani.com',
          adminPassword: 'ChangeMeStrong#2083',
        },
        { preFlightSanghCodes: ['NRB'] },
      ),
      /already registered/u,
    );
    assert.equal(atomicCalled, false);
  });

  test('onboardSanghTenant executes full Postman v1 workflow from atomic gate through bootstrap verification', async () => {
    const calls: Array<{
      method: 'POST' | 'PUT' | 'FETCH';
      path: string;
      headers: Headers;
      body: Record<string, unknown>;
    }> = [];

    apiClient.post = (async <T,>(reqPath: string, body?: unknown, init?: RequestInit) => {
      const payload = (body ?? {}) as Record<string, unknown>;
      calls.push({
        method: 'POST',
        path: reqPath,
        headers: new Headers(init?.headers),
        body: payload,
      });
      if (reqPath === 'platform/tenants/admin') {
        return {
          ids: {
            adminUserId: 91,
            settingId: 31,
            billingEntityIds: [41],
            billingRuleIds: [201, 202, 203],
            permissionPolicyIds: [301, 302, 303],
          },
        } as T;
      }
      if (reqPath === 'create/BranchResource') {
        return { id: payload.code === 'ESEWA' ? 14 : 12 } as T;
      }
      if (reqPath === 'create/BillingRuleResource') {
        return { id: payload.period === 'MONTH' ? 401 : 402 } as T;
      }
      if (reqPath === 'create/SettingResource') {
        return { id: 501 } as T;
      }
      if (reqPath === 'create-batch/VehicleCategoryResource') {
        return { ids: [601] } as T;
      }
      if (reqPath === 'create/VehicleCategoryResource') {
        return { id: 601 } as T;
      }
      return { ok: true } as T;
    }) as typeof apiClient.post;

    apiClient.put = (async <T,>(reqPath: string, body?: unknown, init?: RequestInit) => {
      calls.push({
        method: 'PUT',
        path: reqPath,
        headers: new Headers(init?.headers),
        body: (body ?? {}) as Record<string, unknown>,
      });
      return { id: 31 } as T;
    }) as typeof apiClient.put;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      const parsedBody = typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};
      calls.push({
        method: 'FETCH',
        path: url,
        headers,
        body: parsedBody,
      });
      if (url.endsWith('/backend-api/auth/login')) {
        return new Response(JSON.stringify({ token: 'new-tenant-jwt-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/backend-api/bootstrap')) {
        assert.equal(headers.get('authorization'), 'Bearer new-tenant-jwt-token');
        return new Response(JSON.stringify({
          user: { name: 'Pokhara Admin', sanghBranch: 'Pokhara Sangh' },
          branches: [{ id: 12 }, { id: 14 }],
          billingEntities: [{ id: 41 }],
          settingsResolved: { sanghCode: 'PKR' },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as typeof fetch;

    const result = await onboardSanghTenant(
      {
        sanghBranch: 'Pokhara Sangh',
        sanghCode: 'pkr',
        organizationName: 'पोखरा यातायात व्यवसायी संघ',
        englishName: 'Pokhara Yatayat Sangh',
        panNumber: '601234567',
        registrationNumber: '12/083.084',
        address: 'पृथ्वीचोक, पोखरा - ९',
        contactPerson: 'Pokhara Admin',
        phoneNumber: '9800000001',
        initialBranchName: 'Mukhya sakha',
        initialBranchCode: 'PKR-01',
        adminName: 'Pokhara Admin',
        adminEmail: 'admin@pokhara.narayani.com',
        adminPassword: 'ChangeMeStrong#2083',
        fiscalYear: '2083/84',
        monthlyRuleAmount: 2000,
        renewalRuleAmount: 500,
        createEsewaBranch: true,
        seedDefaultPolicies: true,
        contactBranches: [{ name: 'पोखरा', phones: '०६१-५५५१११' }],
      },
      { preFlightSanghCodes: ['NRB'] },
    );

    assert.equal(result.sanghBranch, 'Pokhara Sangh');
    assert.equal(result.tenantSlug, 'pokhara-sangh');
    assert.equal(result.sanghCode, 'PKR');
    assert.equal(result.entityId, 41);
    assert.equal(result.settingId, 31);
    assert.equal(result.branchId, 12);
    assert.equal(result.esewaBranchId, 14);
    assert.equal(result.monthlyFeeHeadId, 201);
    assert.equal(result.renewalFeeHeadId, 202);
    assert.equal(result.insuranceFeeHeadId, 203);
    assert.equal(result.monthlyRuleId, 401);
    assert.equal(result.renewalRuleId, 402);
    assert.equal(result.adminUserId, 91);
    assert.deepEqual(result.vehicleCategoryIds, [601]);
    assert.equal(result.deploymentVerified, true);
    assert.deepEqual(result.bootstrapSummary, {
      tenantName: 'Pokhara Sangh',
      userName: 'Pokhara Admin',
      branchCount: 2,
      billingEntityCount: 1,
      hasSettings: true,
    });

    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.path}`),
      [
        'POST platform/tenants/admin',
        'POST create/BranchResource',
        'POST create/BranchResource',
        'POST create/BillingRuleResource',
        'POST create/BillingRuleResource',
        'PUT update/SettingResource/31',
        'POST create/SettingResource',
        'POST create-batch/VehicleCategoryResource',
        'FETCH /backend-api/auth/login',
        'FETCH /backend-api/bootstrap',
      ],
    );

    // Every Step 4b-4f call sends both X-Sangh-Branch and X-Tenant-Id
    for (const call of calls.slice(1, 8)) {
      assert.equal(call.headers.get('x-sangh-branch'), 'Pokhara Sangh');
      assert.equal(call.headers.get('x-tenant-id'), 'Pokhara Sangh');
    }

    const wireSettingsBody = calls[5]?.body as {
      billing?: { vat?: { billingEntityIds?: string[] }; arrears?: { monthlyPaid?: Record<string, unknown>; paidExpired?: Record<string, unknown> } };
      integrations?: { tqms?: { SanghBranch?: string } };
    };
    assert.deepEqual(wireSettingsBody.billing?.vat?.billingEntityIds, ['41']);
    assert.equal(wireSettingsBody.billing?.arrears?.monthlyPaid?.feeHeadId, '201');
    assert.equal(wireSettingsBody.billing?.arrears?.monthlyPaid?.billingRuleId, '401');
    assert.equal(wireSettingsBody.billing?.arrears?.paidExpired?.billingRuleId, '402');
    assert.equal(wireSettingsBody.integrations?.tqms?.SanghBranch, 'Pokhara Sangh');

    // Verify backend proxy forwards x-sangh-branch header
    const proxySource = fs.readFileSync(
      path.join(process.cwd(), 'app', 'backend-api', '[...path]', 'route.ts'),
      'utf8',
    );
    assert.ok(proxySource.includes("'x-sangh-branch'"));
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

  test('SuperAdmin onboarding uses the dedicated /platform/organizations/onboard SaaS journey page without a modal dialog', () => {
    const navigationSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'platform', 'model', 'navigation.ts'),
      'utf8',
    );
    const routePageSource = fs.readFileSync(
      path.join(process.cwd(), 'app', '(platform)', 'platform', 'organizations', 'onboard', 'page.tsx'),
      'utf8',
    );
    const onboardingPageSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'platform', 'components', 'TenantOnboardingPage.tsx'),
      'utf8',
    );
    const dashboardSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'platform', 'components', 'PlatformDashboard.tsx'),
      'utf8',
    );
    const directorySource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'platform', 'components', 'OrganizationDirectory.tsx'),
      'utf8',
    );

    assert.ok(navigationSource.includes("'/platform/organizations/onboard'"));
    assert.ok(routePageSource.includes('<TenantOnboardingPage'));
    assert.equal(
      fs.existsSync(path.join(process.cwd(), 'features', 'platform', 'components', 'TenantOnboardingDialog.tsx')),
      false,
    );
    assert.equal(onboardingPageSource.includes('@/components/ui/dialog'), false);
    assert.ok(onboardingPageSource.includes('role="progressbar"'));
    assert.ok(onboardingPageSource.includes('JOURNEY_STEPS'));
    assert.ok(dashboardSource.includes('/platform/organizations/onboard'));
    assert.equal(dashboardSource.includes('TenantOnboardingDialog'), false);
    assert.ok(directorySource.includes('/platform/organizations/onboard'));
    assert.equal(directorySource.includes('TenantOnboardingDialog'), false);
  });
});
