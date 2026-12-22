import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import type { BillingVehicle } from '@/features/billing/model/types';
import { parseTqmsVehicleSearchMatches } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import {
  buildReconciliationFingerprint,
  compareVehiclesForReconciliation,
  isOwnerIdentityReconciliationDiff,
  isOwnerReconciliationDiff,
  mapEvaluatedSimilarCandidates,
  resolveV2CommitDecision,
} from '@/features/reconciliation';
import { canonicalizeVehicleNumber } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';
import { confirmedVehicleNumberMatches } from '@/lib/receipts/vehicle-number-change-confirmation-state';
import {
  assertOwnerResolutionInput,
  platesRepresentSameRegistration,
} from '@/lib/receipts/vehicle-owner-resolution';

function makeVehicle(overrides: Partial<BillingVehicle> = {}): BillingVehicle {
  return {
    id: '100',
    vehicleResourceId: '100',
    tqmsVehicleId: '500',
    tqmsVehicleTypeId: '7',
    vehicleNumber: 'Province-1-01-02-CHA-1234',
    vehicleType: 'Bus',
    ownerName: 'Ram Bahadur',
    phone: '9841000001',
    smsPhone: '9841000001',
    ownerAddress: 'Biratnagar',
    branch: 'Koshi Sangh',
    fiscalYear: '',
    billingDate: '',
    periodStart: '',
    periodEnd: '',
    billingMonths: 0,
    company: '',
    companyShare: '',
    rate: '',
    rateDate: '',
    previousPeriod: '',
    remainingPeriod: '',
    resourceContent: {
      VehicleId: '500',
      VehicleNumber: 'Province-1-01-02-CHA-1234',
      VehicleType: 'Bus',
      Owners: [
        { Name: 'Ram Bahadur', Phone: '9841000001', Address: 'Biratnagar', SanghBranch: 'Koshi Sangh' },
      ],
    },
    ...overrides,
  };
}

