import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';

import {
  executeGlobalSearch,
  searchQuickNavigationPages,
} from '@/lib/search/global-search.service';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Header Global Search (Sadasya No., Bill No., Owners, Branches, Vehicle Types, Pages)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('finds receipts by Bill No. (including Nepali digits) via bills/list and receiptNumber search without reading BillResource/all', async () => {
    const queryClient = new QueryClient();
    const requestedUrls: string[] = [];

    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);

      if (url.includes('bills/list')) {
        return new Response(JSON.stringify({
          data: {
            rows: [
              {
                id: '472',
                receiptNumber: 'LB-01.472',
                memberNumber: '36088',
                vehicleNumber: 'GA-02-TA-0202',
                customerName: 'Lodbod Test',
                fiscalYear: '2083/84',
                totalAmount: 791,
                status: 'PAID',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 8,
          },
        }), { status: 200 });
      }

      if (url.includes('search/BillResource/receiptNumber/')) {
        const sample = createTestReceipt('472', {
          receiptNumber: 'LB-01.472',
          vehicleNumber: 'GA-02-TA-0202',
          customerName: 'Lodbod Test',
        });
        return new Response(JSON.stringify([
          {
            id: '472',
            inner_content: {
              ...sample.bill.content,
              id: '472',
              receiptNumber: 'LB-01.472',
              memberNumber: '36088',
              status: 'PAID',
              totalAmount: 791,
            },
          },
        ]), { status: 200 });
      }

      if (url.includes('members/list')) {
        return new Response(JSON.stringify({ data: { rows: [], total: 0, page: 1, pageSize: 8 } }), { status: 200 });
      }
      if (url.includes('vehicles/owners')) {
        return new Response(JSON.stringify({ data: { rows: [], totalOwners: 0, totalVehicles: 0 } }), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    };

    try {
      const billNoResults = await executeGlobalSearch('LB-01.472', { queryClient });
      assert.equal(billNoResults.receipts.length, 1);
      assert.equal(billNoResults.receipts[0]?.receiptNumber, 'LB-01.472');
      assert.equal(billNoResults.receipts[0]?.membershipNumber, '36088');
      assert.ok(requestedUrls.some((url) => url.includes('bills/list') && url.includes('search=LB-01.472')));
      assert.ok(requestedUrls.some((url) => url.includes('search/BillResource/receiptNumber/LB-01.472/8')));
      assert.equal(requestedUrls.some((url) => url.includes('read/BillResource/all')), false);

      // Nepali numeral Bill No. partial search normalized to English digits for backend endpoints
      requestedUrls.length = 0;
      const nepaliBillResults = await executeGlobalSearch('४७२', { queryClient });
      assert.equal(nepaliBillResults.receipts.length, 1);
      assert.equal(nepaliBillResults.receipts[0]?.receiptNumber, 'LB-01.472');
      assert.ok(requestedUrls.some((url) => url.includes('search=472')));

      // Formatted prefixed Bill No. (e.g. २०८३/८४-LB-01.४७२) normalizes to LB-01.472 via bills/list (FE-20 drops broken search/BillResource/id)
      requestedUrls.length = 0;
      const prefixedBillResults = await executeGlobalSearch('२०८३/८४-LB-01.४७२', { queryClient });
      assert.equal(prefixedBillResults.receipts.length, 1);
      assert.equal(prefixedBillResults.receipts[0]?.receiptNumber, 'LB-01.472');
      assert.ok(requestedUrls.some((url) => url.includes('bills/list') && url.includes('search=LB-01.472')));
      assert.equal(requestedUrls.some((url) => url.includes('search/BillResource/id/')), false);
    } finally {
      queryClient.clear();
    }
  });

  test('finds members and receipts by Sadasya No. (including Nepali digits) and deduplicates overlapping entries', async () => {
    const queryClient = new QueryClient();
    const requestedUrls: string[] = [];

    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);

      if (url.includes('members/list')) {
        return new Response(JSON.stringify({
          data: {
            rows: [
              {
                id: 11675,
                memberNumber: '11675',
                vehicleId: '36088',
                vehicleNumber: 'KO-2-KHA-1126',
                ownerName: 'Aaaaa Aaaa',
                phone: '9800000001',
                branchName: 'Main Branch',
                status: 'ACTIVE',
                registrationDate: '2083-01-01',
                fiscalYear: '2083/84',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 8,
          },
        }), { status: 200 });
      }

      if (url.includes('reports/member-transactions/search')) {
        return new Response(JSON.stringify({
          data: [
            {
              vehicleId: '36088',
              vehicleNumber: 'KO-2-KHA-1126',
              ownerName: 'Aaaaa Aaaa',
              branch: 'Main Branch',
              status: 'ACTIVE',
            },
          ],
        }), { status: 200 });
      }

      if (url.includes('search/VehicleResource/VehicleId/')) {
        return new Response(JSON.stringify([
          {
            id: '8625',
            resource_name: 'VehicleResource',
            inner_content: {
              VehicleId: '36088',
              VehicleNumber: 'KO-2-KHA-1126',
              Owners: [{ Name: 'Aaaaa Aaaa', Phone: '9800000001', SanghBranch: 'Main Branch' }],
            },
          },
        ]), { status: 200 });
      }

      if (url.includes('bills/list')) {
        return new Response(JSON.stringify({
          data: {
            rows: [
              {
                id: '597',
                receiptNumber: 'MAIN.597',
                memberNumber: '11675',
                vehicleId: '36088',
                vehicleNumber: 'KO-2-KHA-1126',
                customerName: 'Aaaaa Aaaa',
                fiscalYear: '2083/84',
                totalAmount: 1131,
                status: 'PAID',
              },
            ],
            total: 1,
            page: 1,
            pageSize: 8,
          },
        }), { status: 200 });
      }

      if (url.includes('vehicles/owners')) {
        return new Response(JSON.stringify({ data: { rows: [], totalOwners: 0, totalVehicles: 0 } }), { status: 200 });
      }

      return new Response(JSON.stringify([]), { status: 200 });
    };

    try {
      const sadasyaResults = await executeGlobalSearch('३६०८८', { queryClient });
      assert.ok(requestedUrls.some((url) => url.includes('members/list') && url.includes('search=36088')));
      assert.ok(requestedUrls.some((url) => url.includes('member-transactions/search?q=36088')));
      assert.ok(requestedUrls.some((url) => url.includes('search/VehicleResource/VehicleId/36088/8')));
      assert.ok(requestedUrls.some((url) => url.includes('bills/list') && url.includes('search=36088')));

      assert.equal(sadasyaResults.members.length, 1);
      assert.equal(sadasyaResults.members[0]?.membershipNumber, '11675');
      assert.equal(sadasyaResults.members[0]?.vehicleNumber, 'KO-2-KHA-1126');
      assert.equal(sadasyaResults.members[0]?.phone, '9800000001');
      assert.equal(sadasyaResults.receipts.length, 1);
      assert.equal(sadasyaResults.receipts[0]?.receiptNumber, 'MAIN.597');
    } finally {
      queryClient.clear();
    }
  });

  test('returns owners, branches, vehicle types, billing rules, and navigation pages, and rejects when all backend calls fail', async () => {
    const queryClient = new QueryClient();

    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes('vehicles/owners')) {
        return new Response(JSON.stringify({
          data: {
            rows: [
              {
                key: 'owner-1',
                name: 'Birgunj Transport',
                type: 'Company',
                phone: '9841234567',
                identityNumber: 'CIT-1',
                address: 'Birgunj',
                vehicles: [{ vehicleId: '99', vehicleNumber: 'NA-4-KHA-9999', tqmsVehicleType: 'Truck' }],
              },
            ],
            totalOwners: 1,
            totalVehicles: 1,
          },
        }), { status: 200 });
      }
      if (url.includes('BranchResource')) {
        return new Response(JSON.stringify([
          {
            id: '10',
            inner_content: { name: 'Birgunj Branch', code: 'BRG', phone: '9841234567', address: 'Birgunj', status: 'ACTIVE' },
          },
        ]), { status: 200 });
      }
      if (url.includes('VehicleCategoryResource')) {
        return new Response(JSON.stringify([
          {
            id: '2',
            resource_name: 'VehicleCategoryResource',
            inner_content: { category_name: 'Birgunj Heavy Truck', vehicle_types: ['Truck', 'Tipper'] },
            external_content: null,
          },
        ]), { status: 200 });
      }
      if (url.includes('BillingRuleResource')) {
        return new Response(JSON.stringify([
          {
            id: 'rules-1',
            resource_name: 'BillingRuleResource',
            inner_content: {
              version: 1,
              feeHeads: [{ id: 'fh-1', name: 'Birgunj Entry Fee', fiscalYear: null, status: 'ACTIVE' }],
              fiscalYears: [],
              rules: [
                {
                  id: 'r-9',
                  feeHeadId: 'fh-1',
                  fiscalYear: '2083/84',
                  billingEntityId: '1',
                  scope: 'COMMON',
                  vehicleCategoryId: null,
                  frequency: 'PERIODIC',
                  period: 'FISCAL_YEAR',
                  validity: 'END_OF_FISCAL_YEAR',
                  amount: 500,
                  status: 'ACTIVE',
                },
              ],
            },
          },
        ]), { status: 200 });
      }
      if (url.includes('members/list')) {
        return new Response(JSON.stringify({ data: { rows: [], total: 0, page: 1, pageSize: 8 } }), { status: 200 });
      }
      if (url.includes('bills/list')) {
        return new Response(JSON.stringify({ data: { rows: [], total: 0, page: 1, pageSize: 8 } }), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    };

    try {
      const results = await executeGlobalSearch('birgunj', { queryClient });
      assert.equal(results.owners.length, 1);
      assert.equal(results.owners[0]?.name, 'Birgunj Transport');
      assert.equal(results.branches.length, 1);
      assert.equal(results.branches[0]?.code, 'BRG');
      assert.equal(results.vehicleTypes.length, 1);
      assert.equal(results.vehicleTypes[0]?.category, 'Birgunj Heavy Truck');
      assert.equal(results.billingRules.length, 1);
      assert.equal(results.billingRules[0]?.ruleName, 'Birgunj Entry Fee');

      const receiptPages = searchQuickNavigationPages('रसीद');
      assert.ok(receiptPages.some((page) => page.href === '/dashboard/receipts'));

      // Total backend outage must reject rather than silently masking an outage
      globalThis.fetch = async () => new Response('Server error', { status: 500 });
      await assert.rejects(() => executeGlobalSearch('birgunj', { queryClient }));
    } finally {
      queryClient.clear();
    }
  });

  test('GlobalSearch UI disables cmdk client filtering and supports all target route links', () => {
    const globalSearchSource = readWorkspaceFile('components', 'common', 'GlobalSearch.tsx');
    assertNoForbiddenPatterns(
      globalSearchSource,
      ['endpoints.internal.globalSearch', '/api/search'],
      'components/common/GlobalSearch.tsx',
    );
    assert.ok(globalSearchSource.includes('shouldFilter={false}'));
    assert.ok(globalSearchSource.includes('/dashboard/members?search='));
    assert.ok(globalSearchSource.includes('/dashboard/receipts?search='));
    assert.ok(globalSearchSource.includes('/dashboard/tqms-owner-directory?search='));
  });
});
