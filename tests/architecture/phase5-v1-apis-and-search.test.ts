import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';

import {
  createBillV1,
  deleteBillV1,
  fetchBillLogs,
  modifyBillV1,
  rollbackBillV1,
} from '@/features/billing/api/bills-v1.api';
import {
  fetchSmsTemplateByIdV1,
  fetchSmsTemplatesV1,
  previewSmsV1,
  sendRawSmsV1,
  sendSmsV1,
} from '@/features/notifications/api/sms-v1.api';
import {
  fetchReportFilterOptions,
  fetchServerFeeHeadReport,
  fetchServerIncomeReport,
  fetchServerMahasangReport,
  fetchServerMemberTransactions,
  fetchServerVehicleCategoryReport,
  searchMemberTransactionVehicles,
} from '@/features/reports/api/reports-v1.api';
import {
  calculateVatV1,
  checkFiscalYearAccessV1,
  checkInsuranceEligibilityV1,
  checkReceiptCancellationV1,
  evaluateLinkedFeesV1,
  fetchDisplacedTaggingV1,
  fetchFiscalYearSelectorV1,
  fetchVehicleArrearsV1,
} from '@/features/settings/api/settings-evaluators.api';
import {
  fetchVehicleHistoryByIdentifier,
  fetchVehicleHistoryList,
  recordVehicleHistory,
} from '@/features/vehicle/history/api/vehicle-history.api';
import { billingRulesKeys, receiptsKeys, vehicleResourceKeys } from '@/lib/query/query-keys';
import {
  executeGlobalSearch,
  filterBillingRulesForSearch,
  filterReceiptsForSearch,
} from '@/lib/search/global-search.service';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Phase 5: Postman v1 Domain APIs, GlobalSearch & Waterfall Reduction', () => {
  test('reports-v1.api hits all Postman v1 report endpoints and normalizes responses', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({
        method: init?.method ?? 'GET',
        url,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });

      if (url.includes('reports/filter-options')) {
        return new Response(JSON.stringify({
          data: {
            fiscal_years: ['2083/84'],
            branches: ['Pokhara'],
            vehicle_types: ['Bus'],
            payment_methods: ['CASH'],
          },
        }), { status: 200 });
      }
      if (url.includes('member-transactions/search')) {
        return new Response(JSON.stringify({
          data: [
            {
              vehicle_id: 'v-10',
              vehicle_number: 'GA-1-KHA-2222',
              owner_name: 'Hari Gurung',
              branch: 'Pokhara',
              vehicle_type: 'Bus',
            },
          ],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        data: {
          rows: [{ id: 'row-1', total: 500 }],
          total: 1,
          page: 1,
          pageSize: 20,
        },
      }), { status: 200 });
    };

    try {
      const options = await fetchReportFilterOptions();
      assert.deepEqual(options.fiscalYears, ['2083/84']);
      assert.deepEqual(options.branches, ['Pokhara']);

      const income = await fetchServerIncomeReport({ fiscalYear: '2083/84', page: 1, pageSize: 20 });
      assert.equal(income.rows.length, 1);

      await fetchServerFeeHeadReport({ branch: 'Pokhara' });
      await fetchServerVehicleCategoryReport({ fiscalYear: '2083/84' });
      await fetchServerMahasangReport({ fiscalYear: '2083/84', branch: 'Pokhara' });

      const searchMatches = await searchMemberTransactionVehicles('GA-1');
      assert.equal(searchMatches[0]?.vehicleNumber, 'GA-1-KHA-2222');
      assert.equal(searchMatches[0]?.ownerName, 'Hari Gurung');

      await fetchServerMemberTransactions('GA-1-KHA-2222', { fiscalYear: '2083/84' });

      assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/backend-api/reports/filter-options')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.includes('/backend-api/reports/income?')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.includes('/backend-api/reports/fee-head-wise?')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.includes('/backend-api/reports/vehicle-category?')));
      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/reports/mahasang')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/backend-api/reports/member-transactions/search?q=GA-1')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.includes('/backend-api/reports/member-transactions/GA-1-KHA-2222?')));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('bills-v1, sms-v1, settings-evaluators, and vehicle-history APIs target documented Postman v1 routes', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    const originalFetch = globalThis.fetch;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ method: init?.method ?? 'GET', url });

      if (url.includes('bills/logs')) {
        return new Response(JSON.stringify([{ id: 'bl-1', bill_id: '55', action: 'modify', new_total: 550 }]), { status: 200 });
      }
      if (url.includes('sms/templates')) {
        return new Response(JSON.stringify([{ id: 'PAID', name: 'Paid', content: 'Thank you' }]), { status: 200 });
      }
      if (url.includes('sms/preview')) {
        return new Response(JSON.stringify({ message: 'Rendered preview', receiver: '9800000000', templateId: 'PAID' }), { status: 200 });
      }
      if (url.includes('vehicles/history')) {
        return new Response(JSON.stringify([{ id: 'vh-1', vehicle_number: 'NA-5-KHA-1111', event: 'vehicle_number_change' }]), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      await createBillV1({
        vehicleId: 1,
        vehicleNumber: 'NA-5-KHA-1111',
        fiscalYear: '2083/84',
        total: 500,
        items: [{ feeHeadId: 1, title: 'Entry', amount: 500 }],
      });
      await modifyBillV1(55, { total: 550, remarks: 'Adjusted' });
      await deleteBillV1(55);
      await rollbackBillV1(55, 'Duplicate');
      const billLogs = await fetchBillLogs(55);
      assert.equal(billLogs[0]?.action, 'MODIFY');
      assert.equal(billLogs[0]?.newTotal, 550);

      const templates = await fetchSmsTemplatesV1();
      assert.equal(templates[0]?.id, 'PAID');
      await fetchSmsTemplateByIdV1('PAID');
      const preview = await previewSmsV1({ receiver: '9800000000', templateId: 'PAID' });
      assert.equal(preview.message, 'Rendered preview');
      await sendSmsV1({ receiver: '9800000000', templateId: 'PAID' });
      await sendRawSmsV1({ receiver: '9800000000', message: 'Hello' });

      await calculateVatV1({ items: [{ entityId: 1, amount: 500 }] });
      await fetchVehicleArrearsV1('NA-5-KHA-1111');
      await evaluateLinkedFeesV1({ vehicleType: 'Bus', fiscalYear: '2083/84' });
      await checkReceiptCancellationV1(55);
      await checkInsuranceEligibilityV1('NA-5-KHA-1111');
      await fetchFiscalYearSelectorV1();
      await checkFiscalYearAccessV1('2083/84');
      await fetchDisplacedTaggingV1();

      const historyList = await fetchVehicleHistoryList();
      assert.equal(historyList[0]?.event, 'VEHICLE_NUMBER_CHANGE');
      await fetchVehicleHistoryByIdentifier('NA-5-KHA-1111');
      await recordVehicleHistory({
        vehicleId: 1,
        vehicleNumber: 'NA-5-KHA-1111',
        event: 'VEHICLE_NUMBER_CHANGE',
      });

      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/bills/create')));
      assert.ok(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/backend-api/bills/modify/55')));
      assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/backend-api/bills/delete/55')));
      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/bills/rollback/55')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/backend-api/bills/logs/55')));
      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/sms/send-raw')));
      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/settings/billing/calculate-vat')));
      assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/backend-api/settings/vehicle-management/displaced-tagging')));
      assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/backend-api/vehicles/history/record')));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('executeGlobalSearch searches live backend APIs for members, rules, and receipts without reading QueryClient caches or /api/search', async () => {
    const queryClient = new QueryClient();
    const originalFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      if (url.includes('member-transactions/search')) {
        return new Response(JSON.stringify({
          data: [
            {
              vehicleId: 'v-1',
              vehicleNumber: 'NA-6-KHA-1023',
              ownerName: 'Raju Thapa',
              branch: 'Main Branch',
              status: 'ACTIVE',
            },
          ],
        }), { status: 200 });
      }
      if (url.includes('BillingRuleResource')) {
        return new Response(JSON.stringify([
          {
            id: 'rules-1',
            inner_content: {
              version: 1,
              feeHeads: [{ id: 'fh-1', name: 'नवीकरण शुल्क', fiscalYear: null, status: 'ACTIVE' }],
              fiscalYears: [],
              rules: [
                {
                  id: 'r-1',
                  feeHeadId: 'fh-1',
                  fiscalYear: '2083/84',
                  billingEntityId: '1',
                  scope: 'COMMON',
                  vehicleCategoryId: null,
                  frequency: 'PERIODIC',
                  period: 'FISCAL_YEAR',
                  validity: 'END_OF_FISCAL_YEAR',
                  amount: 1200,
                  status: 'ACTIVE',
                },
              ],
            },
          },
        ]), { status: 200 });
      }
      if (url.includes('BillResource')) {
        const sampleReceipt = createTestReceipt('10', {
          vehicleNumber: 'NA-6-KHA-1023',
          customerName: 'Raju Thapa',
        });
        return new Response(JSON.stringify([
          {
            id: '10',
            inner_content: {
              ...sampleReceipt.bill.content,
              id: '10',
              receiptNumber: 'MAIN.10',
              paymentDate: sampleReceipt.paymentDate,
              status: 'PAID',
              totalAmount: sampleReceipt.totalAmount,
              customerName: 'Raju Thapa',
            },
          },
        ]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    };

    try {
      const results = await executeGlobalSearch('1023', { queryClient });
      assert.equal(results.members.length, 1);
      assert.equal(results.members[0]?.vehicleNumber, 'NA-6-KHA-1023');
      assert.equal(results.receipts.length, 1);
      assert.equal(results.receipts[0]?.receiptNumber, 'MAIN.10');
      assert.ok(requestedUrls.some((url) => url.includes('member-transactions/search')));
      assert.ok(requestedUrls.some((url) => url.includes('BillingRuleResource')));
      assert.ok(requestedUrls.some((url) => url.includes('BillResource')));

      const matchedRules = filterBillingRulesForSearch(
        {
          version: 1,
          feeHeads: [{ id: 'fh-1', name: 'नवीकरण शुल्क', fiscalYear: null, status: 'ACTIVE' }],
          fiscalYears: [],
          rules: [
            {
              id: 'r-1',
              feeHeadId: 'fh-1',
              fiscalYear: '2083/84',
              billingEntityId: '1',
              scope: 'COMMON',
              vehicleCategoryId: null,
              frequency: 'PERIODIC',
              period: 'FISCAL_YEAR',
              validity: 'END_OF_FISCAL_YEAR',
              amount: 1200,
              status: 'ACTIVE',
            },
          ],
        },
        'नवीकरण',
      );
      assert.equal(matchedRules.length, 1);

      const matchedReceipts = filterReceiptsForSearch(
        [createTestReceipt('11', { customerName: 'Kamal Regmi' })],
        'kamal',
      );
      assert.equal(matchedReceipts.length, 1);

      // Even if QueryClient has stale data, failed live backend search must not serve stale cache.
      queryClient.setQueryData(vehicleResourceKeys.list(), [
        {
          vehicleId: 'v-2',
          vehicleNumber: 'LU-1-KHA-9999',
          tqmsVehicleType: 'Bus',
          tqmsVehicleTypeId: '1',
          ownerType: 'INDIVIDUAL',
          branch: 'Butwal',
          sanchalakName: '',
          sawariDhaniName: 'Mina KC',
          ownerCount: 1,
          phone: '9800000001',
          address: 'Butwal',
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
        },
      ]);
      globalThis.fetch = async () => new Response('Server error', { status: 500 });
      await assert.rejects(() => executeGlobalSearch('9999', { queryClient }));
    } finally {
      globalThis.fetch = originalFetch;
      queryClient.clear();
    }
  });

  test('GlobalSearch, receipt-sms, and dashboard-statistics avoid legacy anti-patterns', () => {
    const globalSearchSource = readWorkspaceFile('components', 'common', 'GlobalSearch.tsx');
    assertNoForbiddenPatterns(
      globalSearchSource,
      ['endpoints.internal.globalSearch', '/api/search'],
      'components/common/GlobalSearch.tsx',
    );
    assert.ok(globalSearchSource.includes('executeGlobalSearch('));
    assert.ok(globalSearchSource.includes('/dashboard/receipts?search='));

    const receiptSmsSource = readWorkspaceFile('features', 'receipts', 'api', 'receipt-sms.api.ts');
    assertNoForbiddenPatterns(receiptSmsSource, ["'sms/send'"], 'receipt-sms.api.ts');
    assert.ok(receiptSmsSource.includes('endpoints.sms.send'));

    const dashboardStatsSource = readWorkspaceFile('features', 'dashboard', 'services', 'dashboard-statistics.service.ts');
    assertNoForbiddenPatterns(dashboardStatsSource, ['endpoints.members.'], 'dashboard-statistics.service.ts');
  });
});
