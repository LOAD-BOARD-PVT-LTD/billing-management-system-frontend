import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  fetchMembersByCategory,
  fetchMembersSummary,
  parseMembersDirectoryPayload,
  resolveMembersWithDirectory,
} from '@/features/members/api/members-directory.api';
import { normalizeMembersProjectedListPayload } from '@/features/members/api/members-projected.api';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { MemberColumnMenu } from '@/features/members/components/MemberColumnMenu';
import { MembersTable } from '@/features/members/components/MembersTable';
import { MemberStatusBadge } from '@/features/members/components/MemberStatusBadge';
import type { MemberListRecord } from '@/features/members/model/member';
import { isActiveMemberRecord, type MemberCounts } from '@/features/members/utils/member-calculations';
import {
  DEFAULT_MEMBER_COLUMNS,
  MEMBER_COLUMN_OPTIONS,
  REQUIRED_MEMBER_COLUMNS,
} from '@/features/members/utils/member-table-columns';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

const originalGet = apiClient.get;

afterEach(() => {
  apiClient.get = originalGet;
});

function sampleMember(overrides: Partial<MemberListRecord> = {}): MemberListRecord {
  return {
    vehicleId: '101',
    memberNumber: 'ORG-MAIN-0001',
    vehicleNumber: 'NA-6-KHA-1001',
    tqmsVehicleType: 'Truck',
    ownerName: 'Ram Bahadur',
    sanchalakName: '',
    sawariDhaniName: 'Ram Bahadur',
    ownerCount: 1,
    phone: '9845000001',
    email: 'ram@example.org',
    address: 'Hetauda-4',
    registrationDate: '2026-07-20',
    vehicleType: 'ट्रक',
    branchName: 'Main Branch',
    branchCode: 'MAIN',
    fiscalYear: '2083/84',
    fiscalYearName: '2083/84',
    billingDate: '2026-07-20',
    periodStart: '2026-07-20',
    expiryDate: '2026-08-19',
    billNumber: 'MAIN.001',
    billIssuer: 'Admin',
    paidAt: '2026-07-20T10:00:00Z',
    totalAmount: 500,
    isActive: true,
    isNew: false,
    isDisplaced: false,
    isBlacklisted: false,
    billingStatus: 'ACTIVE',
    status: 'ACTIVE',
    ...overrides,
  };
}

const sampleCounts: MemberCounts = {
  total: 1,
  active: 1,
  new: 0,
  inactive: 0,
  displaced: 0,
  blacklisted: 0,
  nonMemberBlacklisted: 0,
};

