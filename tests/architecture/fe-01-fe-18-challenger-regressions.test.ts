import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPolicyInputFromAccessDraft,
  extractUserAccessPermissionsDraft,
} from '@/features/administration/users/components/UserPermissionConfigPanel';
import { filterReceiptRecords } from '@/features/receipts/utils/receipt-search';
import { createTestReceipt } from '@/tests/helpers/fixtures';

describe('Challenger Shard 1 reproducible regressions (FE-01, FE-18)', () => {
  test('FE-01 (C6): legacy/unhydrated receipts sharing the same non-empty vehicleId across rename A->B chain in filterReceiptRecords', () => {
    const billA = createTestReceipt('1', {
      vehicleNumber: 'BA-1-KA-1111',
      billingDate: '2026-10-01',
    });
    billA.bill.content.vehicle.id = '36099';

    const billB = createTestReceipt('2', {
      vehicleNumber: 'PR-3-KHA-2222',
      billingDate: '2026-11-01',
    });
    billB.bill.content.vehicle.id = '36099';

    const reusedPlateOtherVehicle = createTestReceipt('3', {
      vehicleNumber: 'BA-1-KA-1111',
      billingDate: '2026-12-01',
    });
    reusedPlateOtherVehicle.bill.content.vehicle.id = '99999';

    const matchedByNew = filterReceiptRecords({
      records: [billA, billB, reusedPlateOtherVehicle],
      filters: { search: 'PR-3-KHA-2222', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
      fiscalYear: 'all',
    });
    assert.deepEqual(matchedByNew.map((r) => r.id), ['1', '2']);
  });

  test('FE-18 (C1): buildPolicyInputFromAccessDraft clears SettingResource:MANAGE_SMS when non-admin selects organization scope', () => {
    const existingPolicy = {
      schemaVersion: '1.0' as const,
      tenantId: 'loadboard-sthaniya',
      role: 'Operator',
      status: 'ACTIVE' as const,
      branchIds: ['1'],
      allow: {
        BillResource: ['CREATE', 'READ', 'UPDATE'],
        SettingResource: ['READ', 'MANAGE_SMS'],
      },
      deny: {},
      requireAudit: ['BillResource:CORRECT'],
    };

    const draft = extractUserAccessPermissionsDraft(existingPolicy, '1');
    draft.invoiceRepair.scope = 'organization';

    const output = buildPolicyInputFromAccessDraft(existingPolicy, draft, {
      tenantId: 'loadboard-sthaniya',
      role: 'Operator',
      fallbackBranchId: '1',
    });

    assert.equal((output.allow.SettingResource ?? []).includes('MANAGE_SMS'), false);
    assert.equal((output.allow.BillResource ?? []).includes('UPDATE'), false);
  });
});
