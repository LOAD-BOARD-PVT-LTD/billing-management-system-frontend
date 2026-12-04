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
import type { MemberCounts } from '@/features/members/utils/member-calculations';
import {
  DEFAULT_MEMBER_COLUMNS,
  MEMBER_COLUMN_OPTIONS,
  REQUIRED_MEMBER_COLUMNS,
} from '@/features/members/utils/member-table-columns';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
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
    assertContainsText(tableHtml, 'text-amber-700');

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

  test('MEMBER_COLUMN_OPTIONS matches updated columns without शाखा and configures defaults cleanly', () => {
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
        { id: 'phone', label: 'फोन नम्बर', defaultVisible: false, required: false },
        { id: 'email', label: 'इमेल', defaultVisible: false, required: false },
        { id: 'address', label: 'ठेगाना', defaultVisible: false, required: false },
        { id: 'registrationDate', label: 'दर्ता मिति', defaultVisible: false, required: false },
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
    ]);
    assert.deepEqual(REQUIRED_MEMBER_COLUMNS, [
      'vehicleId',
      'member',
      'vehicle',
      'status',
      'lastPayment',
    ]);
  });

  test('MemberColumnMenu & MembersTable omit शाखा, expose updated columns, and always render कार्य', () => {
    const menuHtml = renderComponentHtml(
      createElement(MemberColumnMenu, {
        visibleColumns: DEFAULT_MEMBER_COLUMNS,
        onApply: () => {},
      }),
    );
    assertContainsText(menuHtml, 'स्तम्भ');

    const tableHtml = renderComponentHtml(
      createElement(MembersTable, {
        records: [sampleMember({ tags: ['swoyam', 'VIP'] })],
        isLoading: false,
        isSaving: false,
        displacedTaggingEnabled: true,
        error: null,
        page: 1,
        pageSize: 10,
        total: 1,
        visibleColumns: [
          ...DEFAULT_MEMBER_COLUMNS,
          'phone',
          'email',
          'address',
          'registrationDate',
        ],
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
    assertContainsText(tableHtml, 'ट्याग थप्नुहोस् / हटाउनुहोस्');
    assertContainsText(tableHtml, 'समाप्ति मिति');
    assertContainsText(tableHtml, 'फोन नम्बर');
    assertContainsText(tableHtml, 'इमेल');
    assertContainsText(tableHtml, 'ठेगाना');
    assertContainsText(tableHtml, 'दर्ता मिति');
    assertContainsText(tableHtml, 'कार्य');
    assertContainsText(tableHtml, 'ram@example.org');
    assertContainsText(tableHtml, 'Hetauda-4');
    assertExcludesText(tableHtml, '>शाखा<');
    assertExcludesText(tableHtml, 'Main Branch');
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
});
