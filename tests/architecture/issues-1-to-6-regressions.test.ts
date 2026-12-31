import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { GET as healthGet, HEAD as healthHead } from '@/app/api/health/route';
import { vehicleMatchesActiveTenant } from '@/features/billing/utils/bill-validation';
import { formatCreateBillError } from '@/features/billing/hooks/useCreateBill';
import { parseTqmsVehicleSearchMatches } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import type { BillingVehicle } from '@/features/billing/model/types';
import { parseMemberVehicleResource } from '@/features/members/api/member-vehicle.api';
import { normalizeBillsListPayload } from '@/features/receipts/api/bills-list.api';
import {
  extractReceiptSearchFields,
  matchesReceiptSearch,
  shouldRunProjectedSearchFallback,
} from '@/features/receipts/utils/receipt-search';
import {
  fetchReportFilterOptions,
} from '@/features/reports/api/reports-v1.api';
import { normalizeServerMahasangRow } from '@/features/reports/components/MahasangReportPage';
import {
  createFeeHeadWiseReportTemplate,
  formatFeeHeadWiseRemark,
  getFeeHeadWiseVatExcludedTotal,
  isFeeHeadWiseBillExcluded,
} from '@/features/reports/templates/report-templates';
import { filterMahasangReceipts } from '@/features/reports/utils/mahasang-report-filters';
import { normalizeServerFeeHeadRows } from '@/features/reports/utils/server-report-rows';
import { buildMahasangRows } from '@/features/reports/utils/summary-reports';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import {
  isEligibleTqmsRegistryVehicle,
  isOthersBranch,
  isPlaceholderOwnerName,
} from '@/features/vehicle/tqms/api/tqms-member-registry.api';
import { ApiError } from '@/lib/api/errors';
import { apiClient } from '@/lib/api/client';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Issues 1-6 & Frontend Optimization Regressions', () => {
  const originalGet = apiClient.get;

  afterEach(() => {
    apiClient.get = originalGet;
  });

  it('Issue 1: sequential headers, remarks-else-branch, real status, cancelled exclusion, VAT-excluded totals', () => {
    const serverRows = normalizeServerFeeHeadRows([
      {
        receiptId: '1',
        receiptNumber: 'MAIN.1',
        branchId: '10',
        branchName: 'Birgunj',
        note: 'Manual note',
        status: 'CANCELLED',
        totalAmount: 1000,
        amounts: { fh2: 1000 },
      },
      {
        receiptId: '2',
        receiptNumber: 'MAIN.2',
        branch_id: '11',
        branch_name: 'Hetauda',
        note: '',
        status: 'PAID',
        totalAmount: 1000,
        amounts: { fh2: 1000 },
      },
    ], 'Fallback Branch');

    assert.equal(serverRows[0].branchId, '10');
    assert.equal(serverRows[0].branchName, 'Birgunj');
    assert.equal(serverRows[0].receipt.status, 'CANCELLED');
    assert.equal(isFeeHeadWiseBillExcluded(serverRows[0].receipt), true);
    assert.equal(formatFeeHeadWiseRemark(serverRows[0].receipt), 'Birgunj - Manual note');

    assert.equal(serverRows[1].branchId, '11');
    assert.equal(serverRows[1].branchName, 'Hetauda');
    assert.equal(serverRows[1].receipt.status, 'PAID');
    assert.equal(isFeeHeadWiseBillExcluded(serverRows[1].receipt), false);
    assert.equal(formatFeeHeadWiseRemark(serverRows[1].receipt), 'Hetauda');

    const vatReceipt = createTestReceipt('vat-1', { totalAmount: 1130 });
    vatReceipt.bill.content.vatAmount = 130;
    vatReceipt.bill.content.discount = 0;
    vatReceipt.bill.content.items = [
      { feeHeadId: 'fh2', title: 'Renewal', billingEntityId: '1', billingEntity: 'E1', ruleId: 'r1', amount: 1000 },
    ];
    assert.equal(getFeeHeadWiseVatExcludedTotal(vatReceipt), 1000);

    const template = createFeeHeadWiseReportTemplate({
      header: {
        organizationName: 'Org',
        branchName: 'Main',
        officeAddress: 'Hetauda',
        reportTitle: 'Title Wise',
        reportDateRange: '2083',
        reportDateLine: '2083',
      },
      allFeeHeads: [
        { id: 'fh1', name: 'Zero Head', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 1 },
        { id: 'fh2', name: 'Second Active', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 2 },
        { id: 'fh3', name: 'Third Active', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 3 },
      ],
      visibleFeeHeads: [
        { id: 'fh2', name: 'Second Active', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 2 },
        { id: 'fh3', name: 'Third Active', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 3 },
      ],
    });
    const feeCols = template.columns.filter((col) => col.id.startsWith('fh-'));
    assert.deepEqual(feeCols.map((col) => col.label), ['२. Second Active', '३. Third Active']);
  });

  it('Issue 2: filterOptions preserves {value, label}, passes reportType=mahasang, parses branch, aggregates & filters fee head amount', async () => {
    let requestedUrl = '';
    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrl = url;
      return {
        data: {
          feeHeads: [
            { value: 'fh-renewal', label: 'Membership Renewal Fee' },
            { id: 'fh-other', name: 'Other Fee' },
          ],
          vehicleTypes: ['Bus'],
        },
      } as T;
    };

    const options = await fetchReportFilterOptions(undefined, { reportType: 'mahasang' });
    assert.equal(requestedUrl, 'reports/filter-options?reportType=mahasang');
    assert.deepEqual(options.feeHeadOptions, [
      { value: 'fh-renewal', label: 'Membership Renewal Fee' },
      { value: 'fh-other', label: 'Other Fee' },
    ]);

    const normalized = normalizeServerMahasangRow({
      id: 'm1',
      receiptNumber: 'MAIN.1',
      vehicleNumber: 'BA-1-KHA-1000',
      branch_id: '7',
      sangh_branch: 'Loadboard sthaniya',
      membershipIncome: 500,
    }, 0);
    assert.equal(normalized?.branchId, '7');
    assert.equal(normalized?.branchName, 'Loadboard sthaniya');

    const r1 = createTestReceipt('1', {
      receiptNumber: 'MAIN.10',
      vehicleNumber: 'BA-1-KHA-1000',
      paymentDate: '2026-11-10',
      billingDate: '2026-11-10',
      totalAmount: 1500,
    });
    r1.bill.content.periodStart = '2026-11-01';
    r1.bill.content.periodEnd = '2026-11-30';
    r1.bill.content.billingMonths = 1;
    r1.bill.content.items = [
      { feeHeadId: 'fh-renewal', title: 'Membership Renewal Fee', billingEntityId: '1', billingEntity: 'E', ruleId: '1', amount: 1000 },
      { feeHeadId: 'fh-misc', title: 'Misc Fee', billingEntityId: '1', billingEntity: 'E', ruleId: '2', amount: 500 },
    ];
    const r2 = createTestReceipt('2', {
      receiptNumber: 'MAIN.20',
      vehicleNumber: 'BA-1-KHA-1000',
      paymentDate: '2026-11-20',
      billingDate: '2026-11-20',
      totalAmount: 1200,
    });
    r2.bill.content.periodStart = '2026-12-01';
    r2.bill.content.periodEnd = '2026-12-31';
    r2.bill.content.billingMonths = 1;
    r2.bill.content.items = [
      { feeHeadId: 'fh-renewal', title: 'Membership Renewal Fee', billingEntityId: '1', billingEntity: 'E', ruleId: '1', amount: 1000 },
      { feeHeadId: 'fh-misc', title: 'Misc Fee', billingEntityId: '1', billingEntity: 'E', ruleId: '2', amount: 200 },
    ];
    const cancelled = createTestReceipt('3', {
      receiptNumber: 'MAIN.30',
      vehicleNumber: 'BA-1-KHA-1000',
      status: 'CANCELLED',
      totalAmount: 9999,
    });

    const filtered = filterMahasangReceipts([r1, r2, cancelled], {
      fiscalYear: 'all',
      branch: 'all',
      user: 'all',
      billType: 'all',
      feeHead: 'fh-renewal',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      dateBasis: 'paymentDate',
      vehicleTypes: [],
    });
    assert.deepEqual(filtered.map((r) => r.id), ['1', '2']);

    const rows = buildMahasangRows(filtered, [], {
      dateBasis: 'paymentDate',
      feeHead: 'fh-renewal',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      aggregateByVehicle: true,
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].receiptNumber, 'MAIN.10');
    assert.equal(rows[0].total, 2000);
    assert.equal(rows[0].membershipIncome, 2000);
    assert.equal(rows[0].periodMonths, 2);
    assert.equal(rows[0].periodStart, '2026-11-01');
    assert.equal(rows[0].periodEnd, '2026-12-31');
  });

  it('Issue 3: top-level sanghBranch parsing, slug matching, tenant billing guard, and error formatting', () => {
    const parsed = parseMemberVehicleResource({
      id: 'vr-1',
      inner_content: {
        VehicleId: '101',
        VehicleNumber: 'NA-5-KHA-101',
        sanghBranch: 'loadboard-sthaniya',
        Owners: [{ Name: 'Ram', SanghBranch: 'Hetauda' }],
      },
    });
    assert.equal(parsed.branch, 'loadboard-sthaniya, Hetauda');
    assert.equal(matchesTqmsSanghBranch(parsed.branch, 'Loadboard sthaniya'), true);

    const allowedVehicle = {
      branch: '',
      resourceContent: { Owners: [{ SanghBranch: 'loadboard-sthaniya, Chitwan' }] },
    } as unknown as BillingVehicle;
    const outOfTenantVehicle = {
      branch: 'Pokhara',
      resourceContent: { Owners: [{ SanghBranch: 'Pokhara' }] },
    } as unknown as BillingVehicle;
    assert.equal(vehicleMatchesActiveTenant(allowedVehicle, 'Loadboard sthaniya'), true);
    assert.equal(vehicleMatchesActiveTenant(outOfTenantVehicle, 'Loadboard sthaniya'), false);
    assert.equal(vehicleMatchesActiveTenant(outOfTenantVehicle, ''), true);

    assert.ok(
      formatCreateBillError(new ApiError('Forbidden', 400, undefined, 'VEHICLE_NOT_IN_TENANT_LIST'))
        ?.includes('VEHICLE_NOT_IN_TENANT_LIST'),
    );
    assert.ok(
      formatCreateBillError(new ApiError('Unavailable', 400, undefined, undefined, { code: 'BRANCH_UNAVAILABLE' }))
        ?.includes('BRANCH_UNAVAILABLE'),
    );
  });

  it('Issue 4: excludes placeholder/non-registered owners and Others branch while keeping Brothers/Mothers', () => {
    assert.equal(isPlaceholderOwnerName(''), true);
    assert.equal(isPlaceholderOwnerName('Others'), true);
    assert.equal(isPlaceholderOwnerName('Non-Registered'), true);
    assert.equal(isPlaceholderOwnerName('अन्य'), true);
    assert.equal(isPlaceholderOwnerName('गैर दर्ता'), true);
    assert.equal(isPlaceholderOwnerName('Brothers Transport'), false);
    assert.equal(isPlaceholderOwnerName('Mothers Cargo'), false);
    assert.equal(isOthersBranch('Others'), true);
    assert.equal(isOthersBranch('Hetauda, Others'), false);
    assert.equal(
      isEligibleTqmsRegistryVehicle({ vehicleOwnerName: 'Brothers Transport', branch: 'Hetauda', status: 'ACTIVE' }),
      true,
    );
    assert.equal(
      isEligibleTqmsRegistryVehicle({ vehicleOwnerName: 'Others', branch: 'Hetauda', status: 'ACTIVE' }),
      false,
    );
    assert.equal(
      isEligibleTqmsRegistryVehicle({ vehicleOwnerName: 'Ram', branch: 'Others', status: 'ACTIVE' }),
      false,
    );
    assert.equal(
      isEligibleTqmsRegistryVehicle({ vehicleOwnerName: 'Ram', branch: 'Hetauda', status: 'INACTIVE' }),
      false,
    );
  });

  it('Issue 5: parses linkedVehicleNumbers/vehicleUid, indexes them for search, and trusts server linked matches', () => {
    const page = normalizeBillsListPayload({
      data: {
        rows: [{
          id: 'bill-99',
          receiptNumber: 'MAIN.99',
          vehicleNumber: 'OLD-PLATE-1111',
          currentVehicleNumber: 'NEW-PLATE-2222',
          linkedVehicleNumbers: ['OLD-PLATE-1111', 'MID-PLATE-1515', 'NEW-PLATE-2222'],
          vehicleUid: 'VUID-99',
          customerName: 'Owner',
          totalAmount: 500,
        }],
        total: 1,
        page: 1,
        pageSize: 50,
      },
    });
    assert.ok(page);
    const receipt = page.rows[0];
    assert.equal(receipt.currentVehicleNumber, 'NEW-PLATE-2222');
    assert.deepEqual(receipt.linkedVehicleNumbers, ['OLD-PLATE-1111', 'MID-PLATE-1515', 'NEW-PLATE-2222']);
    assert.equal(receipt.vehicleUid, 'VUID-99');

    const fields = extractReceiptSearchFields(receipt);
    assert.ok(fields.includes('NEW-PLATE-2222'));
    assert.ok(fields.includes('MID-PLATE-1515'));
    assert.ok(fields.includes('1515'));
    assert.equal(matchesReceiptSearch(receipt, '2222'), true);
    assert.equal(matchesReceiptSearch(receipt, 'MID-PLATE-1515'), true);
    assert.equal(
      shouldRunProjectedSearchFallback({
        query: 'NEW PLATE 2222',
        apiSearch: 'NEW PLATE 2222',
        rows: [receipt],
      }),
      false,
    );
  });

  it('Issue 6: preserves live tqms_results updated plate over stale cache snapshot and exposes DIFF_DETECTED metadata', () => {
    const matches = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [{
          VehicleId: 4322,
          VehicleNumber: 'State-2-I-KK-4322',
          VehicleType: 'Truck',
          reconciliationHint: 'DIFF_DETECTED',
          matchedCacheId: 100,
          Owners: [{ Name: 'Hari', Phone: '9800000000', SanghBranch: 'Hetauda' }],
        }],
        cache_results: [{
          cache_id: 100,
          VehicleId: 4322,
          VehicleNumber: 'State-2-I-KK-4321',
          VehicleType: 'Truck',
          reconciliationHint: 'DIFF_DETECTED',
          tqmsSnapshot: {
            VehicleId: 4322,
            VehicleNumber: 'State-2-I-KK-4321',
            VehicleType: 'Truck',
            Owners: [{ Name: 'Hari', Phone: '9800000000', SanghBranch: 'Hetauda' }],
            syncedAt: '2026-12-01T00:00:00Z',
          },
          Owners: [{ Name: 'Hari', Phone: '9800000000', SanghBranch: 'Hetauda' }],
        }],
      },
    }, 'State-2-I-KK-4322');

    assert.equal(matches.length, 1);
    assert.equal(matches[0].tqmsVehicle.vehicleNumber, 'State-2-I-KK-4322');
    assert.equal(matches[0].cacheVehicle?.vehicleNumber, 'State-2-I-KK-4321');
    assert.equal(matches[0].previousVehicleNumber, 'State-2-I-KK-4321');
    assert.equal(matches[0].confirmedVehicleNumber, 'State-2-I-KK-4322');

    // Also keeps live updated plate when cache_results has older snapshot without timestamps (#9)
    const updatedPlateMatches = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [{
          VehicleId: 90204,
          VehicleNumber: 'KA-9-BA-0205',
          VehicleType: 'Truck',
          matchedCacheId: 500,
          Owners: [{ Name: 'Ram', Phone: '9800000000', SanghBranch: 'Main' }],
        }],
        cache_results: [{
          cache_id: 500,
          VehicleId: 90204,
          VehicleNumber: 'KA-9-BA-0204',
          VehicleType: 'Truck',
          tqmsSnapshot: {
            VehicleId: 90204,
            VehicleNumber: 'KA-9-BA-0204',
            VehicleType: 'Truck',
            Owners: [{ Name: 'Ram', Phone: '9800000000', SanghBranch: 'Main' }],
          },
          Owners: [{ Name: 'Ram', Phone: '9800000000', SanghBranch: 'Main' }],
        }],
      },
    }, 'KA-9-BA-0205');
    assert.equal(updatedPlateMatches[0]?.tqmsVehicle.vehicleNumber, 'KA-9-BA-0205');
    assert.equal(updatedPlateMatches[0]?.previousVehicleNumber, 'KA-9-BA-0204');
  });

  it('ReceiptList auto-scopes fiscalYear to all on search and keeps totalRecordsCount aligned with filtered scope', () => {
    const receiptListSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptList.tsx');
    assert.ok(receiptListSource.includes("fiscalYear: 'all'"));
    assert.ok(receiptListSource.includes('projectedBillsPage.total <= projectedBillsPage.rows.length'));
    assert.ok(receiptListSource.includes('activeFilteredRecords.length'));
  });

  it('Optimizations & Docker: health endpoint, no duplicate DashboardProviders, formatter split, streaming proxy, standalone config', async () => {
    const res = healthGet();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
    assert.equal(healthHead().status, 200);

    const providersSource = readWorkspaceFile('provider', 'app-providers.tsx');
    const dashboardFn = providersSource.slice(providersSource.indexOf('export function DashboardProviders'));
    assert.equal(dashboardFn.includes('<AuthProvider'), false);
    assert.equal(dashboardFn.includes('<BootstrapProvider'), false);

    const detailsSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptDetails.tsx');
    assert.ok(detailsSource.includes("from '@/features/receipts/services/receipt-formatters'"));
    assert.equal(detailsSource.includes('receipt-pdf-generator'), false);

    const nextConfigSource = readWorkspaceFile('next.config.ts');
    assert.ok(nextConfigSource.includes("output: 'standalone'"));
    assert.ok(nextConfigSource.includes('process.env.VERCEL'));
    assert.ok(nextConfigSource.includes('poweredByHeader: false'));
    assert.ok(nextConfigSource.includes("allowedDevOrigins: ['13.140.58.43']"));

    const publicProxySource = readWorkspaceFile('lib', 'api', 'public-file-proxy.ts');
    assert.ok(publicProxySource.includes('ReadableStream'));
    assert.ok(publicProxySource.includes('sharedHttpProxyAgent'));
    assert.equal(publicProxySource.includes('Buffer.concat'), false);
  });
});
