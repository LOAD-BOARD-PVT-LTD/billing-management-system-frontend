import { afterEach, test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  fetchVehicleBlacklist,
  mapMemberBlacklistRowToRecord,
} from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { VehicleBlacklistDetailDialog } from '@/features/vehicle/blacklist/components/VehicleBlacklistDetailDialog';
import { VehicleBlacklistTable } from '@/features/vehicle/blacklist/components/VehicleBlacklistTable';
import {
  filterBlacklistRecordsByMembership,
  formatBlacklistAdDate,
  formatBlacklistBsDate,
  isBillingMemberBlacklistRecord,
  parseVehicleBlacklistHistory,
} from '@/features/vehicle/blacklist/utils/blacklist-history';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { apiClient } from '@/lib/api/client';
import { createQueryClient } from '@/lib/query/query-client';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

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

describe('Vehicle blacklist member/non-member filter & history detail modal', () => {
  test('classifies and filters billing-member vs non-member records using memberNumber/billNumber first', () => {
    const memberWithTqmsSource = record({
      id: '13677',
      memberNumber: 'LOADBOAR-4-3',
      billNumber: 'LB-01.514',
      blacklistSource: 'tqms',
    });
    const memberStandard = record({
      id: '12634',
      memberNumber: 'LOADBOAR-MAIN-48',
      blacklistSource: 'billing-member',
    });
    const nonMember = record({
      id: '7720',
      memberNumber: '',
      billNumber: '',
      blacklistSource: 'tqms',
    });

    assert.equal(isBillingMemberBlacklistRecord(memberWithTqmsSource), true);
    assert.equal(isBillingMemberBlacklistRecord(memberStandard), true);
    assert.equal(isBillingMemberBlacklistRecord(nonMember), false);

    const all = [memberWithTqmsSource, memberStandard, nonMember];
    assert.deepEqual(
      filterBlacklistRecordsByMembership(all, 'all').map((item) => item.id),
      ['13677', '12634', '7720'],
    );
    assert.deepEqual(
      filterBlacklistRecordsByMembership(all, 'member').map((item) => item.id),
      ['13677', '12634'],
    );
    assert.deepEqual(
      filterBlacklistRecordsByMembership(all, 'non-member').map((item) => item.id),
      ['7720'],
    );
  });

  test('formats BS and AD dates consistently in Asia/Kathmandu timezone', () => {
    assert.equal(formatBlacklistBsDate('2026-11-16T06:23:00Z'), '२०८३-०७-३०');
    assert.equal(formatBlacklistAdDate('2026-11-16T06:23:00Z', false), '16 Nov 2026');
    assert.equal(formatBlacklistAdDate('2026-11-16T06:23:00Z', true), '16 Nov 2026, 12:08');
    assert.equal(formatBlacklistBsDate('2083/07/30'), '२०८३-०७-३०');
    assert.equal(formatBlacklistAdDate('2083/07/30', true), '');
  });

  test('parses VehicleHistoryResource linked list transitions, ignores unrelated nodes, and handles fallback', () => {
    const historyPayload = {
      id: 111,
      resource_name: 'VehicleHistoryResource',
      inner_content: {
        head: {
          nodeId: 'VNODE-6',
          sequence: 6,
          changeType: 'UPDATE',
          reason: 'PATCH blacklist',
          timestamp: '2026-12-22T11:10:02Z',
          changedBy: 'admin@narayanisangh.com',
          tags: ['blacklisted'],
          changedFields: [
            {
              field: 'metadata',
              before: { isBlacklisted: false, blacklistedReason: null, blacklistedAt: null },
              after: {
                isBlacklisted: true,
                blacklistedReason: 'Re-blacklisted reason',
                blacklistedAt: '2026-12-22T11:10:02Z',
                blacklistedBy: 'admin@narayanisangh.com',
              },
            },
          ],
          snapshot: {
            isBlacklisted: true,
            status: 'BLACKLISTED',
            metadata: {
              isBlacklisted: true,
              blacklistedReason: 'Re-blacklisted reason',
              blacklistedAt: '2026-12-22T11:10:02Z',
              blacklistedBy: 'admin@narayanisangh.com',
              tags: ['blacklisted'],
            },
          },
          next: {
            nodeId: 'VNODE-5',
            sequence: 5,
            changeType: 'OWNERSHIP_TRANSFER',
            reason: 'Owner updated',
            timestamp: '2026-12-20T08:00:00Z',
            changedBy: 'operator@narayanisangh.com',
            snapshot: {
              isBlacklisted: false,
              status: 'ACTIVE',
              metadata: { isBlacklisted: false, tags: [] },
            },
            next: {
              nodeId: 'VNODE-4',
              sequence: 4,
              changeType: 'UPDATE',
              reason: 'PATCH blacklist',
              timestamp: '2026-12-19T09:00:00Z',
              changedBy: 'manager@narayanisangh.com',
              changedFields: [{ field: 'isBlacklisted', before: true, after: false }],
              snapshot: {
                isBlacklisted: false,
                status: 'ACTIVE',
                metadata: {
                  isBlacklisted: false,
                  blacklistRemovalReason: 'Cleared dues',
                  tags: [],
                },
              },
              next: {
                nodeId: 'VNODE-3',
                sequence: 3,
                changeType: 'VEHICLE_NUMBER_CHANGE',
                reason: 'Plate updated',
                timestamp: '2026-12-18T12:00:00Z',
                changedBy: 'sync@narayanisangh.com',
                snapshot: {
                  isBlacklisted: true,
                  status: 'BLACKLISTED',
                  metadata: {
                    isBlacklisted: true,
                    blacklistedReason: 'Initial violation',
                    blacklistedAt: '2026-12-18T10:19:37Z',
                    tags: ['blacklisted'],
                  },
                },
                next: {
                  nodeId: 'VNODE-2',
                  sequence: 2,
                  changeType: 'UPDATE',
                  timestamp: '2026-12-18T10:19:38Z',
                  changedBy: 'admin@narayanisangh.com',
                  tags: ['blacklisted'],
                  changedFields: [{ field: 'isBlacklisted', before: null, after: true }],
                  snapshot: {
                    isBlacklisted: true,
                    status: 'BLACKLISTED',
                    metadata: {
                      isBlacklisted: true,
                      blacklistedReason: 'Initial violation',
                      blacklistedAt: '2026-12-18T10:19:37Z',
                      performedBy: 'admin@narayanisangh.com',
                      tags: ['blacklisted'],
                    },
                  },
                  next: {
                    nodeId: 'VNODE-1',
                    sequence: 1,
                    changeType: 'CREATE',
                    reason: 'Initial state captured prior to change',
                    timestamp: '2026-12-18T10:19:38Z',
                    changedBy: 'admin@narayanisangh.com',
                    snapshot: {
                      isBlacklisted: false,
                      status: 'ACTIVE',
                      metadata: {},
                    },
                    next: null,
                  },
                },
              },
            },
          },
        },
      },
    };

    const fallback = record({
      id: '13677',
      vehicleNumber: 'Province-3-34-45-GA-12',
      blacklistedReason: 'Re-blacklisted reason',
      blacklistedAt: '2026-12-22T11:10:02Z',
      blacklistedBy: 'admin@narayanisangh.com',
    });

    const summary = parseVehicleBlacklistHistory(historyPayload, fallback);
    assert.equal(summary.source, 'history');
    assert.equal(summary.totalBlacklisted, 2);
    assert.equal(summary.totalRemoved, 1);
    assert.equal(summary.firstBlacklistedAt, '2026-12-18T10:19:37Z');
    assert.equal(summary.lastBlacklistedAt, '2026-12-22T11:10:02Z');
    assert.deepEqual(
      summary.events.map((event) => ({ action: event.action, reason: event.reason })),
      [
        { action: 'ADDED', reason: 'Re-blacklisted reason' },
        { action: 'REMOVED', reason: 'Cleared dues' },
        { action: 'ADDED', reason: 'Initial violation' },
      ],
    );

    const fallbackSummary = parseVehicleBlacklistHistory(null, fallback);
    assert.equal(fallbackSummary.source, 'fallback');
    assert.equal(fallbackSummary.totalBlacklisted, 1);
    assert.equal(fallbackSummary.totalRemoved, 0);
    assert.equal(fallbackSummary.events.length, 1);
  });

  test('renders membership filter controls on VehicleBlacklistTable and timeline layout in VehicleBlacklistDetailDialog', () => {
    const memberRecord = record({
      id: '12634',
      memberNumber: 'LOADBOAR-MAIN-48',
      vehicleNumber: 'NA-1-JA-6175',
      ownerName: 'Jahir Hushen Miya',
      blacklistedReason: 'bistapit bharera 6209na 1 ja ayeko',
      blacklistedAt: '2026-11-16T06:23:00Z',
      blacklistedBy: 'shranup20@gmail.com',
      blacklistSource: 'billing-member',
    });
    const tableHtml = renderComponentHtml(
      createElement(VehicleBlacklistTable, {
        records: [memberRecord],
        isLoading: false,
        membershipFilter: 'all',
        membershipCounts: { all: 14, member: 12, nonMember: 2 },
        onMembershipFilterChange: () => {},
        onView: () => {},
        onRemove: () => {},
      }),
    );

    assertContainsText(tableHtml, 'सबै');
    assertContainsText(tableHtml, 'सदस्य कालोसूची');
    assertContainsText(tableHtml, 'गैर-सदस्य कालोसूची');
    assertContainsText(tableHtml, 'LOADBOAR-MAIN-48');
    assertExcludesText(tableHtml, 'सम्पादन');

    const queryClient = createQueryClient();
    const detailHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(VehicleBlacklistDetailDialog, {
          record: memberRecord,
          onClose: () => {},
        }),
      ),
    );
    assert.equal(typeof detailHtml, 'string');

    const dialogSource = readWorkspaceFile('features', 'vehicle', 'blacklist', 'components', 'VehicleBlacklistDetailDialog.tsx');
    assert.ok(dialogSource.includes('fetchVehicleBlacklistHistory'));
    assert.ok(dialogSource.includes('totalBlacklistedTimesLabel'));
    assert.ok(dialogSource.includes('totalRemovedTimesLabel'));
    assert.ok(dialogSource.includes('firstBlacklistedOnLabel'));
    assert.ok(dialogSource.includes('lastBlacklistedOnLabel'));
    assert.ok(dialogSource.includes('historyTimelineTitle'));
    assert.equal(dialogSource.includes('audit/entity'), false);
  });
});
