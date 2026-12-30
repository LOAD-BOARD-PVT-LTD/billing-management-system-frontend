import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseBillingEntityList } from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import { parseBranchList } from '@/features/administration/branches/schemas/branch.schema';
import { parseTqmsVehicleSearchMatches } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import {
  fetchSessionBootstrap,
  normalizeBootstrapPayload,
} from '@/features/bootstrap/api/bootstrap.api';
import {
  fetchDashboardOverview,
  normalizeDashboardOverviewPayload,
} from '@/features/dashboard/api/dashboard-overview.api';
import { fetchDashboardStatistics } from '@/features/dashboard/services/dashboard-statistics.service';
import {
  fetchMembersCounts,
  fetchMembersProjectedList,
  normalizeMembersCountsPayload,
  normalizeMembersProjectedListPayload,
} from '@/features/members/api/members-projected.api';
import { fetchPlatformOverview } from '@/features/platform/api/platform-overview.api';
import {
  fetchBillResourceById,
  fetchBillsList,
  normalizeBillsListPayload,
} from '@/features/receipts/api/bills-list.api';
import {
  fetchReportFilterOptions,
  normalizeServerReportPage,
} from '@/features/reports/api/reports-v1.api';
import {
  fetchVehicleComplianceArrears,
  fetchVehicleOwnersList,
  fetchVehiclesList,
  normalizeVehicleCompliancePayload,
  normalizeVehicleOwnersPayload,
  normalizeVehiclesListPayload,
} from '@/features/vehicle/api/vehicles-projected.api';
import { endpoints } from '@/lib/api/endpoints';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

