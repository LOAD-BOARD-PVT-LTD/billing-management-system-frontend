import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchUsersListV1,
  normalizeUsersListV1Response,
} from '@/features/administration/users/api/users.api';
import { fetchUsers } from '@/features/administration/users/services/users.service';
import { apiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Users List v1 (/api/v1/users/list) & Projected Users Integration', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  test('normalizeUsersListV1Response normalizes flat and UserResource items with lastLoginAt and loginHistory', () => {
    const normalized = normalizeUsersListV1Response({
      data: {
        items: [
          {
            id: 12,
            name: 'Kiran Adhikari',
            email: 'kiran@lumbinisangh.org',
            phone: '9841234567',
            role: 'Admin',
            status: 'ACTIVE',
            branchId: 3,
            branchName: 'Butwal Main',
            sanghBranch: 'Lumbini Sangh',
            lastLogin: '2026-12-28T09:15:00Z',
            loginHistory: [
              {
                auditId: 'AUD-OLD',
                outcome: 'FAILURE',
                statusCode: 401,
                timestamp: '2026-12-27T08:00:00Z',
                ipAddress: '10.0.0.5',
              },
              {
                auditId: 'AUD-NEW',
                outcome: 'SUCCESS',
                statusCode: 200,
                timestamp: '2026-12-28T09:15:00Z',
                ipAddress: '10.0.0.8',
                userAgent: 'Chrome/131',
              },
            ],
          },
          {
            id: '15',
            resource_name: 'UserResource',
            sanghBranch: 'Lumbini Sangh',
            inner_content: {
              name: 'Sita Operator',
              email: 'sita@lumbinisangh.org',
              role: 'Operator',
              status: 'Active',
              branchId: '4',
            },
            login_history: [
              {
                id: 'LOG-15',
                status: 'OK',
                created_at: '2026-12-29T04:10:00Z',
              },
            ],
          },
        ],
        pagination: {
          page: 1,
          pageSize: 20,
          total: 2,
          totalPages: 1,
        },
      },
    });

    assert.equal(normalized.total, 2);
    assert.equal(normalized.totalPages, 1);
    assert.equal(normalized.items.length, 2);

    const first = normalized.items[0]!;
    assert.equal(first.id, '12');
    assert.equal(first.branchName, 'Butwal Main');
    assert.equal(first.lastLoginAt, '2026-12-28T09:15:00Z');
    assert.equal(first.loginHistory?.length, 2);
    assert.equal(first.loginHistory?.[0]?.auditId, 'AUD-NEW');
    assert.equal(first.loginHistory?.[0]?.outcome, 'SUCCESS');
    assert.equal(first.loginHistory?.[1]?.outcome, 'FAILURE');

    const second = normalized.items[1]!;
    assert.equal(second.id, '15');
    assert.equal(second.lastLoginAt, '2026-12-29T04:10:00Z');
    assert.equal(second.loginHistory?.[0]?.actorEmail, 'sita@lumbinisangh.org');
  });

  test('fetchUsersListV1 paginates across multiple pages cleanly up to bounded cap', async () => {
    const requestedUrls: string[] = [];
    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrls.push(url);
      if (url.includes('page=1')) {
        return {
          items: [
            { id: '1', name: 'One', email: 'one@example.org', role: 'Admin', status: 'ACTIVE', loginHistory: [] },
          ],
          pagination: { page: 1, pageSize: 1, total: 2, totalPages: 2 },
        } as T;
      }
      return {
        items: [
          { id: '2', name: 'Two', email: 'two@example.org', role: 'User', status: 'ACTIVE', loginHistory: [] },
        ],
        pagination: { page: 2, pageSize: 1, total: 2, totalPages: 2 },
      } as T;
    };

    const users = await fetchUsersListV1({ page: 1, pageSize: 1 });
    assert.equal(requestedUrls.length, 2);
    assert.ok(requestedUrls[0]?.startsWith('users/list?'));
    assert.deepEqual(users.map((u) => u.id), ['1', '2']);
  });

  test('fetchUsers({ useProjectedList: true }) falls back to legacy UserResource on 404/405/501, while default fetchUsers() stays untouched', async () => {
    for (const status of [404, 405, 501] as const) {
      const requestedUrls: string[] = [];
      apiClient.get = async <T>(url: string): Promise<T> => {
        requestedUrls.push(url);
        if (url.startsWith('users/list')) {
          throw new ApiError(`Unsupported (${status})`, status);
        }
        return [
          {
            id: '9',
            resource_name: 'UserResource',
            inner_content: {
              name: 'Legacy User',
              email: 'legacy@example.org',
              role: 'Admin',
              status: 'Active',
              branchId: 1,
            },
          },
        ] as T;
      };

      const users = await fetchUsers({ useProjectedList: true });
      assert.equal(users.length, 1);
      assert.equal(users[0]?.email, 'legacy@example.org');
      assert.equal(users[0]?.loginHistory, undefined);
      assert.ok(requestedUrls[0]?.startsWith('users/list'));
      assert.ok(requestedUrls.slice(1).some((u) => u.includes('UserResource')));
    }

    const defaultUrls: string[] = [];
    apiClient.get = async <T>(url: string): Promise<T> => {
      defaultUrls.push(url);
      return [
        {
          id: '1',
          resource_name: 'UserResource',
          inner_content: {
            name: 'SuperAdmin Account',
            email: 'root@lodbod.com',
            role: 'SuperAdmin',
            status: 'Active',
            branchId: null,
          },
        },
      ] as T;
    };

    const platformUsers = await fetchUsers();
    assert.equal(platformUsers[0]?.role, 'SuperAdmin');
    assert.equal(defaultUrls.some((u) => u.startsWith('users/list')), false);
  });

  test('useUsers and UsersPage wire projected loginHistory & refresh guard while preserving existing test seams', () => {
    const useUsersSource = readWorkspaceFile('features', 'administration', 'users', 'hooks', 'useUsers.ts');
    assert.ok(useUsersSource.includes('useProjectedList'));
    assert.ok(useUsersSource.includes("'projected'"));
    assert.ok(useUsersSource.includes('fetchUsers({ useProjectedList })'));

    const usersPageSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(usersPageSource.includes('useUsers({ useProjectedList: true })'));
    assert.ok(usersPageSource.includes('hasProjectedLoginHistory'));
    assert.ok(usersPageSource.includes('!hasProjectedLoginHistory'));
    assert.ok(usersPageSource.includes('useUserLoginLogs('));
    assert.ok(usersPageSource.includes('filterUserLoginLogsForTenant('));
    assert.ok(usersPageSource.includes('enrichUsersWithLoginLogs('));
    assert.ok(usersPageSource.includes('refreshTasks.push(reloadLoginLogs())'));
    assert.ok(usersPageSource.includes("useCan('AuditTrailResource', 'READ')"));
  });
});
