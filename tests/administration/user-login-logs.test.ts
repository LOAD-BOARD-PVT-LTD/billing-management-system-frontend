import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  enrichUsersWithLoginLogs,
  fetchTenantUserLoginLogs,
  filterUserLoginLogsForTenant,
  matchLoginLogsForUser,
  normalizeUserLoginLogsResponse,
  type UserLoginLogEntry,
} from '@/features/administration/users/api/user-login-logs.api';
import { UserDetailsContent } from '@/features/administration/users/components/UserDetails';
import { UserLoginLogsCard } from '@/features/administration/users/components/UserLoginLogsCard';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import { apiClient } from '@/lib/api/client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';

describe('Tenant-isolated User Login Logs (/dashboard/users)', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  it('normalizes AuditTrailResource LOGIN payloads, excludes non-login entries, and sorts newest first', () => {
    const payload = [
      {
        id: '2401',
        resource_name: 'AuditTrailResource',
        sanghBranch: 'Loadboard sthaniya',
        inner_content: {
          auditId: 'AUD-OLD',
          action: 'LOGIN',
          outcome: 'FAILURE',
          statusCode: 401,
          timestamp: '2026-12-04T08:15:00Z',
          actor: {
            id: 6,
            userId: 6,
            email: 'operator.sample@narayanisangh.com',
            name: 'sample_operator',
            role: 'Operator',
            branch: 'Loadboard sthaniya',
            ipAddress: '103.10.2.15',
            userAgent: 'Mozilla/5.0 Chrome/131',
          },
          summary: 'Invalid password',
        },
      },
      {
        id: '2405',
        resource_name: 'AuditTrailResource',
        sanghBranch: 'Loadboard sthaniya',
        inner_content: {
          auditId: 'AUD-NEW',
          action: 'LOGIN',
          outcome: 'SUCCESS',
          statusCode: 200,
          timestamp: '2026-12-05T02:30:00Z',
          actor: {
            id: 6,
            userId: 6,
            email: 'operator.sample@narayanisangh.com',
            name: 'sample_operator',
            role: 'Operator',
            branch: 'Loadboard sthaniya',
            ipAddress: '103.10.2.19',
            userAgent: 'Mozilla/5.0 Edge/131',
          },
          summary: 'User logged in successfully',
        },
      },
      {
        id: '2406',
        resource_name: 'AuditTrailResource',
        sanghBranch: 'Loadboard sthaniya',
        inner_content: {
          auditId: 'AUD-PAYMENT',
          action: 'PAYMENT',
          outcome: 'SUCCESS',
          statusCode: 201,
          timestamp: '2026-12-05T03:00:00Z',
        },
      },
    ];

    const normalized = normalizeUserLoginLogsResponse(payload);
    assert.equal(normalized.length, 2);
    assert.equal(normalized[0]?.id, '2405');
    assert.equal(normalized[0]?.outcome, 'SUCCESS');
    assert.equal(normalized[0]?.actorEmail, 'operator.sample@narayanisangh.com');
    assert.equal(normalized[0]?.ipAddress, '103.10.2.19');
    assert.equal(normalized[1]?.id, '2401');
    assert.equal(normalized[1]?.outcome, 'FAILURE');
    assert.equal(normalized[1]?.statusCode, 401);
  });

  it('calls existing search/AuditTrailResource/action/LOGIN/{limit} endpoint and returns [] cleanly on 404', async () => {
    let capturedUrl = '';
    apiClient.get = async <T>(url: string): Promise<T> => {
      capturedUrl = url;
      return [
        {
          id: '10',
          resource_name: 'AuditTrailResource',
          sanghBranch: 'Loadboard sthaniya',
          inner_content: {
            action: 'LOGIN',
            outcome: 'SUCCESS',
            timestamp: '2026-12-05T01:00:00Z',
            actor: { id: 3, email: 'admin@narayanisangh.com', role: 'Admin' },
          },
        },
      ] as T;
    };

    const logs = await fetchTenantUserLoginLogs(200);
    assert.equal(capturedUrl, 'search/AuditTrailResource/action/LOGIN/200');
    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.actorEmail, 'admin@narayanisangh.com');

    apiClient.get = async () => {
      throw new Error('Request failed (404): No resources found for resource name : AuditTrailResource');
    };
    const emptyLogs = await fetchTenantUserLoginLogs(200);
    assert.deepEqual(emptyLogs, []);
  });

  it('enforces strict tenant isolation when filtering login logs for active tenant space', () => {
    const tenantUsers: Pick<UserRecord, 'id' | 'email'>[] = [
      { id: '3', email: 'admin@narayanisangh.com' },
      { id: '6', email: 'operator.sample@narayanisangh.com' },
    ];

    const logs: UserLoginLogEntry[] = [
      {
        id: '1',
        auditId: 'A1',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:00:00Z',
        actorId: '3',
        actorName: 'System Administrator',
        actorEmail: 'admin@narayanisangh.com',
        actorRole: 'Admin',
        resourceId: '3',
        tenantId: '',
        sanghBranch: 'Loadboard sthaniya',
        branchName: 'Loadboard sthaniya',
        ipAddress: '10.0.0.1',
        userAgent: 'Chrome',
        summary: 'Login',
      },
      {
        id: '2',
        auditId: 'A2',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:10:00Z',
        actorId: '99',
        actorName: 'Foreign Tenant Admin',
        actorEmail: 'foreign@other-tenant.com',
        actorRole: 'Admin',
        resourceId: '99',
        tenantId: 'other-tenant',
        sanghBranch: 'Other Sthaniya Sangh',
        branchName: 'Other Sthaniya Sangh',
        ipAddress: '10.0.0.2',
        userAgent: 'Chrome',
        summary: 'Login',
      },
      {
        id: '3',
        auditId: 'A3',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:15:00Z',
        actorId: '6',
        actorName: 'sample_operator',
        actorEmail: 'operator.sample@narayanisangh.com',
        actorRole: 'Operator',
        resourceId: '6',
        tenantId: 'loadboard-sthaniya',
        sanghBranch: '',
        branchName: '',
        ipAddress: '10.0.0.3',
        userAgent: 'Edge',
        summary: 'Login',
      },
      {
        id: '4',
        auditId: 'A4',
        action: 'LOGIN',
        outcome: 'FAILURE',
        statusCode: 401,
        timestamp: '2026-12-05T02:20:00Z',
        actorId: '888',
        actorName: 'Unknown External',
        actorEmail: 'intruder@example.com',
        actorRole: '',
        resourceId: '888',
        tenantId: '',
        sanghBranch: '',
        branchName: '',
        ipAddress: '10.0.0.4',
        userAgent: 'curl',
        summary: 'Untagged foreign attempt',
      },
    ];

    const isolated = filterUserLoginLogsForTenant(logs, {
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      users: tenantUsers,
    });
    assert.deepEqual(isolated.map((entry) => entry.id), ['1', '3']);

    // Even if user ID appears in another tenant's explicitly tagged log, foreign tenant tag is rejected.
    const spoofedTenantLog: UserLoginLogEntry = {
      ...logs[0]!,
      id: '5',
      auditId: 'A5',
      sanghBranch: 'k sthaniya sangh',
      tenantId: 'k-sthaniya-sangh',
    };
    const filteredWithSpoof = filterUserLoginLogsForTenant([spoofedTenantLog], {
      tenantId: 'loadboard-sthaniya',
      sanghBranch: 'Loadboard sthaniya',
      users: tenantUsers,
    });
    assert.deepEqual(filteredWithSpoof, []);
  });

  it('hydrates UserRecord.lastLoginAt from tenant login logs and prevents cross-user leakage on duplicate emails', () => {
    const users: UserRecord[] = [
      {
        id: '6',
        name: 'sample_operator',
        email: 'operator.sample@narayanisangh.com',
        role: 'Operator',
        status: 'Active',
        branchId: '1',
        lastLoginAt: null,
      },
      {
        id: '7',
        name: 'duplicate_user_a',
        email: 'user@narayanisangh.com',
        role: 'User',
        status: 'Active',
        branchId: null,
        lastLoginAt: null,
      },
      {
        id: '8',
        name: 'duplicate_user_b',
        email: 'user@narayanisangh.com',
        role: 'User',
        status: 'Active',
        branchId: null,
        lastLoginAt: null,
      },
    ];

    const logs: UserLoginLogEntry[] = [
      {
        id: '101',
        auditId: 'L1',
        action: 'LOGIN',
        outcome: 'FAILURE',
        statusCode: 401,
        timestamp: '2026-12-05T03:00:00Z',
        actorId: '6',
        actorName: 'sample_operator',
        actorEmail: 'operator.sample@narayanisangh.com',
        actorRole: 'Operator',
        resourceId: '6',
        tenantId: 'loadboard-sthaniya',
        sanghBranch: 'Loadboard sthaniya',
        branchName: 'Loadboard sthaniya',
        ipAddress: '10.1.1.1',
        userAgent: 'Chrome',
        summary: 'Failed login',
      },
      {
        id: '100',
        auditId: 'L2',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:45:00Z',
        actorId: '6',
        actorName: 'sample_operator',
        actorEmail: 'operator.sample@narayanisangh.com',
        actorRole: 'Operator',
        resourceId: '6',
        tenantId: 'loadboard-sthaniya',
        sanghBranch: 'Loadboard sthaniya',
        branchName: 'Loadboard sthaniya',
        ipAddress: '10.1.1.1',
        userAgent: 'Chrome',
        summary: 'Success login',
      },
      {
        id: '102',
        auditId: 'L3',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:50:00Z',
        actorId: '8',
        actorName: 'duplicate_user_b',
        actorEmail: 'user@narayanisangh.com',
        actorRole: 'User',
        resourceId: '8',
        tenantId: 'loadboard-sthaniya',
        sanghBranch: 'Loadboard sthaniya',
        branchName: 'Loadboard sthaniya',
        ipAddress: '10.1.1.2',
        userAgent: 'Chrome',
        summary: 'Success login',
      },
    ];

    const enriched = enrichUsersWithLoginLogs(users, logs);
    // Prefers SUCCESS login timestamp over newer failed attempt
    assert.equal(enriched[0]?.lastLoginAt, '2026-12-05T02:45:00Z');
    // User ID 7 shares email with ID 8, so ID 8's login must not populate ID 7
    assert.equal(enriched[1]?.lastLoginAt, null);
    assert.equal(enriched[2]?.lastLoginAt, '2026-12-05T02:50:00Z');
    assert.equal(matchLoginLogsForUser(users[1]!, logs).length, 0);
    assert.equal(matchLoginLogsForUser(users[2]!, logs).length, 1);
  });

  it('renders tenant login logs table and per-user login history cleanly and keeps UsersPage wired', () => {
    const sampleLogs: UserLoginLogEntry[] = [
      {
        id: '501',
        auditId: 'AUD-501',
        action: 'LOGIN',
        outcome: 'SUCCESS',
        statusCode: 200,
        timestamp: '2026-12-05T02:45:00Z',
        actorId: '6',
        actorName: 'sample_operator',
        actorEmail: 'operator.sample@narayanisangh.com',
        actorRole: 'Operator',
        resourceId: '6',
        tenantId: 'loadboard-sthaniya',
        sanghBranch: 'Loadboard sthaniya',
        branchName: 'Main Branch',
        ipAddress: '103.187.8.64',
        userAgent: 'Chrome/131',
        summary: 'Login succeeded',
      },
    ];

    const cardHtml = renderComponentHtml(
      createElement(UserLoginLogsCard, {
        logs: sampleLogs,
        users: [
          {
            id: '6',
            name: 'sample_operator',
            email: 'operator.sample@narayanisangh.com',
            role: 'Operator',
            status: 'Active',
            branchId: '1',
            branchName: 'Main Branch',
          },
        ],
        tenantLabel: 'Loadboard sthaniya',
        canReadAudit: true,
        isLoading: false,
        isForbidden: false,
        error: null,
      }),
    );
    assertContainsText(cardHtml, 'प्रयोगकर्ता लगइन लग');
    assertContainsText(cardHtml, 'टेनेन्ट: Loadboard sthaniya');
    assertContainsText(cardHtml, 'sample_operator');
    assertContainsText(cardHtml, 'operator.sample@narayanisangh.com');
    assertContainsText(cardHtml, '103.187.8.64');
    assertContainsText(cardHtml, 'सफल (200)');

    const forbiddenHtml = renderComponentHtml(
      createElement(UserLoginLogsCard, {
        logs: sampleLogs,
        users: [],
        tenantLabel: 'Loadboard sthaniya',
        canReadAudit: false,
        isLoading: false,
        isForbidden: false,
        error: null,
      }),
    );
    assertContainsText(forbiddenHtml, 'AuditTrailResource (READ)');
    assertExcludesText(forbiddenHtml, '103.187.8.64');

    const detailsHtml = renderComponentHtml(
      createElement(UserDetailsContent, {
        user: {
          id: '6',
          name: 'sample_operator',
          email: 'operator.sample@narayanisangh.com',
          role: 'Operator',
          status: 'Active',
          branchId: '1',
          branchName: 'Main Branch',
          lastLoginAt: '2026-12-05T02:45:00Z',
        },
        loginLogs: sampleLogs,
        canReadLogs: true,
      }),
    );
    assertContainsText(detailsHtml, 'लगइन इतिहास');
    assertContainsText(detailsHtml, '103.187.8.64');

    const usersPageSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(usersPageSource.includes("useCan('AuditTrailResource', 'READ')"));
    assert.ok(usersPageSource.includes('useUserLoginLogs('));
    assert.ok(usersPageSource.includes('filterUserLoginLogsForTenant('));
    assert.ok(usersPageSource.includes('enrichUsersWithLoginLogs('));
    assert.equal(usersPageSource.includes('endpoints.audit.list'), false);
  });
});
