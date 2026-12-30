import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { resolveActiveBranchId } from '@/contexts/tenant-context';
import { loginRequest, logoutRequest } from '@/features/auth/api/auth-client';
import { getAccessToken, getStoredSanghBranch } from '@/features/auth/api/token-storage';
import {
  ACTIVE_BRANCH_STORAGE_PREFIX,
  ACTIVE_SANGH_STORAGE_KEY,
  KNOWN_SANGH_STORAGE_KEY,
  RECONCILED_SNAPSHOT_STORAGE_KEY,
  branchStorageKey,
  clearStoredTenantSelections,
  readStoredBranchId,
  subscribeBranchSelection,
  subscribeSanghSelection,
  writeStoredBranchId,
  writeStoredKnownTenant,
  writeStoredSanghBranch,
} from '@/lib/tenant/tenant-storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createFakeJwt(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${header}.${payload}.signature`;
}

function setupBrowserStorageEnv() {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;

  const localStorageMock = createMemoryStorage();
  const sessionStorageMock = createMemoryStorage();

  globalThis.localStorage = localStorageMock;
  // @ts-expect-error Minimal window mock for Node test environment
  globalThis.window = {
    sessionStorage: sessionStorageMock,
    localStorage: localStorageMock,
    dispatchEvent: () => true,
  };

  return {
    localStorageMock,
    sessionStorageMock,
    restore: () => {
      globalThis.window = originalWindow;
      globalThis.localStorage = originalLocalStorage;
      globalThis.fetch = originalFetch;
    },
  };
}

