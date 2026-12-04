import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import type { VehicleHistoryEntry, VehicleHistoryChangeType } from '@/features/vehicle/history/types/vehicle-history.types';
import {
  buildVerifiedDistinctKey,
  canonicalizeVehicleNumber,
  findSimilarPhysicalVehicleCandidates,
  linkPhysicalVehicleIdentity,
  matchesBlacklistRecord,
} from '@/features/vehicle/identity';
import { apiClient } from '@/lib/api/client';

const VALID_HISTORY_CHANGE_TYPES = new Set<VehicleHistoryChangeType>([
  'CREATE',
  'UPDATE',
  'DELETE',
  'IDENTITY_CHANGE',
  'VEHICLE_NUMBER_CHANGE',
  'SYNC',
]);

function makeVehicle(overrides: Partial<BillingVehicle> = {}): BillingVehicle {
  return {
    id: 'tqms-new-900',
    tqmsVehicleId: '900',
    tqmsVehicleTypeId: '1',
    vehicleNumber: 'BA-5-KHA-6441',
    vehicleType: 'Medium Truck',
    ownerName: 'Ram Bahadur',
    phone: '9800000001',
    smsPhone: '9800000001',
    ownerAddress: 'Lalitpur',
    branch: 'Loadboard sthaniya',
    fiscalYear: '2082/83',
    billingDate: '2026-12-03',
    periodStart: '',
    periodEnd: '',
    billingMonths: 1,
    company: '',
    companyShare: '',
    rate: '',
    rateDate: '',
    previousPeriod: '',
    remainingPeriod: '',
    resourceContent: {
      VehicleId: '900',
      VehicleNumber: 'BA-5-KHA-6441',
      VehicleType: 'Medium Truck',
      Owners: [
        {
          OwnerId: 501,
          Name: 'Ram Bahadur',
          Phone: '9800000001',
          Type: 'Main Owner',
        },
      ],
    },
    ...overrides,
  };
}

function makeBlacklistRecord(
  overrides: Partial<VehicleBlacklistRecord> = {},
): VehicleBlacklistRecord {
  return {
    id: '13136',
    vehicleId: '300',
    vehicleNumber: 'BA-05-KHA-6441',
    vehicleType: 'Medium Truck',
    ownerName: 'Ram Bahadur',
    phone: '9800000001',
    branch: 'Loadboard sthaniya',
    performedBy: 'admin@test.com',
    isBlacklisted: true,
    blacklistedReason: 'Loan default',
    blacklistedAt: '2026-11-10T10:00:00.000Z',
    blacklistSource: 'tqms',
    tags: ['blacklisted'],
    ...overrides,
  };
}

function makeHistoryEntry(overrides: Partial<VehicleHistoryEntry> = {}): VehicleHistoryEntry {
  return {
    id: 'hist-1',
    vehicleId: '300',
    vehicleNumber: 'BA-05-KHA-6441',
    previousVehicleNumber: 'BA-05-KHA-6441',
    event: 'UPDATE',
    actorName: 'admin',
    remarks: '',
    timestamp: '2026-11-10T10:00:00.000Z',
    raw: {},
    ...overrides,
  };
}

function makeVehicleResource(
  id: string,
  innerOverrides: Record<string, unknown> = {},
  externalOverrides: Record<string, unknown> = {},
): VehicleResourceDocument {
  const innerContent: Record<string, unknown> = {
    VehicleId: '300',
    VehicleNumber: 'BA-05-KHA-6441',
    NormalizedVehicleNumber: 'BA-05-KHA-6441',
    VehicleType: 'Medium Truck',
    sanghBranch: 'Loadboard sthaniya',
    isBlacklisted: true,
    metadata: {
      isBlacklisted: true,
      blacklistedReason: 'Loan default',
      tags: ['swoyam', 'blacklisted'],
    },
    Owners: [
      {
        OwnerId: 501,
        Name: 'Ram Bahadur',
        Phone: '9800000001',
        Type: 'Main Owner',
      },
    ],
    ...innerOverrides,
  };
  const externalContent: Record<string, unknown> = {
    metadata: {
      isBlacklisted: true,
      blacklistedReason: 'Loan default',
      tags: ['swoyam', 'blacklisted'],
    },
    ...externalOverrides,
  };
  return {
    id,
    resource: {
      id: Number(id),
      resource_name: 'VehicleResource',
      inner_content: innerContent,
      external_content: externalContent,
    },
    innerContent,
    externalContent,
  };
}