describe('Plate normalization aligned with narayani-plate', () => {
  test('normalizes Province-1 <-> Ko Pra, dotted, shorthand, and Devanagari forms identically', () => {
    const p1Variants = [
      'Province-1-01-02-CHA-1234',
      'Province 1 1 2 CHA 1234',
      'Ko Pra 01-02-CHA-1234',
      'Ko.Pra-01-02-CHA-1234',
      'Ko. Pra. 1 2 CHA 1234',
      'Ko.Pra01-02-CHA-1234',
      'P.1-01-02-CHA-1234',
      'Pr.1-01-02-CHA-1234',
      'PRA1-01-02-CHA-1234',
      'PRA01-01-02-CHA-1234',
      'PRO1-01-02-CHA-1234',
      'PR1-01-02-CHA-1234',
      'KOP-01-02-CHA-1234',
      'NO1-01-02-CHA-1234',
      'State-1-1-2-CHA-1234',
      'Pradesh-1-1-2-CHA-1234',
      'Pradesh No. 1 1 2 CHA 1234',
      'को प्र ०१-०२-च-१२३४',
      'को.प्र.०१-०२-च-१२३४',
      'को.प्र०१-०२-च-१२३४',
      'प्रदेश १ ०१-०२-च-१२३४',
      'प्रदेश नं. १ १-२-च-१२३४',
      'प्र १ ०१-०२-च-१२३४',
      'प्र१-०१-०२-च-१२३४',
      'कोशी प्रदेश 01-02-च-1234',
    ];

    const expected = 'province112cha1234';
    for (const variant of p1Variants) {
      assert.equal(canonicalizeVehicleNumber(variant), expected, `Failed for: ${variant}`);
    }
  });

  test('normalizes P2–P7 English, shorthand, dotted, and Devanagari forms with category letters', () => {
    const groups: Array<[string, string[]]> = [
      ['province2210pa9999', [
        'Province-2-02-10-PA-9999',
        'Ma Pra 2-10-PA-9999',
        'Madhesh Pradesh 02-10-PA-9999',
        'P.2-2-10-PA-9999',
        'Pr.2-2-10-PA-9999',
        'PRA02-2-10-PA-9999',
        'PRO2-2-10-PA-9999',
        'NO2-2-10-PA-9999',
        'MAP-2-10-PA-9999',
        'म.प्र.०२-१०-प-९९९९',
        'प्रदेश २ २-१०-प-९९९९',
      ]],
      ['province3125ja4321', [
        'Province-3-01-025-JA-4321',
        'Ba Pra 01-025-JA-4321',
        'Bagmati Pradesh 1-25-JA-4321',
        'P.3-1-25-JA-4321',
        'PR3-1-25-JA-4321',
        'PRA3-1-25-JA-4321',
        'BAP-1-25-JA-4321',
        'बा.प्र.०१-०२५-ज-४३२१',
        'प्रदेश ३ १-२५-ज-४३२१',
      ]],
      ['province41523kha5555', [
        'Province-4-15-23-KHA-5555',
        'Ga Pra 15-23-KHA-5555',
        'Gandaki Pradesh 15 23 KHA 5555',
        'P.4-15-23-KHA-5555',
        'PRO4-15-23-KHA-5555',
        'GAP-15-23-KHA-5555',
        'ग.प्र.१५-२३-ख-५५५५',
        'प्र ४ १५-२३-ख-५५५५',
      ]],
      ['province511jha7777', [
        'Province-5-01-001-JHA-7777',
        'Lu Pra 01-001-JHA-7777',
        'Lumbini Pradesh 1-1-JHA-7777',
        'PRA05-1-1-JHA-7777',
        'LUP-1-1-JHA-7777',
        'लु.प्र.०१-००१-झ-७७७७',
      ]],
      ['province621ga1111', [
        'Province-6-02-001-GA-1111',
        'Ka Pra 02-001-GA-1111',
        'Karnali Pradesh 2-1-GA-1111',
        'PR6-2-1-GA-1111',
        'KAP-2-1-GA-1111',
        'क.प्र.०२-००१-ग-११११',
      ]],
      ['province712ka8888', [
        'Province-7-01-002-KA-8888',
        'Su Pa Pra 01-002-KA-8888',
        'Sudurpashchim Pradesh 1-2-KA-8888',
        'SUP-1-2-KA-8888',
        'SUPA-1-2-KA-8888',
        'P.7-1-2-KA-8888',
        'NO7-1-2-KA-8888',
        'सु.प.प्र.०१-००२-क-८८८८',
      ]],
    ];

    for (const [expected, variants] of groups) {
      for (const variant of variants) {
        assert.equal(canonicalizeVehicleNumber(variant), expected, `Failed for: ${variant}`);
      }
    }
  });

  test('keeps 4-token zonal Koshi/Bagmati distinct from 5-token provincial Ko Pra/Ba Pra', () => {
    const zonalKoshi = canonicalizeVehicleNumber('Koshi-23-KHA-5555');
    const zonalKoShort = canonicalizeVehicleNumber('KO-23-KHA-5555');
    const zonalKoshiDev = canonicalizeVehicleNumber('कोशी-२३-ख-५५५५');
    const provKoshi = canonicalizeVehicleNumber('Ko Pra 1-23-KHA-5555');
    const provP1 = canonicalizeVehicleNumber('Province-1-1-23-KHA-5555');

    assert.equal(zonalKoshi, 'ko23kha5555');
    assert.equal(zonalKoShort, zonalKoshi);
    assert.equal(zonalKoshiDev, zonalKoshi);
    assert.equal(provKoshi, 'province1123kha5555');
    assert.equal(provP1, provKoshi);
    assert.notEqual(zonalKoshi, provKoshi);

    assert.notEqual(
      canonicalizeVehicleNumber('Bagmati-23-KHA-5555'),
      canonicalizeVehicleNumber('Province-3-1-23-KHA-5555'),
    );
  });

  test('receipt plate confirmation helpers work cleanly without dead server imports', () => {
    assert.equal(
      confirmedVehicleNumberMatches('Province-1-01-02-CHA-1234', 'Ko. Pra. 1-2-CHA-1234'),
      true,
    );
    assert.equal(
      confirmedVehicleNumberMatches('Koshi-23-KHA-5555', 'Ko Pra 1-23-KHA-5555'),
      false,
    );
    assert.equal(
      confirmedVehicleNumberMatches('---', '   '),
      false,
    );
    assert.equal(
      platesRepresentSameRegistration('Province-1-01-02-CHA-1234', 'को प्र ०१-०२-च-१२३४'),
      true,
    );
    assert.throws(
      () => assertOwnerResolutionInput({
        oldPlate: 'Koshi-23-KHA-5555',
        currentPlate: 'Ko Pra 1-23-KHA-5555',
        action: 'KEEP_EXISTING_MEMBER',
        reason: '',
      }),
      /NUMBER_CHANGE_REASON_REQUIRED/,
    );
    assert.doesNotThrow(
      () => assertOwnerResolutionInput({
        oldPlate: 'Province-1-01-02-CHA-1234',
        currentPlate: 'Ko Pra 1-2-CHA-1234',
        action: 'KEEP_EXISTING_MEMBER',
        reason: '',
      }),
    );
  });

  test('reconciliation comparison, fingerprint, and TQMS search recognize Province-1 <-> Ko Pra equivalence', () => {
    const billing = makeVehicle({ vehicleNumber: 'Province-1-01-02-CHA-1234' });
    const tqms = makeVehicle({
      vehicleNumber: 'Ko Pra 01-02-CHA-1234',
      resourceContent: {
        ...billing.resourceContent,
        VehicleNumber: 'Ko Pra 01-02-CHA-1234',
      },
    });
    const diffs = compareVehiclesForReconciliation(billing, tqms);
    const plateDiff = diffs.find((d) => d.key === 'vehicleNumber');
    assert.equal(plateDiff?.isChanged, false);
    assert.equal(
      buildReconciliationFingerprint(billing.resourceContent),
      buildReconciliationFingerprint(tqms.resourceContent),
    );

    const searchMatches = parseTqmsVehicleSearchMatches({
      Data: {
        cache_results: [{
          cache_id: '100',
          VehicleId: '500',
          VehicleNumber: 'Province-1-01-02-CHA-1234',
          VehicleType: 'Bus',
          Owners: [{ Name: 'Ram Bahadur', Phone: '9841000001' }],
        }],
        tqms_results: [{
          VehicleId: '500',
          VehicleNumber: 'Ko Pra 01-02-CHA-1234',
          VehicleType: 'Bus',
          Owners: [{ Name: 'Ram Bahadur', Phone: '9841000001' }],
        }],
      },
    }, 'को.प्र.०१-०२-च-१२३४');
    assert.equal(searchMatches.length, 1);
    assert.equal(searchMatches[0]?.cacheId, '100');
  });
});