describe('Tenant session isolation and logout cleanup', () => {
  let restoreEnv: (() => void) | null = null;

  afterEach(() => {
    restoreEnv?.();
    restoreEnv = null;
  });

  it('scopes branch storage keys by tenantId and userId and ignores/removes legacy unscoped keys', () => {
    const env = setupBrowserStorageEnv();
    restoreEnv = env.restore;

    const adminKey = branchStorageKey('loadboard-sthaniya', 'admin@narayanisangh.com');
    const userKey = branchStorageKey('loadboard-sthaniya', 'user1@narayanisangh.com');
    assert.notEqual(adminKey, userKey);
    assert.equal(adminKey, `${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya:admin@narayanisangh.com`);
    assert.equal(userKey, `${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya:user1@narayanisangh.com`);

    // Legacy unscoped key should not be read by any user.
    env.sessionStorageMock.setItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya`, '1');
    assert.equal(readStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com'), null);

    // Writing admin branch keeps it isolated from user and cleans up legacy unscoped key.
    writeStoredBranchId('loadboard-sthaniya', 'admin@narayanisangh.com', '1');
    assert.equal(env.sessionStorageMock.getItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya`), null);
    assert.equal(readStoredBranchId('loadboard-sthaniya', 'admin@narayanisangh.com'), '1');
    assert.equal(readStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com'), null);

    // Writing user branch stores only under user's key.
    writeStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com', '4');
    assert.equal(readStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com'), '4');
    assert.equal(readStoredBranchId('loadboard-sthaniya', 'admin@narayanisangh.com'), '1');
  });

  it('clearStoredTenantSelections removes all active_branch:*, sangh, and reconciliation snapshot keys and notifies subscribers', () => {
    const env = setupBrowserStorageEnv();
    restoreEnv = env.restore;

    let branchNotifications = 0;
    let sanghNotifications = 0;
    const unsubBranch = subscribeBranchSelection(() => { branchNotifications += 1; });
    const unsubSangh = subscribeSanghSelection(() => { sanghNotifications += 1; });

    try {
      writeStoredBranchId('loadboard-sthaniya', 'admin@narayanisangh.com', '1');
      writeStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com', '2');
      env.sessionStorageMock.setItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}legacy-tenant`, '99');
      writeStoredSanghBranch('Loadboard sthaniya');
      writeStoredKnownTenant('Loadboard sthaniya');
      env.sessionStorageMock.setItem(RECONCILED_SNAPSHOT_STORAGE_KEY, '{"cache:1":{}}');
      env.sessionStorageMock.setItem('unrelated-ui-key', 'keep-me');

      branchNotifications = 0;
      sanghNotifications = 0;
      clearStoredTenantSelections();

      assert.equal(env.sessionStorageMock.getItem(ACTIVE_SANGH_STORAGE_KEY), null);
      assert.equal(env.sessionStorageMock.getItem(KNOWN_SANGH_STORAGE_KEY), null);
      assert.equal(env.sessionStorageMock.getItem(RECONCILED_SNAPSHOT_STORAGE_KEY), null);
      assert.equal(env.sessionStorageMock.getItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}legacy-tenant`), null);
      assert.equal(readStoredBranchId('loadboard-sthaniya', 'admin@narayanisangh.com'), null);
      assert.equal(readStoredBranchId('loadboard-sthaniya', 'user1@narayanisangh.com'), null);
      assert.equal(env.sessionStorageMock.getItem('unrelated-ui-key'), 'keep-me');
      assert.equal(branchNotifications, 1);
      assert.equal(sanghNotifications, 1);
    } finally {
      unsubBranch();
      unsubSangh();
    }
  });

  it('prevents Admin session leakage across User -> Logout -> Admin -> Logout -> User in the same browser', async () => {
    const env = setupBrowserStorageEnv();
    restoreEnv = env.restore;

    const nowSec = Math.floor(Date.now() / 1000);
    const userToken = createFakeJwt({
      sub: 'user@narayanisangh.com',
      email: 'user@narayanisangh.com',
      role: 'User',
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      branchId: '2',
      exp: nowSec + 3600,
    });
    const adminToken = createFakeJwt({
      sub: 'admin@narayanisangh.com',
      email: 'admin@narayanisangh.com',
      role: 'Admin',
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      branchId: '1',
      exp: nowSec + 3600,
    });

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/backend-api/auth/login')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string };
        const isAdmin = body.email === 'admin@narayanisangh.com';
        return new Response(
          JSON.stringify({
            email: isAdmin ? 'admin@narayanisangh.com' : 'user@narayanisangh.com',
            role: isAdmin ? 'Admin' : 'User',
            token: isAdmin ? adminToken : userToken,
            tenantId: 'loadboard-sthaniya',
            sanghBranch: 'Loadboard sthaniya',
            branchId: isAdmin ? '1' : '2',
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 200 });
    };

    // 1. User logs in and records active branch 2
    const firstUserLogin = await loginRequest({ email: 'user@narayanisangh.com', password: 'pw' });
    assert.equal(firstUserLogin.user.branchId, '2');
    writeStoredBranchId('loadboard-sthaniya', firstUserLogin.user.id, '2');

    // 2. User logs out -> sessionStorage & tokens cleared
    await logoutRequest();
    assert.equal(getAccessToken(), null);
    assert.equal(getStoredSanghBranch(), null);
    assert.equal(readStoredBranchId('loadboard-sthaniya', firstUserLogin.user.id), null);

    // 3. Admin logs in and records branch 1 (plus legacy key simulation)
    const adminLogin = await loginRequest({ email: 'admin@narayanisangh.com', password: 'pw' });
    assert.equal(adminLogin.user.branchId, '1');
    writeStoredBranchId('loadboard-sthaniya', adminLogin.user.id, '1');
    env.sessionStorageMock.setItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya`, '1');

    // 4. Admin logs out -> all admin active_branch keys are wiped
    await logoutRequest();
    assert.equal(getAccessToken(), null);
    assert.equal(getStoredSanghBranch(), null);
    assert.equal(readStoredBranchId('loadboard-sthaniya', adminLogin.user.id), null);
    assert.equal(env.sessionStorageMock.getItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}loadboard-sthaniya`), null);

    // 5. Same User logs back in -> no admin branch survives; resolves strictly to user branch '2'
    const secondUserLogin = await loginRequest({ email: 'user@narayanisangh.com', password: 'pw' });
    assert.equal(secondUserLogin.user.branchId, '2');
    assert.equal(readStoredBranchId('loadboard-sthaniya', adminLogin.user.id), null);
    const resolvedBranchId = resolveActiveBranchId({
      isAuthenticated: true,
      allowedBranches: [{ id: '1' }, { id: '2' }],
      storedBranchId: readStoredBranchId('loadboard-sthaniya', secondUserLogin.user.id),
      bootstrapUserBranchId: '2',
      userBranchId: secondUserLogin.user.branchId ?? null,
      canSelectAllBranches: false,
    });
    assert.equal(resolvedBranchId, '2');
  });

  it('resolveActiveBranchId prioritizes assigned branch for standard users while allowing multi-branch selection for admins', () => {
    const allowedBranches = [{ id: '1' }, { id: '2' }, { id: '3' }];

    // Assigned standard user with stale storedBranchId '1' must resolve to assigned branch '2'
    assert.equal(
      resolveActiveBranchId({
        isAuthenticated: true,
        allowedBranches,
        storedBranchId: '1',
        bootstrapUserBranchId: '2',
        userBranchId: '2',
        canSelectAllBranches: false,
      }),
      '2',
    );

    // Multi-branch admin respects their own stored branch selection
    assert.equal(
      resolveActiveBranchId({
        isAuthenticated: true,
        allowedBranches,
        storedBranchId: '3',
        bootstrapUserBranchId: '1',
        userBranchId: '1',
        canSelectAllBranches: true,
      }),
      '3',
    );

    // Unauthenticated always resolves to null
    assert.equal(
      resolveActiveBranchId({
        isAuthenticated: false,
        allowedBranches,
        storedBranchId: '3',
        bootstrapUserBranchId: '2',
        userBranchId: '2',
        canSelectAllBranches: true,
      }),
      null,
    );
  });

  it('loginRequest prioritizes effectivePermissions over legacy permissionResource', async () => {
    const env = setupBrowserStorageEnv();
    restoreEnv = env.restore;

    const nowSec = Math.floor(Date.now() / 1000);
    const adminToken = createFakeJwt({
      sub: 'admin@lumbinisangh.com',
      email: 'admin@lumbinisangh.com',
      role: 'Admin',
      tenantId: 'lumbini-truck-yatayat-byawasayi-sangh',
      sanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh',
      branchId: '1',
      exp: nowSec + 3600,
    });
    const effectivePermissions = {
      schemaVersion: '1.0',
      scopeType: 'EFFECTIVE',
      tenantId: 'lumbini-truck-yatayat-byawasayi-sangh',
      userId: '7',
      role: 'Admin',
      status: 'ACTIVE',
      assignedBranchId: '1',
      branchScope: 'ALL_BRANCHES',
      branchIds: ['*'],
      allow: { BillResource: ['CREATE', 'READ'] },
      deny: { BillResource: ['DELETE', 'REPAIR_INVOICE'] },
    };
    const legacyPermissionResource = {
      id: 7,
      resource_name: 'PermissionResource',
      inner_content: {
        userId: 7,
        userRole: 'Admin',
        userPermissions: {},
        Allowed: [{ actions: 'all', resources: 'all' }],
      },
    };

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/backend-api/auth/login')) {
        return new Response(
          JSON.stringify({
            id: 7,
            email: 'admin@lumbinisangh.com',
            role: 'Admin',
            token: adminToken,
            tenantId: 'lumbini-truck-yatayat-byawasayi-sangh',
            sanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh',
            branchId: '1',
            permissionResource: legacyPermissionResource,
            effectivePermissions,
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 200 });
    };

    const result = await loginRequest({ email: 'admin@lumbinisangh.com', password: 'pw' });
    assert.deepEqual(result.embeddedPermissions, effectivePermissions);
  });
});