async function withMockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  run: () => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    return handler(url, init);
  };
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('Projected Endpoints, Bootstrap & Request-Reduction Architecture', () => {
  test('endpoints object builds all projected routes and sparse field projections cleanly', () => {
    assert.equal(endpoints.bootstrap, 'bootstrap');
    assert.equal(endpoints.platform.overview, 'platform/overview');
    assert.equal(endpoints.dashboard.overview({ fiscalYear: '2083/84', branch: 'Pokhara' }), 'dashboard/overview?fiscalYear=2083%2F84&branch=Pokhara');
    assert.equal(
      endpoints.bills.list({ page: 2, pageSize: 10, fiscalYear: '2083/84', search: '1234' }),
      'bills/list?page=2&pageSize=10&fiscalYear=2083%2F84&search=1234',
    );
    assert.equal(endpoints.members.counts({ fiscalYear: '2083/84' }), 'members/counts?fiscalYear=2083%2F84');
    assert.equal(
      endpoints.members.list({ tab: 'active', fiscalYear: '2083/84', page: 1, pageSize: 20 }),
      'members/list?tab=active&fiscalYear=2083%2F84&page=1&pageSize=20',
    );
    assert.equal(
      endpoints.vehicles.list({ page: 1, pageSize: 25, status: 'ACTIVE', fields: 'id,vehicleNumber' }),
      'vehicles/list?page=1&pageSize=25&status=ACTIVE&fields=id%2CvehicleNumber',
    );
    assert.equal(endpoints.vehicles.owners({ page: 1, pageSize: 25 }), 'vehicles/owners?page=1&pageSize=25');
    assert.equal(
      endpoints.vehicles.complianceArrears({ view: 'insurance', page: 1, pageSize: 25 }),
      'vehicles/compliance/arrears?view=insurance&page=1&pageSize=25',
    );
    assert.equal(
      endpoints.resources.vehicle.list(['vehicleId', 'vehicleNumber']),
      'read/VehicleResource/all?fields=vehicleId%2CvehicleNumber',
    );
    assert.equal(
      endpoints.resources.bill.streamRead(100, 'none', 'all', ['id', 'receiptNumber']),
      'streams/read/BillResource/100/none/all?fields=id%2CreceiptNumber',
    );
  });

  test('fetchSessionBootstrap returns null on 404 and normalizes full bootstrap payloads', async () => {
    await withMockFetch(
      () => new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 }),
      async () => {
        const result = await fetchSessionBootstrap();
        assert.equal(result, null);
      },
    );

    const normalized = normalizeBootstrapPayload({
      data: {
        user: { id: 'u1', email: 'admin@narayani.com' },
        permissionPolicy: {
          id: 'p1',
          role: 'ADMIN',
          status: 'ACTIVE',
          allow: { BillResource: ['READ', 'CREATE'] },
        },
        sthaniyaBranches: ['Pokhara'],
        allBranches: false,
        branches: [
          {
            id: 'b1',
            inner_content: {
              id: 'b1',
              name: 'Pokhara',
              code: 'PKR',
              status: 'ACTIVE',
            },
          },
        ],
        fiscalYears: {
          current: '2083/84',
          selectable: ['2083/84', '2082/83'],
          archived: ['2081/82'],
        },
        settingsResolved: {
          vat: { enabled: false, rate: 13 },
        },
      },
    });

    assert.ok(normalized);
    assert.equal(normalized.branches.length, 1);
    assert.equal(normalized.branches[0]?.name, 'Pokhara');
    assert.equal(normalized.fiscalYears?.currentFiscalYear, '2083/84');
    assert.deepEqual(normalized.fiscalYears?.selectableYears, ['2083/84', '2082/83']);
    assert.deepEqual(normalized.access?.sthaniyaBranches, ['Pokhara']);
    assert.equal(normalized.permissions?.allow.BillResource.includes('READ'), true);
    assert.ok(normalized.settingsResolved);
  });

  test('fetchDashboardStatistics reads *_year keys from a single /dashboard/statistics/{fy} call without metric fallbacks', async () => {
    const requestedUrls: string[] = [];
    await withMockFetch(
      (url) => {
        requestedUrls.push(url);
        return new Response(JSON.stringify({
          data: {
            fiscal_year: '2083/84',
            total_users_year: 540,
            total_active_users_year: 410,
            new_users_year: 85,
            total_inactive_users_year: 110,
            displaced_users_year: 20,
          },
        }), { status: 200 });
      },
      async () => {
        const stats = await fetchDashboardStatistics('2083/84');
        assert.deepEqual(stats, {
          members: 540,
          activeMembers: 410,
          newSubscriptions: 85,
          inactiveMembers: 110,
          displacedMembers: 20,
        });
        assert.equal(requestedUrls.length, 1);
        assert.match(requestedUrls[0] ?? '', /\/dashboard\/statistics\/2083%2F84$/);
      },
    );
  });

  test('members projected helpers reject legacy wildcard total_users arrays and accept projected payloads', async () => {
    const wildcardPayload = {
      fiscal_year: 'counts',
      total_users: [{ id: 'v1', vehicleNumber: 'GA-1-KHA-100' }],
    };
    assert.equal(normalizeMembersCountsPayload(wildcardPayload), null);
    assert.equal(normalizeMembersProjectedListPayload(wildcardPayload), null);

    await withMockFetch(
      (url) => {
        if (url.includes('/members/counts')) {
          return new Response(JSON.stringify(wildcardPayload), { status: 200 });
        }
        return new Response(JSON.stringify(wildcardPayload), { status: 200 });
      },
      async () => {
        assert.equal(await fetchMembersCounts('2083/84'), null);
        assert.equal(await fetchMembersProjectedList({ tab: 'all', page: 1, pageSize: 20 }), null);
      },
    );

    const counts = normalizeMembersCountsPayload({
      fiscalYear: '2083/84',
      counts: {
        total: 120,
        active: 90,
        new: 15,
        inactive: 25,
        displaced: 5,
        blacklisted: 3,
        nonMemberBlacklisted: 1,
      },
    });
    assert.deepEqual(counts?.counts, {
      total: 120,
      active: 90,
      new: 15,
      inactive: 25,
      displaced: 5,
      blacklisted: 3,
      nonMemberBlacklisted: 1,
    });

    const listPage = normalizeMembersProjectedListPayload({
      rows: [
        {
          vehicleId: 'veh-1',
          memberNumber: 'M-101',
          vehicleNumber: 'NA-5-KHA-1122',
          ownerName: 'राम थापा',
          status: 'ACTIVE',
          totalAmount: 5500,
        },
      ],
      total: 120,
      page: 1,
      pageSize: 20,
    });
    assert.equal(listPage?.total, 120);
    assert.equal(listPage?.rows[0]?.vehicleNumber, 'NA-5-KHA-1122');
  });

  test('dashboard overview, bills list, bill detail, vehicle projections, platform overview, and report summary fallback work', async () => {
    const overview = normalizeDashboardOverviewPayload({
      fiscalYear: '2083/84',
      kpis: {
        totalMembers: 300,
        activeMembers: 220,
        newSubscriptions: 40,
        inactiveMembers: 70,
        displacedMembers: 10,
        blacklistedMembers: 4,
        totalCollectionAmount: 950000,
        totalReceiptsCount: 185,
      },
      incomeTrend: [{ label: 'साउन', amount: 250000 }],
      vehicleBreakdown: [{ label: 'बस', count: 140 }],
      recentBillings: [{ receiptNumber: 'R-99', customerName: 'हरि', vehicleNumber: 'GA-1-KHA-9', totalAmount: 5000, billingDate: '2083-04-05', status: 'PAID' }],
      feeHeadSummary: [{ name: 'सदस्यता शुल्क', amount: 950000 }],
      paymentMethods: [{ method: 'CASH', amount: 950000 }],
    }, '2083/84');
    assert.equal(overview?.totalIncome, 950000);
    assert.equal(overview?.paidReceiptsCount, 185);
    assert.equal(overview?.recentBillings[0]?.invoice, 'R-99');

    const billsPage = normalizeBillsListPayload({
      rows: [
        {
          id: '300',
          receiptNumber: '300',
          billingType: 'MEMBERSHIP',
          vehicleNumber: 'NA-4-KHA-3321',
          customerName: 'सीता गुरुङ',
          totalAmount: 4200,
          billingDate: '2083-04-12',
          status: 'PAID',
        },
      ],
      total: 42,
      page: 1,
      pageSize: 10,
    });
    assert.equal(billsPage?.total, 42);
    assert.equal(billsPage?.rows[0]?.resourceContent, undefined);

    const vehiclesPage = normalizeVehiclesListPayload({
      rows: [{ id: 'v1', vehicleId: 'v1', vehicleNumber: 'BA-1-PA-123', vehicleType: 'Bus', ownerName: 'श्याम', status: 'ACTIVE' }],
      total: 10,
      page: 1,
      pageSize: 25,
    });
    assert.equal(vehiclesPage?.total, 10);

    const ownersPage = normalizeVehicleOwnersPayload({
      rows: [{ ownerKey: 'o1', name: 'श्याम', phone: '9800000000', vehicles: [{ vehicleId: 'v1', vehicleNumber: 'BA-1-PA-123', tqmsVehicleType: 'Bus' }] }],
      totalOwners: 1,
      totalVehicles: 1,
    });
    assert.equal(ownersPage?.totalOwners, 1);

    const compliancePage = normalizeVehicleCompliancePayload({
      rows: [{ key: 'c1', vehicleId: 'v1', vehicleNumber: 'BA-1-PA-123', vehicleType: 'Bus', ownerName: 'श्याम', operatorName: '', phone: '980', receiptNumber: '12', billingDate: '2082-04-01', expiryDate: '2083-04-01' }],
      total: 1,
    });
    assert.equal(compliancePage?.rows.length, 1);

    const reportPage = normalizeServerReportPage({
      rows: [{ id: 'r1' }, { id: 'r2' }],
      summary: { totalTransactions: 48 },
    });
    assert.equal(reportPage.total, 48);

    await withMockFetch(
      (url) => {
        if (url.includes('/dashboard/overview')) return new Response(JSON.stringify({ kpis: { totalMembers: 5 } }), { status: 200 });
        if (url.includes('/bills/list')) return new Response(JSON.stringify({ rows: [], total: 0 }), { status: 200 });
        if (url.includes('/read/BillResource/300')) {
          return new Response(JSON.stringify({
            id: '300',
            resource_name: 'BillResource',
            created_at: '2026-08-01T00:00:00Z',
            inner_content: {
              id: '300',
              receiptNumber: '300',
              billingType: 'MEMBERSHIP',
              fiscalYear: '2083/84',
              billingDate: '2083-04-12',
              periodStart: '2083-04-01',
              periodEnd: '2084-03-31',
              billingMonths: 12,
              items: [],
              subtotal: 4200,
              discount: 0,
              total: 4200,
              paymentMethod: 'CASH',
              status: 'PAID',
              vehicle: { id: 'v1', vehicleNumber: 'NA-4-KHA-3321', ownerName: 'सीता गुरुङ', vehicleType: 'Bus', phone: '', address: '' },
              branch: { id: 'b1', name: 'Pokhara', BranchCode: 'PKR', address: '', phone: '', contactPerson: '' },
              createdBy: { id: 'u1', name: 'Admin', email: 'admin@test.com', role: 'ADMIN' },
            },
          }), { status: 200 });
        }
        if (url.includes('/vehicles/list')) return new Response(JSON.stringify({ rows: [], total: 0 }), { status: 200 });
        if (url.includes('/vehicles/owners')) return new Response(JSON.stringify({ rows: [], totalOwners: 0 }), { status: 200 });
        if (url.includes('/vehicles/compliance/arrears')) return new Response(JSON.stringify({ rows: [], total: 0 }), { status: 200 });
        if (url.includes('/platform/overview')) return new Response(JSON.stringify({ tenantCount: 2, branchCount: 5, userCount: 18, activeBillsCount: 400 }), { status: 200 });
        return new Response(null, { status: 404 });
      },
      async () => {
        assert.equal((await fetchDashboardOverview({ fiscalYear: '2083/84' }))?.statistics.members, 5);
        assert.equal((await fetchBillsList({ page: 1, pageSize: 10 }))?.total, 0);
        const fullBill = await fetchBillResourceById('300');
        assert.equal(fullBill.receiptNumber, '300');
        assert.ok(fullBill.resourceContent);
        assert.equal((await fetchVehiclesList({ page: 1, pageSize: 25 }))?.total, 0);
        assert.equal((await fetchVehicleOwnersList({ page: 1, pageSize: 25 }))?.totalOwners, 0);
        assert.equal((await fetchVehicleComplianceArrears({ view: 'membership' }))?.total, 0);
        assert.equal((await fetchPlatformOverview())?.tenantCount, 2);
      },
    );
  });

  test('proxy forwards ETag / conditional headers and lib/api avoids timestamp cache-busters', () => {
    const proxyRoute = readWorkspaceFile('app/backend-api/[...path]/route.ts');
    for (const headerName of ["'etag'", "'last-modified'", "'if-none-match'", "'if-modified-since'"]) {
      assert.equal(
        proxyRoute.includes(headerName),
        true,
        `Expected backend proxy route to forward ${headerName}`,
      );
    }
    const apiClientSource = readWorkspaceFile('lib/api/client.ts');
    const endpointsSource = readWorkspaceFile('lib/api/endpoints.ts');
    assert.equal(apiClientSource.includes('_t='), false);
    assert.equal(endpointsSource.includes('_t='), false);
    assert.equal(
      proxyRoute.includes("headers['content-length'] = String(body.byteLength)"),
      true,
      'Expected backend proxy route to set explicit Content-Length on request bodies',
    );
  });

  test('parseTqmsVehicleSearchMatches returns only tqms_results and pairs matching cache_results for reconciliation', () => {
    const tqmsMatches = parseTqmsVehicleSearchMatches({
      tqms_results: [
        { VehicleId: 'V10', VehicleNumber: 'NA-6-KHA-1001', VehicleType: 'Bus', Owners: [] },
      ],
      cache_results: [],
    }, 'NA6KHA1001');
    assert.equal(tqmsMatches.length, 1);
    assert.equal(tqmsMatches[0]?.tqmsVehicle.vehicleNumber, 'NA-6-KHA-1001');
    assert.equal(tqmsMatches[0]?.cacheVehicle, null);
    assert.equal(tqmsMatches[0]?.cacheId, null);

    const cacheOnlyExactMatches = parseTqmsVehicleSearchMatches({
      tqms_results: [],
      cache_results: [
        { cache_id: '55', VehicleId: 'V11', VehicleNumber: 'BA-1-PA-2222', VehicleType: 'Truck', Owners: [] },
      ],
    }, '2222');
    assert.equal(cacheOnlyExactMatches.length, 1);
    assert.equal(cacheOnlyExactMatches[0]?.cacheId, '55');
    assert.equal(cacheOnlyExactMatches[0]?.tqmsVehicle.vehicleNumber, 'BA-1-PA-2222');
    assert.equal(cacheOnlyExactMatches[0]?.isInTqms, false);

    const cacheOnlyFuzzyMatches = parseTqmsVehicleSearchMatches({
      Code: 200,
      Message: 'Success',
      Data: {
        Paging: { Page: 1, PageSize: 20, TotalItems: 0, TotalPages: 0 },
        cache_results: [
          {
            VehicleId: 27640,
            VehicleType: 'Medium Truck',
            sanghBranch: 'Loadboard sthaniya',
            Registration: { Status: 'ACTIVE' },
            VehicleNumber: 'BA-5-KHA-926285',
            NormalizedVehicleNumber: 'BA-5-KHA-926285',
            source: 'cache',
            is_in_billing: true,
            is_in_tqms: false,
            cache_id: 13627,
            Owners: [],
          },
          {
            VehicleId: 712,
            VehicleType: 'New Vehicle Type',
            VehicleNumber: 'BA-5-KHA-8282',
            cache_id: 12640,
            Owners: [{ Name: 'akash shrestha', Phone: '9860244889', Type: 'Main Owner' }],
          },
        ],
        tqms_results: [],
      },
    }, 'BA-5-KHA-6441');
    assert.equal(cacheOnlyFuzzyMatches.length, 2);
    assert.equal(cacheOnlyFuzzyMatches[0]?.cacheId, '13627');
    assert.equal(cacheOnlyFuzzyMatches[1]?.cacheId, '12640');

    const mixedMatches = parseTqmsVehicleSearchMatches({
      Code: 200,
      Message: 'Success',
      Data: {
        Paging: { Page: 1, PageSize: 20, TotalItems: 1, TotalPages: 1 },
        tqms_results: [
          {
            VehicleId: 712,
            VehicleType: 'Heavy Truck',
            VehicleNumber: 'BA-5-KHA-8282',
            Owners: [{ Name: 'New Owner', Phone: '9800000001', Type: 'Main Owner' }],
            source: 'tqms',
            is_in_billing: true,
            is_in_tqms: true,
          },
        ],
        cache_results: [
          {
            VehicleId: 712,
            VehicleType: 'New Vehicle Type',
            VehicleNumber: 'BA-5-KHA-8282',
            cache_id: 12640,
            Owners: [{ Name: 'Old Owner', Phone: '9860244889', Type: 'Main Owner' }],
            source: 'cache',
            is_in_billing: true,
            is_in_tqms: true,
          },
          {
            VehicleId: 715,
            VehicleType: 'mini truck',
            VehicleNumber: 'BA-5-KHA-1212',
            cache_id: 8677,
            Owners: [],
            source: 'cache',
            is_in_billing: true,
            is_in_tqms: false,
          },
        ],
      },
    }, 'BA-5-KHA');
    assert.equal(mixedMatches.length, 1);
    assert.equal(mixedMatches[0]?.tqmsVehicle.vehicleNumber, 'BA-5-KHA-8282');
    assert.equal(mixedMatches[0]?.tqmsVehicle.ownerName, 'New Owner');
    assert.equal(mixedMatches[0]?.cacheId, '12640');
    assert.equal(mixedMatches[0]?.cacheVehicle?.ownerName, 'Old Owner');
  });

  test('dashboard overview aggregates duplicate labels, report options deduplicate, and branch/entity read parsers handle partial payloads', async () => {
    const overview = normalizeDashboardOverviewPayload({
      kpis: { totalMembers: 50, totalCollectionAmount: 1000, totalReceiptsCount: 4 },
      incomeTrend: [
        { label: 'कार्तिक', amount: 300 },
        { label: 'कार्तिक', amount: 200 },
        { label: 'मंसिर', amount: 500 },
      ],
      feeHeadSummary: [
        { name: 'सदस्यता नविकरण शूल्क', amount: 400 },
        { name: 'सदस्यता नविकरण शूल्क', amount: 600 },
      ],
      vehicleBreakdown: [
        { label: 'बस', count: 3 },
        { label: 'बस', count: 2 },
      ],
    });
    assert.deepEqual(overview?.incomeTrend, [
      { label: 'कार्तिक', amount: 500 },
      { label: 'मंसिर', amount: 500 },
    ]);
    assert.deepEqual(overview?.feeHeadSummary, [
      { label: 'सदस्यता नविकरण शूल्क', amount: 1000, share: 100 },
    ]);
    assert.equal(overview?.vehicleBreakdown.length, 1);
    assert.equal(overview?.vehicleBreakdown[0]?.count, 5);

    await withMockFetch(
      () => new Response(JSON.stringify({
        data: {
          feeHeads: ['Entry', 'Entry', 'सदस्यता नविकरण शूल्क', 'सदस्यता नविकरण शूल्क'],
          branches: ['Pokhara', 'Pokhara'],
          fiscalYears: ['2083/84', '2083/84'],
          vehicleTypes: ['Bus', 'Bus'],
        },
      }), { status: 200 }),
      async () => {
        const options = await fetchReportFilterOptions();
        assert.deepEqual(options.feeHeads, ['Entry', 'सदस्यता नविकरण शूल्क']);
        assert.deepEqual(options.branches, ['Pokhara']);
        assert.deepEqual(options.fiscalYears, ['2083/84']);
        assert.deepEqual(options.vehicleTypes, ['Bus']);
      },
    );

    const branches = parseBranchList([
      {
        id: '1',
        resource_name: 'BranchResource',
        inner_content: { name: 'Hetauda' },
      },
      {
        id: '2',
        resource_name: 'BranchResource',
        inner_content: {},
      },
    ]);
    assert.equal(branches.length, 1);
    assert.equal(branches[0]?.name, 'Hetauda');
    assert.equal(branches[0]?.code, 'Hetauda');
    assert.equal(branches[0]?.address, '');
    assert.equal(branches[0]?.status, 'ACTIVE');

    const entities = parseBillingEntityList([
      {
        id: '1',
        resource_name: 'BillingEntityResource',
        inner_content: { entity: 'Narayani Transport', panNumber: '12345' },
      },
      {
        id: '2',
        resource_name: 'BillingEntityResource',
        inner_content: {},
      },
    ]);
    assert.equal(entities.length, 1);
    assert.equal(entities[0]?.entity, 'Narayani Transport');
    assert.equal(entities[0]?.panNumber, '12345');
    assert.equal(entities[0]?.address, '');
    assert.equal(entities[0]?.status, 'ACTIVE');
  });
});