describe('Members columns (स्तम्भ), branch removal & /api/v1/members directory integration', () => {
  test('MemberStatusBadge renders the blacklist status only once', () => {
    const html = renderComponentHtml(createElement(MemberStatusBadge, {
      status: 'BLACKLISTED',
      billingStatus: 'BLACKLISTED',
      isBlacklisted: true,
    }));

    assert.equal((html.match(/कालोसूची/g) ?? []).length, 1);
    assertContainsText(html, 'निष्क्रिय');
  });

  test('MemberStatusBadge renders active membership as a green success badge', () => {
    const html = renderComponentHtml(createElement(MemberStatusBadge, {
      status: 'ACTIVE',
      billingStatus: 'ACTIVE',
    }));

    assertContainsText(html, 'सक्रिय');
    assertContainsText(html, 'data-badge="success"');
    assertContainsText(html, 'bg-success');
    assertContainsText(html, 'text-success-foreground');
  });

  test('MemberStatusBadge and MembersTable render विस्थापित (displaced) as an amber pill with flag icon alongside base status', () => {
    const activeDisplacedHtml = renderComponentHtml(createElement(MemberStatusBadge, {
      status: 'DISPLACED',
      billingStatus: 'ACTIVE',
      isDisplaced: true,
    }));

    assert.equal((activeDisplacedHtml.match(/विस्थापित/g) ?? []).length, 1);
    assertContainsText(activeDisplacedHtml, 'सक्रिय');
    assertContainsText(activeDisplacedHtml, 'bg-amber-50');
    assertContainsText(activeDisplacedHtml, 'border-amber-300');
    assertContainsText(activeDisplacedHtml, 'text-amber-800');
    assertContainsText(activeDisplacedHtml, 'fill-current');

    const inactiveDisplacedHtml = renderComponentHtml(createElement(MemberStatusBadge, {
      status: 'DISPLACED',
      billingStatus: 'DISPLACED',
      isDisplaced: true,
    }));
    assert.equal((inactiveDisplacedHtml.match(/विस्थापित/g) ?? []).length, 1);
    assertContainsText(inactiveDisplacedHtml, 'निष्क्रिय');

    const tableHtml = renderComponentHtml(
      createElement(MembersTable, {
        records: [sampleMember({
          status: 'DISPLACED',
          billingStatus: 'ACTIVE',
          isDisplaced: true,
        })],
        isLoading: false,
        isSaving: false,
        displacedTaggingEnabled: true,
        error: null,
        page: 1,
        pageSize: 10,
        total: 1,
        visibleColumns: DEFAULT_MEMBER_COLUMNS,
        onPageChange: () => {},
        onView: () => {},
        onTagDisplaced: () => {},
        onRemoveDisplaced: () => {},
        onTagBlacklist: () => {},
        onRemoveBlacklist: () => {},
        onOpenBlacklist: () => {},
        onRetry: () => {},
      }),
    );

    assertContainsText(tableHtml, 'विस्थापित');
    assertContainsText(tableHtml, 'सक्रिय');
    assertContainsText(tableHtml, 'bg-amber-50');

    const projected = normalizeMembersProjectedListPayload({
      rows: [
        {
          vehicleId: 'v-1',
          vehicleNumber: 'NA-6-KHA-2964',
          ownerName: 'Sindhu Bikas Bank',
          status: 'DISPLACED',
          isDisplaced: true,
          isActive: true,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
    });
    assert.equal(projected?.rows[0]?.isDisplaced, true);
    assert.equal(projected?.rows[0]?.billingStatus, 'ACTIVE');
  });

  test('MEMBER_COLUMN_OPTIONS matches updated columns (including email, branchName, actions) and configures defaults cleanly', () => {
    assert.deepEqual(
      MEMBER_COLUMN_OPTIONS.map((column) => ({
        id: column.id,
        label: column.label,
        defaultVisible: column.defaultVisible,
        required: column.required,
      })),
      [
        { id: 'vehicleId', label: 'सदस्य नं.', defaultVisible: true, required: true },
        { id: 'member', label: 'नाम', defaultVisible: true, required: true },
        { id: 'vehicle', label: 'सवारी नं.', defaultVisible: true, required: true },
        { id: 'vehicleType', label: 'सवारी प्रकार', defaultVisible: true, required: false },
        { id: 'status', label: 'स्थिति', defaultVisible: true, required: true },
        { id: 'tags', label: 'ट्याग', defaultVisible: true, required: false },
        { id: 'lastPayment', label: 'समाप्ति मिति', defaultVisible: true, required: true },
        { id: 'phone', label: 'फोन नं.', defaultVisible: true, required: false },
        { id: 'email', label: 'इमेल', defaultVisible: true, required: false },
        { id: 'address', label: 'ठेगाना', defaultVisible: true, required: false },
        { id: 'branchName', label: 'शाखा', defaultVisible: true, required: false },
        { id: 'registrationDate', label: 'दर्ता मिति', defaultVisible: true, required: false },
        { id: 'actions', label: 'कार्य', defaultVisible: true, required: false },
      ],
    );

    assert.deepEqual(DEFAULT_MEMBER_COLUMNS, [
      'vehicleId',
      'member',
      'vehicle',
      'vehicleType',
      'status',
      'tags',
      'lastPayment',
      'phone',
      'email',
      'address',
      'branchName',
      'registrationDate',
      'actions',
    ]);
    assert.deepEqual(REQUIRED_MEMBER_COLUMNS, [
      'vehicleId',
      'member',
      'vehicle',
      'status',
      'lastPayment',
    ]);
  });

  test('MemberColumnMenu & MembersTable render selectable email, branchName, and actions columns cleanly', () => {
    const longMemberName = 'SindhuBikasBankLimitedWithoutSpaces';
    const menuHtml = renderComponentHtml(
      createElement(MemberColumnMenu, {
        visibleColumns: DEFAULT_MEMBER_COLUMNS,
        onApply: () => {},
      }),
    );
    assertContainsText(menuHtml, 'स्तम्भ');
    const menuSource = readWorkspaceFile('features', 'members', 'components', 'MemberColumnMenu.tsx');
    assert.ok(menuSource.includes('MEMBER_COLUMN_OPTIONS'));

    const tableHtml = renderComponentHtml(
      createElement(MembersTable, {
        records: [sampleMember({
          tags: ['swoyam', 'VIP'],
          ownerName: longMemberName,
          sawariDhaniName: longMemberName,
          sanchalakName: 'Sanchalak Person',
          paperOwnerName: 'Paper Owner Person',
        })],
        isLoading: false,
        isSaving: false,
        displacedTaggingEnabled: true,
        error: null,
        page: 1,
        pageSize: 10,
        total: 1,
        visibleColumns: DEFAULT_MEMBER_COLUMNS,
        onPageChange: () => {},
        onView: () => {},
        onTagDisplaced: () => {},
        onRemoveDisplaced: () => {},
        onTagBlacklist: () => {},
        onRemoveBlacklist: () => {},
        onQuickRemoveTag: async () => {},
        onOpenBlacklist: () => {},
        onRetry: () => {},
      }),
    );

    assertContainsText(tableHtml, 'सदस्य नं.');
    assertContainsText(tableHtml, 'सवारी नं.');
    assertContainsText(tableHtml, 'सवारी प्रकार');
    assertContainsText(tableHtml, 'स्थिति');
    assertContainsText(tableHtml, 'ट्याग');
    assertContainsText(tableHtml, 'स्वयम्');
    assertContainsText(tableHtml, 'VIP');
    assertContainsText(tableHtml, 'समाप्ति मिति');
    assertContainsText(tableHtml, 'फोन नं.');
    assertContainsText(tableHtml, 'इमेल');
    assertContainsText(tableHtml, 'ठेगाना');
    assertContainsText(tableHtml, '>शाखा<');
    assertContainsText(tableHtml, 'दर्ता मिति');
    assertContainsText(tableHtml, '>कार्य<');
    assertContainsText(tableHtml, 'सदस्य विवरण हेर्नुहोस्');
    assertContainsText(tableHtml, 'कालोसूची');
    assertContainsText(tableHtml, '9845000001');
    assertContainsText(tableHtml, 'ram@example.org');
    assertContainsText(tableHtml, longMemberName);
    assertContainsText(tableHtml, 'Sanchalak Person');
    assertContainsText(tableHtml, 'Paper Owner Person');
    assertContainsText(tableHtml, 'Main Branch');
    assertContainsText(tableHtml, 'MAIN.001');
    assertContainsText(tableHtml, 'Admin');
    assertContainsText(tableHtml, 'Hetauda-4');
    assertContainsText(tableHtml, 'break-words');
    assertContainsText(tableHtml, '[overflow-wrap:anywhere]');
    assertExcludesText(tableHtml, 'शाखा: Main Branch');
    assertExcludesText(tableHtml, '>अन्तिम बिल<');
  });

  test('fetchMembersSummary and fetchMembersByCategory call /api/v1/members/* routes and handle 404 alias fallthrough', async () => {
    const requestedPaths: string[] = [];
    apiClient.get = async <T>(path: string): Promise<T> => {
      requestedPaths.push(path);
      if (path === endpoints.members.all('2083/84')) {
        return {
          total_users: 25,
          total_active_users: 18,
          new_users: 4,
          total_inactive_users: 5,
          displaced_users: 2,
        } as T;
      }
      if (path === endpoints.members.totalActiveUsers('2083/84')) {
        throw new Error('Request failed (404): Not found');
      }
      if (path === endpoints.members.active('2083/84')) {
        return {
          data: [
            {
              vehicle_id: '101',
              vehicle_number: 'NA-6-KHA-1001',
              owner_name: 'Ram Bahadur',
              email: 'ram@example.org',
              status: 'ACTIVE',
            },
          ],
        } as T;
      }
      throw new Error('Unexpected path: ' + path);
    };

    const summary = await fetchMembersSummary('2083/84');
    assert.deepEqual(summary.counts, {
      total: 25,
      active: 18,
      new: 4,
      inactive: 5,
      displaced: 2,
    });

    const activeCategory = await fetchMembersByCategory('active', '2083/84');
    assert.equal(activeCategory.count, 1);
    assert.equal(activeCategory.records?.length, 1);
    assert.equal(activeCategory.records?.[0]?.vehicleId, '101');
    assert.equal(activeCategory.records?.[0]?.email, 'ram@example.org');
    assert.deepEqual(requestedPaths, [
      'members/2083%2F84',
      'members/total_active_users/2083%2F84',
      'members/active/2083%2F84',
    ]);
  });

  test('parseMembersDirectoryPayload & resolveMembersWithDirectory support object arrays, ID arrays, and count-only payloads', () => {
    const vehicleMap = new Map<string, MemberVehicleDetails>([
      [
        '101',
        {
          vehicleId: '101',
          vehicleNumber: 'NA-6-KHA-1001',
          tqmsVehicleType: 'Truck',
          tqmsVehicleTypeId: 't-1',
          ownerType: 'Main Owner',
          branch: 'Hetauda',
          sanchalakName: '',
          sawariDhaniName: 'Ram Bahadur',
          ownerCount: 1,
          phone: '9845000001',
          email: 'ram@example.org',
          address: 'Hetauda-4',
          identityNumber: '123',
          isDisplaced: false,
          displacedReason: '',
          displacedAt: '',
          displacedBy: null,
          compliance: {
            insurance: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
            checkPass: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
            routePermit: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
            bluebook: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
          },
        },
      ],
    ]);
    const calcRecords = [sampleMember()];

    // 1. Rich object rows from /members/active
    const richResult = resolveMembersWithDirectory({
      tab: 'active',
      calculatedRecords: calcRecords,
      calculatedCounts: sampleCounts,
      vehicleDetailsById: vehicleMap,
      category: parseMembersDirectoryPayload(
        [{ vehicleId: '101', vehicleNumber: 'NA-6-KHA-1001', registrationDate: '2026-07-18' }],
        'ACTIVE',
      ),
    });
    assert.equal(richResult.records.length, 1);
    assert.equal(richResult.records[0]?.memberNumber, 'ORG-MAIN-0001');
    assert.equal(richResult.records[0]?.email, 'ram@example.org');
    assert.equal(richResult.records[0]?.registrationDate, '2026-07-18');

    const mixedActiveResult = resolveMembersWithDirectory({
      tab: 'active',
      calculatedRecords: calcRecords,
      calculatedCounts: sampleCounts,
      vehicleDetailsById: vehicleMap,
      category: parseMembersDirectoryPayload(
        [
          { vehicleId: '101', status: 'ACTIVE' },
          { vehicleId: '102', status: 'INACTIVE' },
        ],
        'ACTIVE',
      ),
    });
    assert.deepEqual(mixedActiveResult.records.map((record) => record.vehicleId), ['101']);

    // 2. Identifier-only rows from /members/active
    const idResult = resolveMembersWithDirectory({
      tab: 'active',
      calculatedRecords: calcRecords,
      calculatedCounts: sampleCounts,
      vehicleDetailsById: vehicleMap,
      category: parseMembersDirectoryPayload({ items: ['101'] }, 'ACTIVE'),
    });
    assert.equal(idResult.records.length, 1);
    assert.equal(idResult.records[0]?.vehicleId, '101');

    // 3. Count-only payload keeps enriched calculated rows visible while adopting server counts
    const countOnlyResult = resolveMembersWithDirectory({
      tab: 'active',
      calculatedRecords: calcRecords,
      calculatedCounts: sampleCounts,
      vehicleDetailsById: vehicleMap,
      summary: {
        counts: { total: 10, active: 7, new: 2, inactive: 1, displaced: 0 },
        records: null,
        vehicleIdentifiers: null,
      },
      category: parseMembersDirectoryPayload({ total_active_users: 7 }, 'ACTIVE', ['total_active_users']),
    });
    assert.equal(countOnlyResult.counts.active, 7);
    assert.equal(countOnlyResult.counts.total, 10);
    assert.equal(countOnlyResult.records.length, 1);
  });

  test('active membership predicate excludes inactive but preserves active displaced records', () => {
    assert.equal(isActiveMemberRecord(sampleMember()), true);
    assert.equal(isActiveMemberRecord(sampleMember({
      isActive: false,
      status: 'INACTIVE',
      billingStatus: 'INACTIVE',
    })), false);
    assert.equal(isActiveMemberRecord(sampleMember({
      isDisplaced: true,
      status: 'DISPLACED',
    })), true);
    assert.equal(isActiveMemberRecord(sampleMember({
      isActive: true,
      status: 'INACTIVE',
      billingStatus: 'INACTIVE',
    })), false);
    assert.equal(isActiveMemberRecord(sampleMember({
      billingStatus: 'INACTIVE',
    })), false);
  });

  test('enriches an existing member from its reconciled resource without changing bill fields', () => {
    const vehicle: MemberVehicleDetails = {
      vehicleId: 'new-101',
      vehicleResourceId: 'cache-101',
      previousVehicleIds: ['old-101'],
      previousVehicleNumbers: ['OLD-PLATE'],
      vehicleNumber: 'NEW-PLATE',
      tqmsVehicleType: 'Bus',
      tqmsVehicleTypeId: 'type-bus',
      ownerType: 'Main Owner',
      branch: 'New Branch',
      sanchalakName: 'New Operator',
      sawariDhaniName: 'New Owner',
      ownerCount: 2,
      phone: '9800000000',
      email: 'new@example.org',
      address: 'New Address',
      identityNumber: '',
      isDisplaced: false,
      displacedReason: '',
      displacedAt: '',
      displacedBy: null,
      compliance: {
        insurance: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
        checkPass: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
        routePermit: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
        bluebook: { startBs: '', startAd: '', expiryBs: '', expiryAd: '' },
      },
    };
    const result = resolveMembersWithDirectory({
      tab: 'active',
      calculatedRecords: [sampleMember({
        vehicleId: 'old-101',
        vehicleNumber: 'OLD-PLATE',
        ownerName: 'Original Receipt Owner',
        billNumber: 'MAIN.001',
      })],
      calculatedCounts: sampleCounts,
      vehicleDetailsById: new Map([['new-101', vehicle]]),
      category: parseMembersDirectoryPayload(
        [{ vehicleId: 'old-101', vehicleNumber: 'OLD-PLATE' }],
        'ACTIVE',
      ),
    });

    assert.equal(result.records[0]?.vehicleId, 'new-101');
    assert.equal(result.records[0]?.vehicleResourceId, 'cache-101');
    assert.equal(result.records[0]?.vehicleNumber, 'NEW-PLATE');
    assert.equal(result.records[0]?.ownerName, 'New Owner');
    assert.equal(result.records[0]?.phone, '9800000000');
    assert.equal(result.records[0]?.billNumber, 'MAIN.001');
  });

  test('preserves original ACTIVE or INACTIVE status for blacklisted members in projected list payloads', () => {
    const activePayload = normalizeMembersProjectedListPayload({
      rows: [
        {
          id: 11675,
          vehicleId: '36062',
          vehicleNumber: 'State-4-E-AA-5699',
          ownerName: 'Test Owner',
          status: 'BLACKLISTED',
          isDisplaced: false,
          isBlacklisted: true,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    }, { tab: 'active' });

    const activeRow = activePayload?.rows[0];
    assert.ok(activeRow);
    assert.equal(activeRow.isBlacklisted, true);
    assert.equal(activeRow.billingStatus, 'ACTIVE');
    assert.equal(activeRow.isActive, true);
    assert.equal(isActiveMemberRecord(activeRow), true);

    const activeBadgeHtml = renderComponentHtml(createElement(MemberStatusBadge, {
      status: activeRow.status,
      billingStatus: activeRow.billingStatus,
      isDisplaced: activeRow.isDisplaced,
      isBlacklisted: activeRow.isBlacklisted,
    }));
    assertContainsText(activeBadgeHtml, 'सक्रिय');
    assertContainsText(activeBadgeHtml, 'कालोसूची');
    assertExcludesText(activeBadgeHtml, 'निष्क्रिय');

    const inactivePayload = normalizeMembersProjectedListPayload({
      rows: [
        {
          id: 6634,
          vehicleId: '36108',
          vehicleNumber: 'BA-09-KHA-5557',
          ownerName: 'Inactive Owner',
          status: 'BLACKLISTED',
          isDisplaced: false,
          isBlacklisted: true,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    }, { tab: 'inactive' });

    const inactiveRow = inactivePayload?.rows[0];
    assert.ok(inactiveRow);
    assert.equal(inactiveRow.isBlacklisted, true);
    assert.equal(inactiveRow.billingStatus, 'INACTIVE');
    assert.equal(inactiveRow.isActive, false);

    const inactiveBadgeHtml = renderComponentHtml(createElement(MemberStatusBadge, {
      status: inactiveRow.status,
      billingStatus: inactiveRow.billingStatus,
      isDisplaced: inactiveRow.isDisplaced,
      isBlacklisted: inactiveRow.isBlacklisted,
    }));
    assertContainsText(inactiveBadgeHtml, 'निष्क्रिय');
    assertContainsText(inactiveBadgeHtml, 'कालोसूची');
  });

  test('normalizeMembersProjectedListPayload reads currentTags and current_tags so MembersTable renders tags immediately', () => {
    const payload = normalizeMembersProjectedListPayload({
      rows: [
        {
          id: 11675,
          memberNumber: '',
          vehicleId: '36062',
          vehicleNumber: 'State-4-E-AA-5699',
          vehicleType: 'Bussy',
          tqmsVehicleType: 'Container 10 Wheeler 17 Ton',
          ownerName: '',
          sanchalakName: '',
          status: 'BLACKLISTED',
          validUntil: '2026-12-15',
          phone: '',
          email: '',
          address: '',
          registrationDate: '',
          isDisplaced: false,
          isBlacklisted: true,
          currentTags: ['blacklisted', 'swoyam'],
        },
        {
          id: 11676,
          vehicleId: '36063',
          vehicleNumber: 'State-4-E-AA-5700',
          ownerName: 'Snake Case Owner',
          status: 'ACTIVE',
          current_tags: ['sangh', 'VIP'],
        },
        {
          id: 11677,
          vehicleId: '36064',
          vehicleNumber: 'State-4-E-AA-5701',
          ownerName: 'System Tag Only',
          status: 'BLACKLISTED',
          currentTags: ['blacklisted'],
        },
      ],
      total: 3,
      page: 1,
      pageSize: 50,
    });

    assert.ok(payload);
    assert.deepEqual(payload.rows[0]?.tags, ['swoyam']);
    assert.deepEqual(payload.rows[1]?.tags, ['sangh', 'VIP']);
    assert.equal(payload.rows[2]?.tags, undefined);

    const tableHtml = renderComponentHtml(createElement(MembersTable, {
      records: [payload.rows[0]!],
      isLoading: false,
      isSaving: false,
      displacedTaggingEnabled: false,
      error: null,
      page: 1,
      pageSize: 50,
      total: 1,
      visibleColumns: DEFAULT_MEMBER_COLUMNS,
      onPageChange: () => {},
      onView: () => {},
      onTagDisplaced: () => {},
      onRemoveDisplaced: () => {},
      onTagBlacklist: () => {},
      onOpenBlacklist: () => {},
      onRetry: () => {},
    }));

    assertContainsText(tableHtml, 'State-4-E-AA-5699');
    assertContainsText(tableHtml, 'स्वयम्');
  });

  test('preserves ACTIVE billingStatus for DISPLACED members and merges tag fallbacks across refresh (#16, #29, #66)', () => {
    const displacedActive = normalizeMembersProjectedListPayload({
      rows: [
        {
          id: 901,
          vehicleId: '36090',
          vehicleNumber: 'OLD-PLATE-1',
          currentVehicleNumber: 'GA-555-PHA-5555',
          ownerName: 'Sita Gurung',
          status: 'DISPLACED',
          isDisplaced: true,
          currentTags: [],
          tags: ['sangh', 'Priority'],
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    }, { tab: 'active' });

    assert.ok(displacedActive);
    const row = displacedActive.rows[0]!;
    assert.equal(row.billingStatus, 'ACTIVE');
    assert.equal(row.isDisplaced, true);
    assert.equal(row.vehicleNumber, 'GA-555-PHA-5555');
    assert.deepEqual(row.tags, ['sangh', 'Priority']);

    const badgeHtml = renderComponentHtml(createElement(MemberStatusBadge, {
      status: row.status,
      billingStatus: row.billingStatus,
      isDisplaced: row.isDisplaced,
      isBlacklisted: row.isBlacklisted,
    }));
    assertContainsText(badgeHtml, 'सक्रिय');
    assertContainsText(badgeHtml, 'विस्थापित');
    assertExcludesText(badgeHtml, 'निष्क्रिय');
  });

  test('resolveMembersWithDirectory excludes blacklisted members from inactive tab (#21)', () => {
    const result = resolveMembersWithDirectory({
      tab: 'inactive',
      calculatedRecords: [sampleMember({ vehicleId: '101', isActive: false, status: 'INACTIVE', billingStatus: 'INACTIVE' })],
      calculatedCounts: sampleCounts,
      vehicleDetailsById: new Map(),
      category: parseMembersDirectoryPayload([
        { vehicleId: '101', status: 'INACTIVE', isActive: false },
        { vehicleId: '102', status: 'BLACKLISTED', isBlacklisted: true, isActive: false },
      ], 'INACTIVE'),
    });

    assert.deepEqual(result.records.map((r) => r.vehicleId), ['101']);
  });
});
