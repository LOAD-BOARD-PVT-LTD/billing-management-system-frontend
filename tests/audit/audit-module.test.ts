import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchActionLogs,
  fetchAuditEntityHistory,
  fetchAuditSummary,
  fetchAuditTrail,
} from '@/features/audit/api/audit.api';
import {
  normalizeActionLogsResponse,
  normalizeAuditSummaryResponse,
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

  test('normalizeAuditSummaryResponse extracts counts from map or array breakdowns', () => {
    const payload = {
      Data: {
        total_events: 150,
        today_events: 14,
        unique_actors: 6,
        by_action: { CREATE: 80, UPDATE: 50, DELETE: 20 },
        by_resource: [
          { resource_name: 'BillResource', count: 100 },
          { resource_name: 'SettingResource', count: 50 },
        ],
      },
    };

    const summary = normalizeAuditSummaryResponse(payload);
    assert.equal(summary.totalEvents, 150);
    assert.equal(summary.todayEvents, 14);
    assert.equal(summary.uniqueActors, 6);
    assert.equal(summary.uniqueResources, 2);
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

  test('audit API functions target Postman v1 endpoints cleanly', async () => {
    const requestedUrls: string[] = [];
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      if (url.includes('/audit/summary')) {
        return new Response(JSON.stringify({ total_events: 5 }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    try {
      await fetchAuditTrail({ limit: 25, offset: 50 });
      await fetchActionLogs({ limit: 20, offset: 0 });
      await fetchActionLogs({ resourceName: 'BillResource', limit: 15, offset: 30 });
      await fetchAuditEntityHistory('BillResource', '42');
      const summary = await fetchAuditSummary();
      assert.equal(summary.totalEvents, 5);

      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/audit?limit=25&offset=50')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/logs/actions?limit=20&offset=0')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/logs/actions/BillResource?limit=15&offset=30')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/audit/entity/BillResource/42')));
      assert.ok(requestedUrls.some((url) => url.endsWith('/backend-api/audit/summary')));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('platform audit-logs page mounts AuditLogsConsole instead of static scaffold', () => {
    const pageSource = readWorkspaceFile('app', '(platform)', 'platform', 'audit-logs', 'page.tsx');
    assert.ok(pageSource.includes('AuditLogsConsole'));
    assert.ok(!pageSource.includes('PlatformModulePage'));
  });
});
