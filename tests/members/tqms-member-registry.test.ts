import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchTqmsMemberRegistry,
  normalizeProjectedTqmsMemberRegistryPayload,
  parseTqmsMemberRegistry,
} from '@/features/vehicle/tqms/api/tqms-member-registry.api';
import { apiClient } from '@/lib/api/client';

const vehicle = {
  id: 'V1',
  resource_name: 'VehicleResource',
  inner_content: {
    VehicleId: 'V1',
    VehicleNumber: 'Ba 1 Ja 1234',
    Owners: [
      { Name: 'Operator', SanghBranch: 'Hetauda' },
      { Name: 'Owner', SanghBranch: 'Birgunj' },
    ],
  },
};

describe('TQMS member registry', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  it('keeps all owner branches when no admin branch filter is configured', () => {
    const [parsed] = parseTqmsMemberRegistry([vehicle]);

    assert.equal(parsed.branch, 'Hetauda, Birgunj');
  });

  it('shows only the configured admin branch for a vehicle with multiple branches', () => {
    const [parsed] = parseTqmsMemberRegistry([vehicle], 'Birgunj');

    assert.equal(parsed.branch, 'Birgunj');
  });

  it('keeps vehicles when the configured branch belongs to any owner and shows only that branch', async () => {
    const unmatchedVehicle = {
      ...vehicle,
      id: 'V2',
      inner_content: {
        ...vehicle.inner_content,
        VehicleId: 'V2',
        VehicleNumber: 'Ba 2 Ja 9876',
        Owners: [
          { Name: 'Operator', SanghBranch: 'Hetauda' },
          { Name: 'Owner', SanghBranch: 'Pokhara' },
        ],
      },
    };
    apiClient.get = async <T>(): Promise<T> => [vehicle, unmatchedVehicle] as T;

    const result = await fetchTqmsMemberRegistry(undefined, 'Birgunj');

    assert.equal(result.length, 1);
    assert.equal(result[0].vehicleId, 'V1');
    assert.equal(result[0].branch, 'Birgunj');
  });

  it('loads all vehicles and matches configured branch names inside multi-branch owner values', async () => {
    let requestedUrl = '';
    const multiBranchVehicle = {
      ...vehicle,
      inner_content: {
        ...vehicle.inner_content,
        Owners: [
          { Name: 'Operator', SanghBranch: 'Hetauda / Birgunj' },
          { Name: 'Owner', SanghBranch: 'Pokhara' },
        ],
      },
    };
    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrl = url;
      return [multiBranchVehicle] as T;
    };

    const result = await fetchTqmsMemberRegistry(undefined, 'Birgunj');

    assert.equal(requestedUrl, 'read/VehicleResource/all');
    assert.equal(result.length, 1);
    assert.equal(result[0].branch, 'Birgunj');
  });

  it('normalizes projected registry rows without hardcoding status to ACTIVE and preserves badges/fields', () => {
    const page = normalizeProjectedTqmsMemberRegistryPayload({
      total: 2,
      page: 1,
      pageSize: 25,
      rows: [
        {
          id: 501,
          vehicleId: 'V501',
          memberNumber: 'BRG-501',
          vehicleNumber: 'NA-8-KHA-501',
          vehicleType: 'Truck',
          ownerName: 'Owner 501',
          operatorName: 'Operator 501',
          paperOwnerName: 'Paper 501',
          citizenshipNumber: '45-01-70-001',
          phone: '9800000501',
          branch: 'Birgunj',
          status: 'BLACKLISTED',
          isBlacklisted: true,
          blacklistedReason: 'Penalty pending',
          isDisplaced: true,
          displacedReason: 'Transferred',
          currentTags: ['blacklisted', 'displaced', 'swoyam'],
        },
        {
          id: 502,
          vehicleId: 'V502',
          vehicleNumber: 'NA-8-KHA-502',
          vehicleType: 'Bus',
          ownerName: 'Owner 502',
          status: '',
        },
      ],
    });

    assert.ok(page);
    assert.equal(page.total, 2);
    assert.equal(page.rows[0].status, 'BLACKLISTED');
    assert.equal(page.rows[0].citizenshipNumber, '45-01-70-001');
    assert.equal(page.rows[0].operatorName, 'Operator 501');
    assert.equal(page.rows[0].paperOwnerName, 'Paper 501');
    assert.equal(page.rows[0].isBlacklisted, true);
    assert.equal(page.rows[0].isDisplaced, true);
    assert.equal(page.rows[0].blacklistedReason, 'Penalty pending');
    assert.equal(page.rows[0].displacedReason, 'Transferred');
    assert.deepEqual(page.rows[0].tags, ['blacklisted', 'displaced', 'swoyam']);
    assert.equal(page.rows[1].status, '—');
    assert.notEqual(page.rows[1].status, 'ACTIVE');
  });

  it('normalizes array/items projected responses and triggers legacy fallback source structure (#10)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');

    const arrayPage = normalizeProjectedTqmsMemberRegistryPayload([vehicle]);
    assert.ok(arrayPage);
    assert.equal(arrayPage.total, 1);
    assert.equal(arrayPage.rows[0].vehicleNumber, 'Ba 1 Ja 1234');

    const registrySource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'vehicle', 'tqms', 'components', 'TqmsMemberRegistryPage.tsx'),
      'utf8',
    );
    assert.ok(registrySource.includes('isProjectedEmpty'));
    assert.ok(registrySource.includes('shouldRunLegacy'));
    assert.equal(registrySource.includes('setForceLegacyFallback'), false);
  });
});