describe('Vehicle identity resolution & blacklist persistence', () => {
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;
  const originalDelete = apiClient.delete;

  afterEach(() => {
    apiClient.post = originalPost;
    apiClient.put = originalPut;
    apiClient.delete = originalDelete;
  });

  test('canonicalizeVehicleNumber normalizes spacing, case, Nepali digits, and leading zeros', () => {
    assert.equal(canonicalizeVehicleNumber('BA-05-KHA-6441'), 'ba5kha6441');
    assert.equal(canonicalizeVehicleNumber('ba 5 kha 6441'), 'ba5kha6441');
    assert.equal(canonicalizeVehicleNumber('BA-०५-KHA-६४४१'), 'ba5kha6441');
    assert.equal(canonicalizeVehicleNumber('बा ०५ ख ६४४१'), canonicalizeVehicleNumber('बा 5 ख 6441'));
  });

  test('matchesBlacklistRecord blocks deleted & recreated vehicle with new VehicleId and same plate variants', () => {
    const blacklisted = [makeBlacklistRecord({ vehicleId: '300', vehicleNumber: 'BA-05-KHA-6441' })];

    const recreatedSamePlate = makeVehicle({
      tqmsVehicleId: '9999',
      vehicleNumber: 'BA 5 KHA 6441',
    });
    assert.equal(matchesBlacklistRecord(recreatedSamePlate, blacklisted)?.id, '13136');

    const recreatedNepaliDigits = makeVehicle({
      tqmsVehicleId: '9999',
      vehicleNumber: 'BA-०५-KHA-६४४१',
    });
    assert.equal(matchesBlacklistRecord(recreatedNepaliDigits, blacklisted)?.id, '13136');
  });

  test('matchesBlacklistRecord catches historical aliases and skips legitimate fleet siblings', () => {
    const blacklisted = [makeBlacklistRecord({ vehicleId: '300', vehicleNumber: 'BA-5-KHA-6441' })];
    const history = [
      makeHistoryEntry({
        vehicleId: '900',
        vehicleNumber: 'PR-3-01-005-KHA-9999',
        previousVehicleNumber: 'BA-5-KHA-6441',
        raw: {
          knownVehicleIds: ['300', '900'],
          knownCanonicalVehicleNumbers: ['ba5kha6441', 'pr315kha9999'],
        },
      }),
    ];

    const aliasedVehicle = makeVehicle({
      tqmsVehicleId: '901',
      vehicleNumber: 'PR-3-01-005-KHA-9999',
    });
    assert.equal(matchesBlacklistRecord(aliasedVehicle, blacklisted, history)?.id, '13136');

    const fleetSibling = makeVehicle({
      tqmsVehicleId: '777',
      vehicleNumber: 'GA-1-KHA-2222',
    });
    assert.equal(matchesBlacklistRecord(fleetSibling, blacklisted, history), null);
  });

  test('findSimilarPhysicalVehicleCandidates detects edited plate recreation, prioritizes blacklist, and respects distinct verification', () => {
    const tqmsEdited = makeVehicle({
      tqmsVehicleId: '950',
      vehicleNumber: 'PR-3-01-005-KHA-6441',
    });

    const activeResource = makeVehicleResource('444', {
      VehicleId: '444',
      VehicleNumber: 'PR-3-01-005-KHA-6449',
      isBlacklisted: false,
      metadata: { isBlacklisted: false, tags: [] },
    }, {
      metadata: { isBlacklisted: false, tags: [] },
    });

    const blacklistCandidate = makeBlacklistRecord({
      id: '13136',
      vehicleId: '300',
      vehicleNumber: 'BA-5-KHA-6441',
      isBlacklisted: true,
    });

    const candidates = findSimilarPhysicalVehicleCandidates({
      tqmsVehicle: tqmsEdited,
      blacklistRecords: [blacklistCandidate],
      billingResources: [activeResource],
    });

    assert.equal(candidates.length, 2);
    assert.equal(candidates[0]?.isBlacklisted, true);
    assert.equal(candidates[0]?.vehicleId, '300');
    assert.ok(candidates[0]?.reasons.some((reason) => reason.includes('6441')));

    const distinctSet = new Set<string>([
      buildVerifiedDistinctKey(tqmsEdited, candidates[0]!.key),
    ]);
    const filtered = findSimilarPhysicalVehicleCandidates({
      tqmsVehicle: tqmsEdited,
      blacklistRecords: [blacklistCandidate],
      verifiedDistinctKeys: distinctSet,
    });
    assert.equal(filtered.length, 0);
  });

  test('linkPhysicalVehicleIdentity preserves blacklist metadata, records valid history, and NEVER modifies BillResource', async () => {
    const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
    apiClient.put = (async <T,>(path: string, body?: unknown) => {
      calls.push({ method: 'PUT', path, body: body as Record<string, unknown> });
      return undefined as T;
    }) as typeof apiClient.put;
    apiClient.post = (async <T,>(path: string, body?: unknown) => {
      calls.push({ method: 'POST', path, body: body as Record<string, unknown> });
      return {} as T;
    }) as typeof apiClient.post;
    apiClient.delete = (async <T,>(path: string) => {
      calls.push({ method: 'DELETE', path });
      return undefined as T;
    }) as typeof apiClient.delete;

    const existingResource = makeVehicleResource('13136', {
      vehicleUid: 'VUID-300',
      VehicleId: '300',
      VehicleNumber: 'BA-5-KHA-6441',
    });
    const recreatedTqms = makeVehicle({
      tqmsVehicleId: '950',
      vehicleNumber: 'BA-5-KHA-6442',
      resourceContent: {
        VehicleId: '950',
        VehicleNumber: 'BA-5-KHA-6442',
        VehicleType: 'Medium Truck',
        Owners: [
          {
            OwnerId: 501,
            Name: 'Ram Bahadur',
            Phone: '9800000001',
            Type: 'Main Owner',
          },
        ],
      },
    });

    const result = await linkPhysicalVehicleIdentity({
      tqmsVehicle: recreatedTqms,
      existingResource,
      performedBy: 'admin@test.com',
      reason: 'समान धनी तथा मिल्दोजुल्दो नम्बर',
      timestamp: '2026-12-03T11:45:00.000Z',
    });

    assert.equal(result.changeType, 'IDENTITY_CHANGE');
    assert.equal(result.isBlacklisted, true);
    assert.equal(calls.length, 2);

    // Strictly ensure historical BillResource records are NEVER created, updated, or deleted.
    assert.equal(
      calls.some((call) => call.path.includes('BillResource')),
      false,
    );

    const updateCall = calls[0]!;
    assert.equal(updateCall.method, 'PUT');
    assert.equal(updateCall.path, 'update/VehicleResource/13136');
    const updatedInner = updateCall.body?.inner_content as Record<string, unknown>;
    const updatedInnerMeta = updatedInner.metadata as Record<string, unknown>;
    assert.equal(updatedInner.VehicleId, '950');
    assert.equal(updatedInner.VehicleNumber, 'BA-5-KHA-6442');
    assert.equal(updatedInner.isBlacklisted, true);
    assert.equal(updatedInnerMeta.isBlacklisted, true);
    assert.ok((updatedInnerMeta.tags as string[]).includes('blacklisted'));
    assert.ok((updatedInnerMeta.tags as string[]).includes('swoyam'));

    const historyCall = calls[1]!;
    assert.equal(historyCall.method, 'POST');
    assert.equal(historyCall.path, 'vehicles/history/record');
    assert.equal(historyCall.body?.previousVehicleId, '300');
    assert.equal(historyCall.body?.newVehicleId, '950');
    assert.equal(historyCall.body?.previousVehicleNumber, 'BA-5-KHA-6441');
    assert.equal(historyCall.body?.newVehicleNumber, 'BA-5-KHA-6442');
    assert.equal(historyCall.body?.changeType, 'IDENTITY_CHANGE');
    assert.ok(VALID_HISTORY_CHANGE_TYPES.has(historyCall.body?.changeType as VehicleHistoryChangeType));
    assert.match(String(historyCall.body?.reason ?? ''), /^\[IDENTITY_LINK\]/);
  });
});
