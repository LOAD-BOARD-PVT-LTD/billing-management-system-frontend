import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readVehicleResource,
  updateVehicleTags,
} from '@/features/billing/api/vehicle-resource.api';
import {
  createMemberVehicleBlacklist,
  fetchVehicleBlacklist,
  updateVehicleBlacklist,
} from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { apiClient } from '@/lib/api/client';

function resource(id: string, vehicleId: string, vehicleNumber: string) {
  return {
    id,
    resource_name: 'VehicleResource',
    inner_content: {
      VehicleId: vehicleId,
      VehicleNumber: vehicleNumber,
    },
    external_content: null,
  };
}

describe('VehicleResource identity lookup', () => {
  const originalGet = apiClient.get;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.put = originalPut;
  });

  test('resolves directly by TQMS VehicleId without an active-only TQMS search', async () => {
    const calls: string[] = [];
    apiClient.get = async <T>(path: string): Promise<T> => {
      calls.push(String(path));
      return JSON.parse(JSON.stringify([resource('resource-773', '773', 'BA-09-KHA-5555')]));
    };

    const result = await readVehicleResource('773', 'BA-09-KHA-5555');

    assert.equal(result.id, 'resource-773');
    assert.deepEqual(calls, ['search/VehicleResource/VehicleId/773/20']);
  });

  test('falls back to a unique normalized vehicle-number match when the ID differs', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      if (String(path).includes('/VehicleId/')) {
        throw new Error('Request failed (404): No resources found for search query');
      }
      return JSON.parse(JSON.stringify([resource('resource-774', '774', 'BA 09 KHA 5555')]));
    };

    const result = await readVehicleResource('773', 'BA-09-KHA-5555');

    assert.equal(result.id, 'resource-774');
    assert.equal(result.innerContent.VehicleId, '774');
  });

  test('supports lookup by vehicle number alone', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      assert.equal(String(path), 'search/VehicleResource/VehicleNumber/BA-09-KHA-5555/20');
      return JSON.parse(JSON.stringify([resource('resource-774', '774', 'BA-09-KHA-5555')]));
    };

    const result = await readVehicleResource('', 'BA-09-KHA-5555');

    assert.equal(result.innerContent.VehicleId, '774');
  });

  test('reads and updates the exact reconciled cache resource when its ID is supplied', async () => {
    const calls: string[] = [];
    apiClient.get = async <T>(path: string): Promise<T> => {
      calls.push(String(path));
      return resource('cache-774', 'new-tqms-id', 'BA-09-KHA-5555') as T;
    };
    apiClient.put = async <T>(path: string): Promise<T> => {
      calls.push(String(path));
      return undefined as T;
    };

    await updateVehicleTags('new-tqms-id', 'BA-09-KHA-5555', {
      managementTags: ['sangh'],
      customTags: [],
    }, 'cache-774');

    assert.deepEqual(calls, [
      'read/VehicleResource/cache-774',
      'update/VehicleResource/cache-774',
    ]);
  });

  test('falls back to the VehicleResource list when field searches miss an existing bill vehicle', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      if (String(path) === 'read/VehicleResource/all') {
        return JSON.parse(JSON.stringify([
          resource('resource-63646', '63646', 'Ba Pra-03-001-KHA-5642'),
        ]));
      }
      throw new Error('Request failed (404): No resources found for search query');
    };

    const result = await readVehicleResource('63646', 'Ba Pra-03-001-KHA-5642');

    assert.equal(result.id, 'resource-63646');
  });

  test('uses the exact vehicle number to disambiguate duplicate VehicleId search results', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      if (String(path).includes('/VehicleId/')) {
        return JSON.parse(JSON.stringify([
          resource('resource-1', '35903', 'Different-Plate'),
          resource('resource-2', '35903', 'Province-3-53-01-0-2256'),
        ]));
      }
      return JSON.parse(JSON.stringify([
        [resource('resource-2', '35903', 'Province-3-53-01-0-2256')],
        1,
      ]));
    };

    const result = await readVehicleResource('35903', 'Province-3-53-01-0-2256');

    assert.equal(result.id, 'resource-2');
  });

  test('rejects ambiguous vehicle-number matches instead of updating an arbitrary resource', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      if (String(path).includes('/VehicleId/')) {
        throw new Error('Request failed (404): No resources found for search query');
      }
      return JSON.parse(JSON.stringify([
        resource('resource-774', '774', 'BA-09-KHA-5555'),
        resource('resource-775', '775', 'BA 09 KHA 5555'),
      ]));
    };

    await assert.rejects(
      readVehicleResource('773', 'BA-09-KHA-5555'),
      /Multiple VehicleResource records matched/u,
    );
  });

  test('updates the newest resource when a vehicle ID has historical snapshots', async () => {
    let updatedPath = '';
    let updatedInnerContent: Record<string, unknown> | undefined;
    const blacklistedHistory = resource('6305', '36002', 'Ga Pra-15-23-KHA-5555');
    const currentResource = resource('6341', '36002', 'Province-4-15-23-KHA-5555');
    const history = [
      {
        ...blacklistedHistory,
        inner_content: { ...blacklistedHistory.inner_content, isBlacklisted: true },
      },
      resource('6299', '36002', 'Province-4-15-23-KHA-5555'),
      resource('4112', '36002', 'Province-4-15-23-KHA-5555'),
      {
        ...currentResource,
        inner_content: {
          ...currentResource.inner_content,
          VehicleType: 'Container 6 Wheeler 20 ft',
        },
        external_content: { createdTime: '2026-11-03T11:33:15Z' },
      },
    ];
    apiClient.get = async <T>(): Promise<T> => JSON.parse(JSON.stringify([history, history.length]));
    apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
      updatedPath = path;
      updatedInnerContent = (body as { inner_content: Record<string, unknown> }).inner_content;
      return undefined as T;
    };

    await createMemberVehicleBlacklist({
      vehicleId: '36002',
      vehicleNumber: 'Ga Pra-15-23-KHA-5555',
      blacklistedReason: 'Test',
      at: '2026-11-06T10:00:00.000Z',
      performedBy: null,
    });

    assert.equal(updatedPath, 'update/VehicleResource/6341');
    assert.equal(updatedInnerContent?.VehicleType, 'Container 6 Wheeler 20 ft');
    assert.equal(updatedInnerContent?.isBlacklisted, true);
  });

  test('uses the highest numeric resource ID when history records lack timestamps', async () => {
    apiClient.get = async <T>(): Promise<T> => JSON.parse(JSON.stringify([
      resource('6299', '36002', 'Ga Pra-15-23-KHA-5555'),
      resource('6341', '36002', 'Ga Pra-15-23-KHA-5555'),
    ]));

    const result = await readVehicleResource('36002', 'Ga Pra-15-23-KHA-5555');

    assert.equal(result.id, '6341');
  });

  test('reads blacklisted vehicles from members/list?tab=all_blacklisted without N+1 VehicleId refetches and classifies by memberNumber', async () => {
    const calledPaths: string[] = [];
    apiClient.get = async <T>(path: string): Promise<T> => {
      calledPaths.push(path);
      assert.equal(path, 'members/list?tab=all_blacklisted&fiscalYear=2083%2F84&page=1&pageSize=50');
      return JSON.parse(JSON.stringify({
        fiscalYear: '2083/84',
        tab: 'all_blacklisted',
        total: 2,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        rows: [
          {
            id: 11675,
            memberNumber: '',
            vehicleId: '36062',
            vehicleNumber: 'State-4-E-AA-5699',
            vehicleType: 'Bussy',
            tqmsVehicleType: 'Container 10 Wheeler 17 Ton',
            ownerName: 'Ram Bahadur',
            sanchalakName: '',
            status: 'BLACKLISTED',
            validUntil: '2026-12-15',
            phone: '9800000001',
            email: '',
            address: '',
            registrationDate: '',
            isDisplaced: false,
            isBlacklisted: true,
            blacklistSource: 'billing-member',
            currentTags: ['blacklisted', 'swoyam'],
          },
          {
            id: 10957,
            memberNumber: 'LOADBOAR-MAIN-75',
            vehicleId: '36099',
            vehicleNumber: 'State-2-H1-OO-4545',
            vehicleType: 'Bus EV',
            tqmsVehicleType: '20 chakkey truck malbahak',
            ownerName: 'aashika dhakal',
            sanchalakName: 'aashika dhakal',
            status: 'BLACKLISTED',
            validUntil: '2026-11-26',
            phone: '9847039621',
            email: '',
            address: '',
            registrationDate: '2026-12-01',
            isDisplaced: true,
            isBlacklisted: true,
            blacklistSource: 'tqms',
            currentTags: ['blacklisted', 'displaced'],
          },
        ],
      }));
    };

    const records = await fetchVehicleBlacklist(undefined, 'Loadboard sthaniya', '2083/84');

    assert.equal(records.length, 2);
    const nonBilling = records.find((record) => record.id === '11675');
    const billingMember = records.find((record) => record.id === '10957');
    assert.ok(nonBilling);
    assert.ok(billingMember);
    assert.equal(nonBilling.vehicleId, '36062');
    assert.equal(nonBilling.vehicleNumber, 'State-4-E-AA-5699');
    assert.equal(nonBilling.ownerName, 'Ram Bahadur');
    assert.equal(nonBilling.phone, '9800000001');
    assert.equal(nonBilling.isBlacklisted, true);
    assert.equal(nonBilling.blacklistSource, 'tqms');
    assert.deepEqual(nonBilling.tags, ['blacklisted', 'swoyam']);
    assert.equal(billingMember.blacklistSource, 'billing-member');
    assert.deepEqual(calledPaths, ['members/list?tab=all_blacklisted&fiscalYear=2083%2F84&page=1&pageSize=50']);
  });

  test('paginates through members/list all_blacklisted pages and deduplicates matching vehicles', async () => {
    const calledPaths: string[] = [];
    apiClient.get = async <T>(path: string): Promise<T> => {
      calledPaths.push(path);
      if (path.includes('page=1')) {
        return JSON.parse(JSON.stringify({
          fiscalYear: '2083/84',
          tab: 'all_blacklisted',
          total: 2,
          page: 1,
          pageSize: 50,
          totalPages: 2,
          rows: [
            {
              id: 1001,
              vehicleId: '36002',
              vehicleNumber: 'Ga Pra-15-23-KHA-5555',
              vehicleType: 'Truck',
              ownerName: 'Owner One',
              phone: '9800000002',
              status: 'BLACKLISTED',
              isBlacklisted: true,
              blacklistedAt: '2026-11-01T10:00:00.000Z',
              currentTags: ['blacklisted'],
            },
          ],
        }));
      }
      assert.equal(path, 'members/list?tab=all_blacklisted&fiscalYear=2083%2F84&page=2&pageSize=50');
      return JSON.parse(JSON.stringify({
        fiscalYear: '2083/84',
        tab: 'all_blacklisted',
        total: 2,
        page: 2,
        pageSize: 50,
        totalPages: 2,
        rows: [
          {
            id: 1002,
            vehicleId: '36002',
            vehicleNumber: 'Ga Pra-15-23-KHA-5555',
            vehicleType: 'Truck',
            ownerName: 'Owner One',
            phone: '9800000002',
            status: 'BLACKLISTED',
            isBlacklisted: true,
            blacklistedAt: '2026-11-03T10:00:00.000Z',
            currentTags: ['blacklisted'],
          },
        ],
      }));
    };

    const records = await fetchVehicleBlacklist(undefined, 'Loadboard sthaniya', '2083/84');

    assert.equal(calledPaths.length, 2);
    assert.equal(records.length, 1);
    assert.equal(records[0].id, '1002');
  });

  test('loads blacklisted vehicles marked only with status: "BLACKLISTED" in members/list', async () => {
    apiClient.get = async <T>(path: string): Promise<T> => {
      assert.equal(path, 'members/list?tab=all_blacklisted&fiscalYear=2083%2F84&page=1&pageSize=50');
      return JSON.parse(JSON.stringify({
        fiscalYear: '2083/84',
        tab: 'all_blacklisted',
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        rows: [
          {
            id: 6306,
            vehicleId: '36003',
            vehicleNumber: 'KO-1-KHA-2222',
            vehicleType: 'Bus',
            ownerName: '',
            status: 'BLACKLISTED',
          },
        ],
      }));
    };

    const records = await fetchVehicleBlacklist(undefined, '', '2083/84');

    assert.equal(records.length, 1);
    assert.equal(records[0].id, '6306');
    assert.equal(records[0].isBlacklisted, true);
    assert.equal(records[0].blacklistSource, 'tqms');
  });

  test('writes blacklist status where the blacklist search can find it', async () => {
    let updatedInnerContent: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => (
      JSON.parse(JSON.stringify([resource('resource-773', '773', 'BA-09-KHA-5555')]))
    );
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      const request = body as { inner_content: Record<string, unknown> };
      updatedInnerContent = request.inner_content;
      return undefined as T;
    };

    await createMemberVehicleBlacklist({
      vehicleId: '773',
      vehicleNumber: 'BA-09-KHA-5555',
      blacklistedReason: 'Test',
      at: '2026-10-30T10:00:00.000Z',
      performedBy: null,
    });

    assert.equal(updatedInnerContent?.isBlacklisted, true);
    assert.equal(updatedInnerContent?.status, 'BLACKLISTED');
    assert.equal(
      (updatedInnerContent?.metadata as Record<string, unknown>).isBlacklisted,
      undefined,
    );
  });

  test('stores a required removal reason when removing a vehicle from the blacklist', async () => {
    let updatedInnerContent: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => (
      JSON.parse(JSON.stringify([{
        ...resource('resource-773', '773', 'BA-09-KHA-5555'),
        inner_content: {
          ...resource('resource-773', '773', 'BA-09-KHA-5555').inner_content,
          status: 'BLACKLISTED',
          isBlacklisted: true,
          metadata: {
            tags: ['blacklisted'],
            blacklistedReason: 'Old reason',
            blacklistedAt: '2026-10-30T10:00:00.000Z',
          },
        },
      }]))
    );
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      const request = body as { inner_content: Record<string, unknown> };
      updatedInnerContent = request.inner_content;
      return undefined as T;
    };

    await updateVehicleBlacklist({
      vehicleId: '773',
      vehicleNumber: 'BA-09-KHA-5555',
      metadata: {
        isBlacklisted: false,
        blacklistedReason: null,
        blacklistedAt: null,
        blacklistRemovalReason: 'Cleared outstanding dues',
        tags: ['blacklisted'],
      },
      performedBy: 'admin@example.com',
    });

    const metadata = updatedInnerContent?.metadata as Record<string, unknown>;
    assert.equal(updatedInnerContent?.isBlacklisted, false);
    assert.equal(updatedInnerContent?.status, undefined);
    assert.equal(metadata.blacklistRemovalReason, 'Cleared outstanding dues');
    assert.equal(metadata.blacklistedReason, null);
    assert.deepEqual(metadata.tags, []);
  });
});