describe('Owner reconciliation diff keys and V2 commit decision mapping', () => {
  test('isOwnerReconciliationDiff and isOwnerIdentityReconciliationDiff handle ownerPhone, sanchalak, ownerIdentity, and paperOwner', () => {
    const ownerDiffs = [
      { key: 'ownerPhone', label: 'धनीको फोन', billingValue: '9800000001', tqmsValue: '9800000002', isChanged: true },
      { key: 'sanchalak', label: 'संचालक विवरण', billingValue: 'Hari', tqmsValue: 'Sita', isChanged: true },
      { key: 'ownerIdentity', label: 'धनी पहिचान', billingValue: '10', tqmsValue: '20', isChanged: true },
      { key: 'paperOwner', label: 'कागजी धनी', billingValue: 'A', tqmsValue: 'B', isChanged: true },
    ];

    for (const diff of ownerDiffs) {
      assert.equal(isOwnerReconciliationDiff(diff), true, `Expected owner diff for ${diff.key}`);
    }

    assert.equal(isOwnerIdentityReconciliationDiff(ownerDiffs[0]), false);
    assert.equal(isOwnerIdentityReconciliationDiff(ownerDiffs[1]), true);
    assert.equal(isOwnerIdentityReconciliationDiff(ownerDiffs[2]), true);
    assert.equal(isOwnerIdentityReconciliationDiff(ownerDiffs[3]), true);
    assert.equal(
      isOwnerReconciliationDiff({ key: 'vehicleNumber', label: 'सवारी नम्बर', billingValue: 'A', tqmsValue: 'B', isChanged: true }),
      false,
    );
  });

  test('resolveV2CommitDecision sets UPDATE_TQMS and ownerChangeType for ownerPhone/sanchalak/ownerIdentity/paperOwner', () => {
    const phoneCommit = resolveV2CommitDecision({
      option: 'UPDATE_TQMS',
      ownerChangeType: null,
      diffs: [{ key: 'ownerPhone', label: 'धनीको फोन', billingValue: '9801', tqmsValue: '9802', isChanged: true }],
    });
    assert.deepEqual(phoneCommit, { decision: 'UPDATE_TQMS', ownerChangeType: 'NAME_CORRECTION' });

    const sanchalakOnlyCommit = resolveV2CommitDecision({
      option: null,
      ownerChangeType: 'OWNERSHIP_TRANSFER',
      diffs: [{ key: 'sanchalak', label: 'संचालक विवरण', billingValue: 'A', tqmsValue: 'B', isChanged: true }],
    });
    assert.deepEqual(sanchalakOnlyCommit, { decision: 'UPDATE_TQMS', ownerChangeType: 'OWNERSHIP_TRANSFER' });

    const paperOwnerCommit = resolveV2CommitDecision({
      option: 'UPDATE_TQMS',
      ownerChangeType: null,
      diffs: [{ key: 'paperOwner', label: 'कागजी धनी', billingValue: 'Old', tqmsValue: 'New', isChanged: true }],
    });
    assert.deepEqual(paperOwnerCommit, { decision: 'UPDATE_TQMS', ownerChangeType: 'NAME_CORRECTION' });

    const identityCommit = resolveV2CommitDecision({
      option: 'UPDATE_TQMS',
      ownerChangeType: null,
      diffs: [{ key: 'ownerIdentity', label: 'धनी पहिचान', billingValue: '1', tqmsValue: '2', isChanged: true }],
    });
    assert.deepEqual(identityCommit, { decision: 'UPDATE_TQMS', ownerChangeType: 'NAME_CORRECTION' });

    const keepCommit = resolveV2CommitDecision({
      option: 'KEEP_BILLING',
      ownerChangeType: null,
      diffs: [{ key: 'ownerPhone', label: 'धनीको फोन', billingValue: '9801', tqmsValue: '9802', isChanged: true }],
    });
    assert.deepEqual(keepCommit, { decision: 'KEEP_BILLING', ownerChangeType: null });
  });
});

