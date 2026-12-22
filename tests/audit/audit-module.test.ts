import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchActionLogs,
  fetchAuditEntityHistory,
  fetchAuditSummary,
  fetchAuditTrail,
  parseTotalCountHeader,
} from '@/features/audit/api/audit.api';
import {
  isValidAuditResourceName,
  normalizeActionLogEntry,
  normalizeActionLogsResponse,
  normalizeAuditSummaryResponse,
  normalizeAuditTrailEntry,
  normalizeAuditTrailResponse,
} from '@/features/audit/schemas/audit.schema';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Audit Trail & Action Logs Module', () => {
  test('normalizeAuditTrailResponse normalizes Rust snake_case, inner_content, and nested Data payloads', () => {
    const payload = {
      Code: 200,
      Data: {
        total_count: 42,
        items: [
          {
            id: 'aud-1',
            action: 'update',
            resource_name: 'BillResource',
            resource_id: '881',
            actor_name: 'Sita Sharma',
            actor_email: 'sita@example.org',
            actor_role: 'Admin',
            tenant_id: 'tenant-pokhara',
            branch_name: 'Pokhara Branch',
            ip_address: '10.0.0.15',
            created_at: '2026-11-30T10:15:00Z',
            summary: 'Corrected payment method',
            old_value: '{"paymentMethod":"CASH"}',
            new_value: { paymentMethod: 'ONLINE' },
          },
          null,
        ],
      },
    };

    const result = normalizeAuditTrailResponse(payload, 25, 0);
    assert.equal(result.total, 42);
    assert.equal(result.limit, 25);
    assert.equal(result.offset, 0);
    assert.equal(result.items.length, 1);

    const [entry] = result.items;
    assert.equal(entry.id, 'aud-1');
    assert.equal(entry.action, 'UPDATE');
    assert.equal(entry.resourceName, 'BillResource');
    assert.equal(entry.resourceId, '881');
    assert.equal(entry.actorName, 'Sita Sharma');
    assert.equal(entry.actorEmail, 'sita@example.org');
    assert.equal(entry.tenantId, 'tenant-pokhara');
    assert.equal(entry.branchName, 'Pokhara Branch');
    assert.deepEqual(entry.before, { paymentMethod: 'CASH' });
    assert.deepEqual(entry.after, { paymentMethod: 'ONLINE' });
  });

  test('normalizeActionLogsResponse handles array payloads and defaults missing fields safely', () => {
    const payload = [
      {
        log_id: 99,
        action_type: 'create',
        resource_name: 'MemberResource',
        resource_id: 120,
        performed_by: 'Operator One',
        status: 'ok',
        message: 'Member created',
        timestamp: '2026-11-30T11:00:00Z',
      },
      {},
    ];

    const result = normalizeActionLogsResponse(payload, 50, 0);
    assert.equal(result.total, 2);
    assert.equal(result.items[0]?.id, '99');
    assert.equal(result.items[0]?.action, 'CREATE');
    assert.equal(result.items[0]?.status, 'OK');
    assert.equal(result.items[1]?.id, 'action-2');
    assert.equal(result.items[1]?.actorName, 'System');
  });

  test('normalizeAuditTrailEntry extracts nested actor branch/ip, beforeState/afterState, changes, category, outcome, statusCode, and request', () => {
    const entry = normalizeAuditTrailEntry({
      auditId: 'AUD-101',
      timestamp: '2026-12-22T08:30:00Z',
      category: 'BILLING',
      action: 'UPDATE',
      outcome: 'DENIED',
      statusCode: 403,
      resourceName: 'BillResource',
      resourceId: '501',
      actor: {
        email: 'cashier@example.org',
        userId: 17,
        role: 'Cashier',
        branch: 'lodbod-sthaniya',
        ipAddress: '203.0.113.42',
      },
      request: {
        method: 'PUT',
        path: '/api/v1/bills/repair/501',
        requestId: 'req-abc-123',
        durationMs: 14,
      },
      summary: 'Repair denied by role guard',
      beforeState: { status: 'PAID', amount: 1200 },
      afterState: { status: 'PAID', amount: 1500 },
      changes: [
        { path: 'amount', changeType: 'MODIFIED', oldValue: 1200, newValue: 1500 },
        { path: 'note', changeType: 'ADDED', newValue: 'Adjustment' },
        { path: 'legacy', change_type: 'REMOVED', old_value: null },
      ],
    });

    assert.equal(entry.id, 'AUD-101');
    assert.equal(entry.category, 'BILLING');
    assert.equal(entry.action, 'UPDATE');
    assert.equal(entry.outcome, 'DENIED');
    assert.equal(entry.statusCode, 403);
    assert.equal(entry.actorEmail, 'cashier@example.org');
    assert.equal(entry.actorRole, 'Cashier');
    assert.equal(entry.actorId, '17');
    assert.equal(entry.branchName, 'lodbod-sthaniya');
    assert.equal(entry.ipAddress, '203.0.113.42');
    assert.deepEqual(entry.request, {
      method: 'PUT',
      path: '/api/v1/bills/repair/501',
      requestId: 'req-abc-123',
      durationMs: 14,
    });
    assert.deepEqual(entry.before, { status: 'PAID', amount: 1200 });
    assert.deepEqual(entry.after, { status: 'PAID', amount: 1500 });
    assert.deepEqual(entry.changes, [
      { path: 'amount', changeType: 'MODIFIED', oldValue: 1200, newValue: 1500 },
      { path: 'note', changeType: 'ADDED', newValue: 'Adjustment' },
      { path: 'legacy', changeType: 'REMOVED', oldValue: null },
    ]);
  });

  test('normalizeActionLogEntry reads performed_at, details, role, status_code, duration_ms, and derives FAILED/ERROR status from boolean success', () => {
    const denied = normalizeActionLogEntry({
      id: 'ACTLOG-1',
      action: 'DELETE',
      resource_name: 'BillResource',
      resource_id: null,
      performed_by: 'ram@example.org',
      user_id: 4,
      role: 'Cashier',
      performed_at: '2026-12-22T09:00:00Z',
      status_code: 403,
      success: false,
      duration_ms: 8,
      details: 'Forbidden delete attempt',
    });

    assert.equal(denied.timestamp, '2026-12-22T09:00:00Z');
    assert.equal(denied.status, 'FAILED (403)');
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.success, false);
    assert.equal(denied.durationMs, 8);
    assert.equal(denied.role, 'Cashier');
    assert.equal(denied.message, 'Forbidden delete attempt');
    assert.equal(denied.resourceId, '');

    const serverErr = normalizeActionLogEntry({
      id: 'ACTLOG-2',
      action: 'UPDATE',
      resource_name: 'SettingResource',
      performed_at: '2026-12-22T09:01:00Z',
      status_code: 500,
      success: false,
      duration_ms: 42,
      details: 'Database timeout',
    });
    assert.equal(serverErr.status, 'ERROR (500)');

    const ok = normalizeActionLogEntry({
      id: 'ACTLOG-3',
      action: 'CREATE',
      resource_name: 'BillResource',
      resource_id: '77',
      performed_at: '2026-12-22T09:02:00Z',
      status_code: 201,
      success: true,
      duration_ms: 19,
      details: 'Created bill 77',
    });
    assert.equal(ok.status, 'SUCCESS');
    assert.equal(ok.resourceId, '77');

    const unknown = normalizeActionLogEntry({ id: 'ACTLOG-4', action: 'READ' });
    assert.equal(unknown.status, 'UNKNOWN');
  });

  test('normalizeAuditSummaryResponse extracts totalEntries, byCategory, byOutcome, todayEvents, uniqueActors, and latestTimestamp', () => {
    const payload = {
      Data: {
        totalEntries: 250,
        todayEvents: 14,
        uniqueActors: 6,
        byCategory: { BILLING: 120, AUTH: 130 },
        byOutcome: { SUCCESS: 230, DENIED: 15, FAILURE: 5 },
        byAction: { CREATE: 80, UPDATE: 50, DELETE: 20 },
        byResource: [
          { resource_name: 'BillResource', count: 100 },
          { resource_name: 'SettingResource', count: 50 },
        ],
        latestTimestamp: '2026-12-22T09:10:00Z',
      },
    };

    const summary = normalizeAuditSummaryResponse(payload);
    assert.equal(summary.totalEntries, 250);
    assert.equal(summary.totalEvents, 250);
    assert.equal(summary.todayEvents, 14);
    assert.equal(summary.uniqueActors, 6);
    assert.equal(summary.uniqueResources, 2);
    assert.equal(summary.latestTimestamp, '2026-12-22T09:10:00Z');
    assert.deepEqual(summary.byCategory, [
      { label: 'BILLING', count: 120 },
      { label: 'AUTH', count: 130 },
    ]);
    assert.deepEqual(summary.byOutcome, [
      { label: 'SUCCESS', count: 230 },
      { label: 'DENIED', count: 15 },
      { label: 'FAILURE', count: 5 },
    ]);
    assert.deepEqual(summary.byAction, [
      { label: 'CREATE', count: 80 },
      { label: 'UPDATE', count: 50 },
      { label: 'DELETE', count: 20 },
    ]);
    assert.deepEqual(summary.byResource, [
      { label: 'BillResource', count: 100 },
      { label: 'SettingResource', count: 50 },
    ]);
  });

  test('isValidAuditResourceName guards entity history requests against non-enum resources like System', async () => {
    assert.equal(isValidAuditResourceName('BillResource'), true);
    assert.equal(isValidAuditResourceName('billresource'), true);
    assert.equal(isValidAuditResourceName('VehicleHistoryResource'), true);
    assert.equal(isValidAuditResourceName('System'), false);
    assert.equal(isValidAuditResourceName('Unknown'), false);
    assert.equal(isValidAuditResourceName(''), false);

    let fetchCalled = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      fetchCalled = true;
      return new Response('[]', { status: 200 });
    };
    try {
      const result = await fetchAuditEntityHistory('System', '42');
      assert.deepEqual(result, []);
      assert.equal(fetchCalled, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('audit API functions forward server-side filter params, read X-Total-Count header, and target v1 endpoints cleanly', async () => {
    const requestedUrls: string[] = [];
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      if (url.includes('/audit/summary')) {
        return new Response(JSON.stringify({ totalEntries: 5 }), { status: 200 });
      }
      if (url.includes('/logs/actions')) {
        return new Response(JSON.stringify([{ id: 'ACT-1', action: 'READ', performed_at: '2026-12-22T09:00:00Z', success: true, status_code: 200 }]), {
          status: 200,
          headers: { 'X-Total-Count': '312' },
        });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    try {
      await fetchAuditTrail({
        limit: 25,
        offset: 50,
        category: 'BILLING',
        action: 'UPDATE',
        outcome: 'DENIED',
        resource: 'BillResource',
        actor: 'cashier@example.org',
        branch: 'lodbod-sthaniya',
        search: 'repair',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-22T23:59:59.999Z',
      });
      const actionPage = await fetchActionLogs({ limit: 20, offset: 40 });
      assert.equal(actionPage.total, 312);
      assert.equal(parseTotalCountHeader(new Headers({ 'X-Total-Count': '48' })), 48);
      assert.equal(parseTotalCountHeader(new Headers()), null);

      await fetchActionLogs({ resourceName: 'BillResource', limit: 15, offset: 30 });
      await fetchAuditEntityHistory('BillResource', '42');
      const summary = await fetchAuditSummary({ branch: 'lodbod-sthaniya' });
      assert.equal(summary.totalEntries, 5);
      assert.equal(summary.totalEvents, 5);

      const filteredAuditUrl = requestedUrls.find((url) => url.includes('/backend-api/audit?'));
      assert.ok(filteredAuditUrl);
      const auditParams = new URL(filteredAuditUrl, 'http://localhost').searchParams;
      assert.equal(auditParams.get('limit'), '25');
      assert.equal(auditParams.get('offset'), '50');
      assert.equal(auditParams.get('category'), 'BILLING');
      assert.equal(auditParams.get('action'), 'UPDATE');
      assert.equal(auditParams.get('outcome'), 'DENIED');
      assert.equal(auditParams.get('resource'), 'BillResource');
      assert.equal(auditParams.get('actor'), 'cashier@example.org');
      assert.equal(auditParams.get('branch'), 'lodbod-sthaniya');
      assert.equal(auditParams.get('search'), 'repair');
      assert.equal(auditParams.get('from'), '2026-12-01T00:00:00.000Z');
      assert.equal(auditParams.get('to'), '2026-12-22T23:59:59.999Z');

      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/logs/actions?limit=20&offset=40')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/logs/actions/BillResource?limit=15&offset=30')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/audit/entity/BillResource/42')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/audit/summary?branch=lodbod-sthaniya')));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('platform audit-logs page mounts AuditLogsConsole and navigation includes /platform/system/activity', () => {
    const pageSource = readWorkspaceFile('app', '(platform)', 'platform', 'audit-logs', 'page.tsx');
    assert.ok(pageSource.includes('AuditLogsConsole'));
    assert.ok(!pageSource.includes('PlatformModulePage'));

    const navSource = readWorkspaceFile('features', 'platform', 'model', 'navigation.ts');
    assert.ok(navSource.includes("'/platform/system/activity'"));

    const jobsSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformJobsConsole.tsx');
    assert.ok(jobsSource.includes("entry.resourceId !== '—'"));

    const workspaceSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationWorkspace.tsx');
    assert.ok(workspaceSource.includes('<AuditLogsConsole branch={organizationBranch} />'));
  });
});
