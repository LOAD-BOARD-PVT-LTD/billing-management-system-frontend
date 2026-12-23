import { afterEach, test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchVehicleBlacklist,
  mapMemberBlacklistRowToRecord,
} from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { apiClient } from '@/lib/api/client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function record(overrides: Partial<VehicleBlacklistRecord> = {}): VehicleBlacklistRecord {
  return {
    id: 'resource-1',
    vehicleId: 'tqms-1',
    vehicleNumber: 'State-3-G-AA-0101',
    vehicleType: 'Truck',
    ownerName: 'Owner',
    phone: '9800000000',
    branch: 'Loadboard sthaniya',
    performedBy: null,
    isBlacklisted: true,
    blacklistedReason: 'Test',
    blacklistedAt: '2026-10-30T10:00:00.000Z',
    blacklistSource: 'tqms',
    tags: [],
    ...overrides,
  };
}

describe('Vehicle blacklist deduplication', () => {
  test('keeps one record when resource rows share a TQMS vehicle ID', () => {
    const records = [
      record({ id: 'resource-1', vehicleNumber: 'State-3-G-AA-0101' }),
      record({ id: 'resource-2', vehicleNumber: 'Different format' }),
    ];

    assert.deepEqual(dedupeVehicleBlacklistRecords(records), [records[0]]);
  });

  test('keeps one record when vehicle numbers match but TQMS IDs differ', () => {
    const records = [
      record({ vehicleId: 'tqms-1', vehicleNumber: 'State-3-G-AA-0101' }),
      record({ id: 'resource-2', vehicleId: 'tqms-2', vehicleNumber: ' state 3 g aa 0101 ' }),
    ];

    assert.deepEqual(dedupeVehicleBlacklistRecords(records), [records[0]]);
  });

  test('keeps the most recently blacklisted record for actions and details', () => {
    const earlier = record({ id: 'resource-1', blacklistedAt: '2026-10-29T10:00:00.000Z' });
    const latest = record({
      id: 'resource-2',
      blacklistedAt: '2026-10-30T10:00:00.000Z',
      blacklistedReason: 'Latest reason',
    });

    assert.deepEqual(dedupeVehicleBlacklistRecords([earlier, latest]), [latest]);
  });

  test('does not merge records when neither TQMS ID nor vehicle number matches', () => {
    const records = [
      record({ vehicleId: 'tqms-1', vehicleNumber: 'State-3-G-AA-0101' }),
      record({ id: 'resource-2', vehicleId: 'tqms-2', vehicleNumber: 'State-3-G-AA-0202' }),
    ];

    assert.deepEqual(dedupeVehicleBlacklistRecords(records), records);
  });
});

describe('Vehicle blacklist metadata fallbacks and cross-FY/branch loading (#6, #58)', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  test('mapMemberBlacklistRowToRecord falls back to updatedAt/taggedAt, updatedBy/createdBy, and reason aliases (#6)', () => {
    const mapped = mapMemberBlacklistRowToRecord({
      id: '701',
      vehicleId: 'V701',
      vehicleNumber: 'GA-1-KHA-701',
      ownerName: 'Hari Prasad',
      status: 'ACTIVE',
      currentTags: ['blacklisted'],
      metadata: {
        reason: 'Legacy tag reason',
        taggedAt: '2026-11-10T09:15:00Z',
        updatedBy: 'operator@sangh.org',
      },
    });

    assert.ok(mapped);
    assert.equal(mapped.isBlacklisted, true);
    assert.equal(mapped.blacklistedReason, 'Legacy tag reason');
    assert.equal(mapped.blacklistedAt, '2026-11-10T09:15:00Z');
    assert.equal(mapped.blacklistedBy, 'operator@sangh.org');
  });

  test('fetchVehicleBlacklist omits fiscalYear and branch over-filtering when not explicitly provided (#58)', async () => {
    let requestedPath = '';
    apiClient.get = async <T>(path: string): Promise<T> => {
      requestedPath = path;
      return {
        total: 2,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        rows: [
          {
            id: '1',
            vehicleId: 'V1',
            vehicleNumber: 'BA-1-KHA-1001',
            branchName: 'Main Branch',
            status: 'BLACKLISTED',
            isBlacklisted: true,
            blacklistedReason: 'Rule violation',
          },
          {
            id: '2',
            vehicleId: 'V2',
            vehicleNumber: 'NA-2-KHA-2002',
            branchName: 'Birgunj',
            status: 'BLACKLISTED',
            isBlacklisted: true,
            blacklistedReason: 'Audit hold',
          },
        ],
      } as T;
    };

    const records = await fetchVehicleBlacklist();
    assert.equal(requestedPath, 'members/list?tab=all_blacklisted&page=1&pageSize=50');
    assert.equal(records.length, 2);

    const hookSource = readWorkspaceFile('features', 'vehicle', 'blacklist', 'hooks', 'useVehicleBlacklist.ts');
    assert.equal(hookSource.includes('getNepaliFiscalYear'), false);
    assert.equal(hookSource.includes('useTenantContext'), false);

    const removeDialogSource = readWorkspaceFile('features', 'vehicle', 'blacklist', 'components', 'VehicleBlacklistRemoveDialog.tsx');
    assert.ok(removeDialogSource.includes("t('vehicleBlacklist.removeReasonLabel')"));
    assert.ok(removeDialogSource.includes('aria-required="true"'));
  });
});
