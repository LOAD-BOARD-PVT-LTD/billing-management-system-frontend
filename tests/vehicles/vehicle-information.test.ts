import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVehicleInformationRow,
  mergeVehicleInformationRows,
} from '@/features/vehicle/information/utils/merge-vehicle-information';
import type { MemberListRecord } from '@/features/members/model/member';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';

function vehicle(overrides: Partial<TqmsRegistryVehicle> = {}): TqmsRegistryVehicle {
  return {
    id: '101',
    vehicleId: 'V101',
    vehicleNumber: 'NA-6-KHA-1001',
    normalizedVehicleNumber: 'NA6KHA1001',
    vehicleType: 'Truck',
    vehicleOwnerName: 'Ram Bahadur',
    operatorName: 'Operator Ram',
    paperOwnerName: 'Paper Ram',
    phone: '9845000001',
    branch: 'Birgunj',
    status: 'ACTIVE',
    address: 'Birgunj-4',
    citizenshipNumber: '12-34-56',
    isDummyPhoneUsed: false,
    isBlacklisted: false,
    isDisplaced: false,
    tags: ['swoyam'],
    ...overrides,
  };
}

function member(overrides: Partial<MemberListRecord> = {}): MemberListRecord {
  return {
    vehicleId: 'V101',
    vehicleResourceId: '101',
    cacheId: '101',
    memberNumber: 'BRG-101',
    vehicleNumber: 'NA-6-KHA-1001',
    tqmsVehicleType: '10 Wheeler Truck',
    ownerName: 'Ram Bahadur',
    sanchalakName: 'Sanchalak Shyam',
    sawariDhaniName: 'Ram Bahadur',
    paperOwnerName: 'Paper Hari',
    citizenshipNumber: '12-34-56',
    ownerCount: 2,
    phone: '9845000001',
    address: 'Birgunj-4',
    vehicleType: 'ट्रक',
    branchName: 'Birgunj',
    branchCode: 'BRG',
    fiscalYear: '2083/84',
    fiscalYearName: '2083/84',
    billingDate: '2026-08-01',
    periodStart: '2026-07-17',
    expiryDate: '2027-07-16',
    billNumber: 'BRG-0001',
    billIssuer: 'Cashier',
    paidAt: '2026-08-01',
    totalAmount: 1500,
    isActive: true,
    isNew: false,
    isDisplaced: false,
    isBlacklisted: false,
    billingStatus: 'ACTIVE',
    status: 'ACTIVE',
    tags: ['sangh'],
    ...overrides,
  };
}

describe('Vehicle Information row merging & mapping', () => {
  test('merges vehicle and member records with complete fields and deduplicated tags', () => {
    const merged = mergeVehicleInformationRows(
      [vehicle()],
      [
        member({
          isBlacklisted: true,
          blacklistedReason: 'Audit due',
          blacklistedBy: 'admin@sangh.org',
          blacklistSource: 'billing-member',
          isDisplaced: true,
          displacedReason: 'Route shifted',
          displacedBy: 'ops@sangh.org',
        }),
      ],
    );

    assert.equal(merged.length, 1);
    const row = merged[0];
    assert.equal(row.vehicleResourceId, '101');
    assert.equal(row.memberNumber, 'BRG-101');
    assert.equal(row.sanchalakName, 'Sanchalak Shyam');
    assert.equal(row.paperOwnerName, 'Paper Hari');
    assert.equal(row.citizenshipNumber, '12-34-56');
    assert.equal(row.vehicleStatus, 'ACTIVE');
    assert.equal(row.isBlacklisted, true);
    assert.equal(row.blacklistedReason, 'Audit due');
    assert.equal(row.blacklistedBy, 'admin@sangh.org');
    assert.equal(row.blacklistSource, 'billing-member');
    assert.equal(row.isDisplaced, true);
    assert.equal(row.displacedReason, 'Route shifted');
    assert.equal(row.displacedBy, 'ops@sangh.org');
    assert.equal(row.billNumber, 'BRG-0001');
    assert.equal(row.expiryDate, '2027-07-16');
    assert.deepEqual(row.tags, ['swoyam', 'sangh']);
  });

  test('does not falsely merge vehicles sharing a plate when both have distinct non-empty vehicleIds', () => {
    const merged = mergeVehicleInformationRows(
      [vehicle({ id: '101', vehicleId: 'V101', vehicleNumber: 'NA-6-KHA-1001' })],
      [member({ vehicleResourceId: '202', vehicleId: 'V202', vehicleNumber: 'NA-6-KHA-1001', memberNumber: 'BRG-202' })],
      { includeUnmatchedMembers: true },
    );

    assert.equal(merged.length, 2);
    assert.equal(merged[0].vehicleId, 'V101');
    assert.equal(merged[0].membershipStatus, 'NON_MEMBER');
    assert.equal(merged[1].vehicleId, 'V202');
    assert.equal(merged[1].memberNumber, 'BRG-202');
  });

  test('falls back to normalized plate matching when one side lacks vehicleId', () => {
    const merged = mergeVehicleInformationRows(
      [vehicle({ id: '101', vehicleId: '', vehicleNumber: 'NA 6 KHA 1001' })],
      [member({ vehicleResourceId: '', cacheId: '', vehicleId: 'V900', vehicleNumber: 'na-6-kha-1001' })],
    );

    assert.equal(merged.length, 1);
    assert.equal(merged[0].memberNumber, 'BRG-101');
    assert.equal(merged[0].vehicleId, 'V900');
  });

  test('builds non-member rows cleanly when only vehicle record exists', () => {
    const row = buildVehicleInformationRow(
      vehicle({ status: 'INACTIVE', isBlacklisted: true, blacklistedReason: 'TQMS flag' }),
      null,
    );

    assert.equal(row.vehicleStatus, 'INACTIVE');
    assert.equal(row.membershipStatus, 'BLACKLISTED');
    assert.equal(row.isBlacklisted, true);
    assert.equal(row.blacklistedReason, 'TQMS flag');
    assert.equal(row.blacklistSource, 'tqms');
  });

  test('enforces SuperAdmin-only access in the route entry and page component', () => {
    const routeSource = fs.readFileSync(
      path.join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'vehicle-information', 'page.tsx'),
      'utf8',
    );
    const pageSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'vehicle', 'information', 'components', 'VehicleInformationPage.tsx'),
      'utf8',
    );

    assert.ok(routeSource.includes('isSuperAdminRole(session.user.role)'));
    assert.ok(routeSource.includes('<ForbiddenState'));
    assert.ok(pageSource.includes('isSuperAdminRole(user?.role)'));
    assert.ok(pageSource.includes('enabled: isSuperAdmin && !bootstrapLoading'));
    assert.ok(pageSource.includes('if (!isSuperAdmin)'));
  });
});