describe('mapEvaluatedSimilarCandidates', () => {
  test('parses reasons[], matchReason, blacklistedReason, vehicleType, branch, and score', () => {
    const mapped = mapEvaluatedSimilarCandidates([
      {
        vehicleResourceId: '401',
        tqmsVehicleId: '9001',
        vehicleNumber: 'KA-9-BA-0204',
        vehicleType: 'Truck',
        ownerName: 'Ram Bahadur',
        phone: '9841000001',
        branch: 'Narayani Sangh',
        isBlacklisted: true,
        blacklistedReason: 'Unpaid dues',
        score: 88,
        matchReason: 'TRAILING_4_DIGITS_AND_OWNER_SIGNAL',
      },
      {
        resourceId: '402',
        vehicleId: '9002',
        vehicleNumber: 'Province-1-01-02-CHA-1234',
        vehicle_type: 'Bus',
        owner_name: 'Sita Sharma',
        phone: '9800000002',
        sanghBranch: 'Koshi Sangh',
        source: 'billing-resource',
        isBlacklisted: false,
        blacklisted_reason: null,
        score: 72,
        reasons: ['समान फोन नम्बर', 'TRAILING_4_DIGITS_AND_OWNER_SIGNAL'],
        matchReason: 'TRAILING_4_DIGITS_AND_OWNER_SIGNAL',
      },
    ]);

    assert.equal(mapped.length, 2);
    assert.equal(mapped[0]?.source, 'blacklist');
    assert.equal(mapped[0]?.isBlacklisted, true);
    assert.equal(mapped[0]?.blacklistedReason, 'Unpaid dues');
    assert.equal(mapped[0]?.vehicleType, 'Truck');
    assert.equal(mapped[0]?.branch, 'Narayani Sangh');
    assert.equal(mapped[0]?.score, 88);
    assert.deepEqual(mapped[0]?.reasons, ['TRAILING_4_DIGITS_AND_OWNER_SIGNAL']);

    assert.equal(mapped[1]?.source, 'billing-resource');
    assert.equal(mapped[1]?.isBlacklisted, false);
    assert.equal(mapped[1]?.blacklistedReason, null);
    assert.equal(mapped[1]?.vehicleType, 'Bus');
    assert.equal(mapped[1]?.branch, 'Koshi Sangh');
    assert.equal(mapped[1]?.score, 72);
    assert.deepEqual(mapped[1]?.reasons, ['समान फोन नम्बर', 'TRAILING_4_DIGITS_AND_OWNER_SIGNAL']);
  });
});
