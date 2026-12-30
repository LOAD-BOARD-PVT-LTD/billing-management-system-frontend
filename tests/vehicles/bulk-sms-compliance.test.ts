import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseBulkSmsResponse,
  sendBulkSmsV1,
} from '@/features/notifications/api/sms-v1.api';
import { apiClient } from '@/lib/api/client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Bulk SMS Compliance Integration (POST /api/v1/sms/send-bulk)', () => {
  const originalPost = apiClient.post;

  afterEach(() => {
    apiClient.post = originalPost;
  });

  test('sendBulkSmsV1 posts exact { templateId, fiscalYear, vehicles } contract to sms/send-bulk and parses counts', async () => {
    let capturedPath = '';
    let capturedBody: unknown;

    apiClient.post = async <T>(path: string, body?: unknown): Promise<T> => {
      capturedPath = path;
      capturedBody = body;
      return {
        data: {
          success: true,
          sentCount: 2,
          failedCount: 1,
          skippedCount: 0,
          message: 'Dispatched',
        },
      } as T;
    };

    const result = await sendBulkSmsV1({
      templateId: 'tpl-arrears-1',
      fiscalYear: '2083/84',
      vehicles: [
        { vehicleNumber: 'NA-6-KHA-1234', vehicleId: '35634', amount: '2000' },
        { vehicleNumber: 'NA-6-KHA-5678', vehicleId: '35635', amount: '1500' },
        { vehicleNumber: 'NA-6-KHA-9999', vehicleId: '35636', amount: '0' },
      ],
    });

    assert.equal(capturedPath, 'sms/send-bulk');
    assert.deepEqual(capturedBody, {
      templateId: 'tpl-arrears-1',
      fiscalYear: '2083/84',
      vehicles: [
        { vehicleNumber: 'NA-6-KHA-1234', vehicleId: '35634', amount: '2000' },
        { vehicleNumber: 'NA-6-KHA-5678', vehicleId: '35635', amount: '1500' },
        { vehicleNumber: 'NA-6-KHA-9999', vehicleId: '35636', amount: '0' },
      ],
    });
    assert.equal(result.sentCount, 2);
    assert.equal(result.failedCount, 1);
    assert.equal(result.skippedCount, 0);
    assert.equal(result.success, true);
  });

  test('parseBulkSmsResponse derives counts from results array and throws on explicit total failure', () => {
    const derived = parseBulkSmsResponse({
      results: [
        { vehicleNumber: 'V-1', status: 'SENT' },
        { vehicleNumber: 'V-2', status: 'SKIPPED' },
        { vehicleNumber: 'V-3', status: 'FAILED' },
      ],
    }, 3);
    assert.equal(derived.sentCount, 1);
    assert.equal(derived.skippedCount, 1);
    assert.equal(derived.failedCount, 1);

    assert.throws(
      () => parseBulkSmsResponse({ success: false, error: 'SMS gateway disabled' }, 2),
      /SMS gateway disabled/,
    );
  });

  test('VehicleCompliancePage gates checkboxes, SMS buttons, and templates on SettingResource:MANAGE_SMS and mounts inline Bulk SMS bar on /dashboard/unpaid-list', () => {
    const pageSource = readWorkspaceFile(
      'features',
      'vehicle',
      'compliance',
      'components',
      'VehicleCompliancePage.tsx',
    );

    assert.ok(
      pageSource.includes("useCan('SettingResource', 'MANAGE_SMS') || isAdminOrSuperAdminRole(authUser?.role)"),
      'VehicleCompliancePage must gate SMS controls by SettingResource:MANAGE_SMS or Admin/SuperAdmin',
    );
    assert.ok(pageSource.includes("'/dashboard/unpaid-list'"), 'Bulk SMS bar must be scoped to /dashboard/unpaid-list');
    assert.ok(pageSource.includes('Bulk SMS पठाउनुहोस्'));
    assert.ok(pageSource.includes('पठाउने पुष्टि गर्नुहोस्'));
    assert.ok(pageSource.includes('fetchSmsTemplatesV1'));
    assert.ok(pageSource.includes('sendBulkSmsV1'));
    assert.ok(pageSource.includes('amount: String(row.totalAmount ?? 0)'));
    assert.ok(pageSource.includes('getNepaliFiscalYear(new Date())'));
    assert.ok(pageSource.includes('enabled: canManageSms && isUnpaidListRoute && selectedPageRows.length > 0'));
    assert.equal(pageSource.includes('overflow-auto'), false);
    assert.equal(pageSource.includes('धनीको नाम: '), false);
  });
});
