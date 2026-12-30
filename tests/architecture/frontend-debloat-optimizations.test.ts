import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { QueryClient } from '@tanstack/react-query';

import { seedBootstrapCaches } from '@/contexts/bootstrap-context';
import { billingRulesApi } from '@/features/billing-rules/api/billingRulesApi';
import { readVehicleManagementTags } from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { parseTqmsVehicleSearchMatches } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import { normalizeBootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { normalizeDashboardOverviewPayload } from '@/features/dashboard/api/dashboard-overview.api';
import {
  DEFAULT_SMS_TEMPLATES,
  REDACTED_SECRET_PLACEHOLDER,
  saveNotificationSettings,
  saveSmsProviderConfig,
} from '@/features/notifications/api/notification-settings.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { parseBranchList } from '@/features/administration/branches/schemas/branch.schema';
import { executeGlobalSearch } from '@/lib/search/global-search.service';
import { normalizeVehicleCompliancePayload } from '@/features/vehicle/api/vehicles-projected.api';
import { hasSufficientDocumentCompliance } from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import { fetchBatchTqmsVehicleCompliance } from '@/features/vehicle/tqms/api/tqms-vehicle-details.api';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { accessKeys, administrationKeys, permissionsKeys, settingsKeys } from '@/lib/query/query-keys';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Frontend Debloat & Optimization Regressions', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.put = originalPut;
  });

  test('normalizeBootstrapPayload detects partial vs complete branch payloads and seedBootstrapCaches seeds keys synchronously', () => {
    const partialBootstrap = normalizeBootstrapPayload({
      user: { id: '3', tenantId: 'loadboard-sthaniya', role: 'Admin' },
      permissions: { id: 10, role: 'Admin', status: 'ACTIVE', allow: { BillResource: ['READ'] } },
      access: { sthaniyaBranches: ['Loadboard sthaniya'], allBranches: false },
      branches: [{ id: '10', code: 'LB-01', name: 'Loadboard sthaniya', status: 'ACTIVE' }],
      fiscalYears: { current: '2083/84', selectable: ['2083/84', '2082/83'], archived: [] },
      settingsResolved: {
        schemaVersion: 1,
        integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
        billing: { vat: { enabled: true, rate: 13.32, billingEntityIds: ['1'] } },
      },
    });
    assert.ok(partialBootstrap);
    assert.equal(partialBootstrap.hasCompleteBranchDetails, false);

    const queryClient = new QueryClient();
    seedBootstrapCaches(queryClient, partialBootstrap, {
      id: '3',
      tenantId: 'loadboard-sthaniya',
      role: 'Admin' as never,
    });

    assert.ok(queryClient.getQueryData(permissionsKeys.me('3', 'loadboard-sthaniya', 'Admin')));
    assert.ok(queryClient.getQueryData(accessKeys.selectableBranches()));
    assert.ok(queryClient.getQueryData(settingsKeys.resolved()));
    assert.ok(queryClient.getQueryData(settingsKeys.resolvedGrouped()));
    assert.ok(queryClient.getQueryData(settingsKeys.fiscalYearSelector()));
    assert.equal(queryClient.getQueryData(administrationKeys.branches()), undefined);

    const completeBootstrap = normalizeBootstrapPayload({
      user: { id: '3', branchId: 10 },
      branches: [{
        id: '10',
        code: 'LB-01',
        name: 'Loadboard sthaniya',
        allowManualReceiptAmountOverride: true,
        status: 'ACTIVE',
      }],
      billingEntities: [
        {
          id: '1',
          resource_name: 'BillingEntityResource',
          inner_content: { Entity: 'Narayani Sangh', PAN: '123', Status: 'ACTIVE', Default: true },
        },
        {
          id: '2',
          entity: 'Secondary Entity',
          status: 'ACTIVE',
          isDefault: false,
        },
      ],
      fiscalYears: { current: '2083/84', selectable: ['2083/84'], archived: [] },
    });
    assert.ok(completeBootstrap);
    assert.equal(completeBootstrap.hasCompleteBranchDetails, true);
    assert.equal(completeBootstrap.hasBillingEntities, true);
    assert.equal(completeBootstrap.billingEntities.length, 2);
    assert.equal(completeBootstrap.billingEntities[0]?.entity, 'Narayani Sangh');
    assert.equal(completeBootstrap.billingEntities[0]?.isDefault, true);
    assert.equal(completeBootstrap.billingEntities[1]?.entity, 'Secondary Entity');
    seedBootstrapCaches(queryClient, completeBootstrap, {
      id: '3',
      tenantId: 'loadboard-sthaniya',
      role: 'Admin' as never,
    });
    assert.equal((queryClient.getQueryData(administrationKeys.branches()) as unknown[])?.length, 1);
    assert.equal((queryClient.getQueryData(administrationKeys.billingEntities()) as unknown[])?.length, 2);
    queryClient.clear();
  });

  test('buildGroupedSettingsDocumentFromResolved maps bootstrap.settingsResolved cleanly while protecting secret writes', () => {
    const doc = buildGroupedSettingsDocumentFromResolved({
      schemaVersion: 1,
      integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
      billing: {
        vat: { rate: 13.32, enabled: true, billingEntityIds: ['1', '2'] },
        arrears: {
          paidExpired: { enabled: true, billingRuleId: '117' },
          monthlyPaid: { enabled: true, fiscalYear: '2083/84', billingRuleId: '146' },
        },
        linkedFeeRules: {
          enabled: true,
          rules: [{ id: 'r1', active: true, fiscalYear: '2083/84', sourceFeeHeadId: '137', linkedFeeHeadId: '135', oncePerFiscalYear: true }],
        },
      },
      receipts: { cancellation: { hours: 24, enabled: false } },
      vehicleManagement: { displacedTagging: { enabled: true } },
    });

    assert.ok(doc);
    assert.equal(doc.resourceId, null);
    assert.equal(doc.settings.SanghBranch, 'Loadboard sthaniya');
    assert.equal(doc.settings.vat.enabled, true);
    assert.equal(doc.settings.vat.rate, 13.32);
    assert.equal(doc.settings.arrears.monthlyPaid.billingRuleId, '146');
    assert.equal(doc.settings.linkedFeeRules.rules.length, 1);
    assert.equal(doc.settings.displacedTagging.enabled, true);

    const notificationHook = readWorkspaceFile('features', 'notifications', 'hooks', 'useNotificationSettings.ts');
    assert.equal(notificationHook.includes('requireFullDocument: true'), false);

    const groupedSettingsHook = readWorkspaceFile('features', 'settings', 'hooks', 'useGroupedSettings.ts');
    assert.ok(groupedSettingsHook.includes('useBootstrapContext'));
    assert.ok(groupedSettingsHook.includes('buildGroupedSettingsDocumentFromResolved'));

    const branchesHook = readWorkspaceFile('features', 'administration', 'branches', 'hooks', 'useBranches.ts');
    assert.ok(branchesHook.includes('useBootstrapContext'));

    const billingEntitiesHook = readWorkspaceFile('features', 'administration', 'billing-entities', 'hooks', 'useBillingEntities.ts');
    assert.ok(billingEntitiesHook.includes('useBootstrapContext'));
  });

  test('parseTqmsVehicleSearchMatches synthesizes cache_results when tqms_results is empty and never leaks unlinked cache entries alongside TQMS results', () => {
    const emptyTqmsResult = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [],
        cache_results: [
          {
            cache_id: 9396,
            VehicleId: 35634,
            VehicleType: 'Bulker 12 wheeler',
            VehicleNumber: 'Ga Pra-02-001-JHA-2020',
            Owners: [{ Name: 'Nabina', Phone: '9600000005' }],
            is_in_billing: true,
            is_in_tqms: false,
            has_valid_bill: true,
            valid_bill_resource_id: '330',
            valid_bill_count: 1,
          },
          {
            cache_id: 9999,
            VehicleId: 99999,
            VehicleType: 'Truck',
            VehicleNumber: 'Ga Pra-02-001-JHA-9999',
            Owners: [{ Name: 'Unbilled Owner', Phone: '9800000000' }],
            is_in_billing: true,
            is_in_tqms: false,
            has_valid_bill: false,
          },
        ],
      },
    }, 'JHA');

    assert.equal(emptyTqmsResult.length, 2);
    assert.equal(emptyTqmsResult[0]?.cacheId, '9396');
    assert.equal(emptyTqmsResult[0]?.isInTqms, false);
    assert.equal(emptyTqmsResult[1]?.cacheId, '9999');

    const mixedResult = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [
          {
            VehicleId: 35634,
            VehicleType: 'Bulker 14 wheeler',
            VehicleNumber: 'Ga Pra-02-001-JHA-2020',
            Owners: [{ Name: 'Nabina New', Phone: '9800000001' }],
          },
        ],
        cache_results: [
          {
            cache_id: 9396,
            VehicleId: 35634,
            VehicleType: 'Bulker 12 wheeler',
            VehicleNumber: 'Ga Pra-02-001-JHA-2020',
            Owners: [{ Name: 'Nabina Old', Phone: '9600000005' }],
            has_valid_bill: true,
            valid_bill_resource_id: '330',
          },
          {
            cache_id: 9400,
            VehicleId: 35635,
            VehicleType: 'Truck',
            VehicleNumber: 'Ga Pra-02-001-JHA-2021',
            Owners: [{ Name: 'Old Cached Entry', Phone: '9800000002' }],
            is_in_tqms: false,
            has_valid_bill: true,
            valid_bill_resource_id: '331',
          },
        ],
      },
    }, 'JHA');

    assert.equal(mixedResult.length, 1);
    assert.equal(mixedResult[0]?.tqmsVehicle.vehicleNumber, 'Ga Pra-02-001-JHA-2020');
    assert.equal(mixedResult[0]?.tqmsVehicle.ownerName, 'Nabina New');
    assert.equal(mixedResult[0]?.cacheVehicle?.ownerName, 'Nabina Old');
    assert.equal(mixedResult[0]?.isInTqms, true);
  });

  test('readVehicleManagementTags avoids network fetch when resourceContent carries metadata', async () => {
    let fetchCount = 0;
    apiClient.get = async <T>(): Promise<T> => {
      fetchCount += 1;
      return [{
        id: '7426',
        resource_name: 'VehicleResource',
        inner_content: {
          VehicleId: '35867',
          VehicleNumber: 'GA-12-GA-12',
          metadata: { tags: ['swoyam'] },
        },
      }] as T;
    };

    const cachedVehicle = {
      id: '7426',
      cacheId: '7426',
      vehicleResourceId: '7426',
      tqmsVehicleId: '35867',
      vehicleNumber: 'GA-12-GA-12',
      resourceContent: { metadata: { tags: ['sangh', 'blacklisted'] } },
    } as unknown as BillingVehicle;

    const tagsFromCache = await readVehicleManagementTags(cachedVehicle);
    assert.deepEqual(tagsFromCache, ['sangh']);
    assert.equal(fetchCount, 0);

    const forcedTags = await readVehicleManagementTags(cachedVehicle, { forceNetwork: true });
    assert.deepEqual(forcedTags, ['swoyam']);
    assert.equal(fetchCount, 1);
  });

  test('projected compliance rows mark view and complianceHydrated to short-circuit client TQMS fan-out', () => {
    const page = normalizeVehicleCompliancePayload({
      total: 1,
      rows: [{
        vehicleId: '101',
        vehicleNumber: 'GA-1-KHA-1001',
        vehicleType: 'Bus',
        ownerName: 'Ram',
        phone: '9800000000',
        receiptNumber: 'R-1',
        billingDate: '2083-01-01',
        expiryDate: '',
        complianceHydrated: true,
        complianceStatus: 'unknown',
      }],
    }, { view: 'insurance' });

    assert.ok(page);
    assert.equal(page.view, 'insurance');
    assert.equal(page.rows[0]?.complianceHydrated, true);
    assert.equal(hasSufficientDocumentCompliance(page.rows[0]!, 'insurance'), true);
  });

  test('source regression guards honor all user debloat decisions (#1, #2, #3, #6.1, proxy, compliance race)', () => {
    const registryPage = readWorkspaceFile('features', 'vehicle', 'tqms', 'components', 'TqmsMemberRegistryPage.tsx');
    assert.equal(registryPage.includes('usePrefetchVehicleDetail'), false);
    assert.equal(registryPage.includes('onRowMouseEnter'), false);

    const receiptList = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptList.tsx');
    assert.equal(receiptList.includes('smsTemplatesQuery'), false);
    assert.ok(receiptList.includes('onPrefetchReceipt={(receipt) => prefetchBill(receipt.id)}'));
    assert.ok(receiptList.includes('includeFilterOptions'));

    const tqmsSearchHook = readWorkspaceFile('features', 'billing', 'hooks', 'useTqmsVehicleSearch.ts');
    assert.ok(tqmsSearchHook.includes('const MIN_QUERY_LENGTH = 1;'));
    assert.ok(tqmsSearchHook.includes('staleTime: 60_000'));

    const generalBilling = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx');
    assert.equal(generalBilling.includes('useReceipts('), false);
    assert.equal(generalBilling.includes('useBillsList('), false);

    const compliancePage = readWorkspaceFile('features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx');
    assert.ok(compliancePage.includes('isPlaceholderData'));
    assert.ok(compliancePage.includes('!isStaleProjectedView'));

    const proxyRoute = readWorkspaceFile('app', 'backend-api', '[...path]', 'route.ts');
    assert.ok(proxyRoute.includes("'accept-encoding'"));
    assert.ok(proxyRoute.includes("'content-encoding'"));
    assert.ok(proxyRoute.includes("joinedPath.startsWith('tqms/sync')"));
    assert.ok(proxyRoute.includes("headers['accept-encoding'] = 'identity'"));
    assert.equal(proxyRoute.includes('Buffer.concat'), false);

    assert.ok(tqmsSearchHook.includes('const DEBOUNCE_MS = 250;'));
    assert.ok(compliancePage.includes('rows: isStaleProjectedView ? [] : pageRows'));

    const syncProvider = readWorkspaceFile('provider', 'tenant-organization-sync.tsx');
    assert.ok(syncProvider.includes('enabled: isAuthenticated && !bootstrapLoading'));

    const tenantContext = readWorkspaceFile('contexts', 'tenant-context.tsx');
    assert.ok(tenantContext.includes('extractBootstrapUserBranchId'));

    const billingWorkspace = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
    assert.ok(billingWorkspace.includes('useActiveBillingRules('));
    assert.ok(billingWorkspace.includes('useFiscalYearManagement('));

    const mappingHook = readWorkspaceFile('features', 'billing', 'hooks', 'useVehicleCategoryMapping.ts');
    assert.ok(mappingHook.includes('vehicle.vehicleCategoryId'));

    assert.equal(generalBilling.includes('useFiscalYearManagement('), true);
    assert.equal(generalBilling.includes('useBillingRules('), false);
  });

  test('fetchBatchTqmsVehicleCompliance normalizes camelCase & PascalCase rows and falls back safely on 404', async () => {
    apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
      assert.deepEqual(body, { vehicleNumbers: ['GA-1-KHA-1001', 'GA-1-KHA-1002'], documentType: 'insurance' });
      return {
        items: [
          {
            vehicleNumber: 'GA-1-KHA-1001',
            compliance: {
              insurance: {
                company: 'Neco Insurance',
                expiryBs: '2084-01-01',
              },
            },
          },
          {
            VehicleNumber: 'GA-1-KHA-1002',
            Compliance: {
              Insurance: {
                Company: 'Shikhar Insurance',
                ExpiryBs: '2084-02-01',
              },
            },
          },
        ],
      } as T;
    };

    const hydrated = await fetchBatchTqmsVehicleCompliance(
      ['GA-1-KHA-1001', 'GA-1-KHA-1002'],
      'insurance',
    );
    assert.ok(hydrated);
    assert.equal(hydrated.get('GA-1-KHA-1001')?.Compliance?.Insurance?.Company, 'Neco Insurance');
    assert.equal(hydrated.get('GA-1-KHA-1002')?.Compliance?.Insurance?.Company, 'Shikhar Insurance');

    apiClient.post = async () => {
      throw new Error('Request failed (404): Not Found');
    };
    const missing = await fetchBatchTqmsVehicleCompliance(['GA-1-KHA-1001'], 'insurance');
    assert.equal(missing, null);
  });

  test('parseTqmsVehicleSearchMatches preserves optional vehicleCategoryId and vehicleCategoryName', () => {
    const matches = parseTqmsVehicleSearchMatches({
      Data: {
        tqms_results: [{
          VehicleId: 35867,
          VehicleTypeId: 12,
          vehicleCategoryId: '9',
          vehicleCategoryName: 'Mini Bus',
          VehicleType: 'Mini Bus TQMS',
          VehicleNumber: 'GA-12-GA-12',
          Owners: [{ Name: 'Sita', Phone: '9800000001' }],
        }],
        cache_results: [],
      },
    }, 'GA-12');

    assert.equal(matches[0]?.tqmsVehicle.tqmsVehicleTypeId, '12');
    assert.equal(matches[0]?.tqmsVehicle.vehicleCategoryId, '9');
    assert.equal(matches[0]?.tqmsVehicle.vehicleCategoryName, 'Mini Bus');
  });

  test('billingRulesApi.listActive queries billing-rules/active without extra SettingResource fetch when groupedSettings cached', async () => {
    const requestedUrls: string[] = [];
    const groupedSettings = buildGroupedSettingsDocumentFromResolved({
      schemaVersion: 1,
      billing: { vat: { enabled: false, rate: 0, billingEntityIds: [] } },
    });
    assert.ok(groupedSettings);

    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrls.push(url);
      if (url.startsWith('billing-rules/active')) {
        return {
          fiscalYear: '2083/84',
          total: 2,
          items: [
            {
              id: '501',
              resource_name: 'BillingRuleResource',
              inner_content: {
                resourceType: 'FEE_HEAD',
                name: 'वार्षिक शुल्क',
                code: 'ANNUAL',
                displayOrder: 1,
                fiscalYear: '2083/84',
                status: 'ACTIVE',
              },
            },
            {
              id: '502',
              resource_name: 'BillingRuleResource',
              inner_content: {
                resourceType: 'BILLING_RULE',
                feeHead: { id: '501', name: 'वार्षिक शुल्क' },
                fiscalYear: '2083/84',
                billingEntityId: '1',
                scope: 'COMMON',
                vehicleCategoryId: null,
                frequency: 'ONE_TIME',
                period: null,
                validity: 'SAME_DAY',
                amount: 1000,
                status: 'ACTIVE',
              },
            },
          ],
        } as T;
      }
      throw new Error(`Unexpected GET call: ${url}`);
    };

    const doc = await billingRulesApi.listActive('2083/84', { groupedSettings });
    assert.deepEqual(requestedUrls, ['billing-rules/active?fiscalYear=2083%2F84']);
    assert.equal(doc.config.feeHeads.length, 1);
    assert.equal(doc.config.rules.length, 1);

    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrls.push(url);
      if (url.startsWith('billing-rules/active')) {
        return { fiscalYear: '2083/84', total: 0, items: [] } as T;
      }
      throw new Error(`Unexpected GET call: ${url}`);
    };
    const emptyDoc = await billingRulesApi.listActive('2083/84', { groupedSettings });
    assert.equal(emptyDoc.config.rules.length, 0);

    apiClient.get = async <T>(url: string): Promise<T> => {
      requestedUrls.push(url);
      if (url.startsWith('billing-rules/active')) {
        throw new Error('Request failed (404): Not Found');
      }
      if (url.startsWith('read/BillingRuleResource/all')) {
        return [] as T;
      }
      throw new Error(`Unexpected GET call: ${url}`);
    };
    const fallbackDoc = await billingRulesApi.listActive('2083/84', { groupedSettings });
    assert.equal(fallbackDoc.config.rules.length, 0);
    assert.ok(requestedUrls.some((url) => url === 'read/BillingRuleResource/all'));
  });

  test('dashboard overview preserves isOther + vehicleBreakdownTotalTypes and supports fullBreakdown param', () => {
    const overview = normalizeDashboardOverviewPayload({
      fiscalYear: '2083/84',
      kpis: { totalMembers: 100 },
      vehicleBreakdownTotalTypes: 42,
      vehicleBreakdown: [
        { label: 'बस', count: 50 },
        { label: 'अन्य', count: 25, isOther: true },
      ],
    });
    assert.ok(overview);
    assert.equal(overview.vehicleBreakdownTotalTypes, 42);
    assert.equal(overview.allVehicleSegments[1]?.isOther, true);
    assert.equal(
      endpoints.dashboard.overview({ fiscalYear: '2083/84', fullBreakdown: true }),
      'dashboard/overview?fiscalYear=2083%2F84&fullBreakdown=true',
    );
  });

  test('vehicle blacklist uses projected members/list and bootstrap suppresses duplicate mount calls', () => {
    const blacklistApi = readWorkspaceFile('features', 'vehicle', 'blacklist', 'api', 'vehicle-blacklist.api.ts');
    assert.ok(blacklistApi.includes('endpoints.members.list('));
    assert.ok(blacklistApi.includes("tab: 'all_blacklisted'"));
    assert.equal(blacklistApi.includes('searchResourceFast'), false);
    assert.equal(blacklistApi.includes("'BLACKLISTED'"), true);
    assert.equal(blacklistApi.includes('status/BLACKLISTED'), false);

    const bootstrapContext = readWorkspaceFile('contexts', 'bootstrap-context.tsx');
    assert.ok(bootstrapContext.includes('seedBootstrapCaches(queryClient, data, user)'));

    const permissionsContext = readWorkspaceFile('contexts', 'permissions-context.tsx');
    assert.ok(permissionsContext.includes('!hasBootstrapPermissions'));

    const tenantContext = readWorkspaceFile('contexts', 'tenant-context.tsx');
    assert.ok(tenantContext.includes('!hasBootstrapBranches'));
    assert.ok(tenantContext.includes('!hasBootstrapAccess'));

    const syncProvider = readWorkspaceFile('provider', 'tenant-organization-sync.tsx');
    assert.ok(syncProvider.includes('!hasBootstrapBillingEntities'));
    assert.ok(syncProvider.includes('!hasBootstrapBranches'));
  });

  test('saveSmsProviderConfig and saveNotificationSettings fetch SettingResource only on update and preserve redacted secrets', async () => {
    const requestedGets: string[] = [];
    const putBodies: Array<{ url: string; body: Record<string, unknown> }> = [];

    apiClient.get = (async (url: string) => {
      requestedGets.push(url);
      if (url === 'read/SettingResource/all') {
        return {
          Data: [
            {
              id: 13,
              resource_name: 'SettingResource',
              inner_content: JSON.stringify({
                schemaVersion: 1,
                integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
                notifications: {
                  sms: {
                    enabled: true,
                    provider: 'samayasms',
                    apiKey: 'real-live-key',
                    apiSecret: 'real-live-secret',
                    senderId: 'NYSANGH',
                    baseUrl: 'https://sms.samayasms.com.np/smsapi/index.php',
                    defaultCountryCode: '977',
                    webhookUrl: '',
                    templates: DEFAULT_SMS_TEMPLATES,
                  },
                },
              }),
            },
          ],
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    }) as typeof apiClient.get;

    apiClient.put = (async (url: string, body: unknown) => {
      putBodies.push({ url, body: body as Record<string, unknown> });
      return {};
    }) as typeof apiClient.put;

    const preserved = await saveSmsProviderConfig(
      {
        enabled: true,
        provider: 'samayasms',
        apiKey: REDACTED_SECRET_PLACEHOLDER,
        apiSecret: REDACTED_SECRET_PLACEHOLDER,
        senderId: 'NYSANGH',
        baseUrl: 'https://sms.samayasms.com.np/smsapi/index.php',
        defaultCountryCode: '977',
        webhookUrl: '',
      },
      {
        resourceId: '13',
        settings: {
          enabled: true,
          provider: 'samayasms',
          apiKey: REDACTED_SECRET_PLACEHOLDER,
          apiSecret: REDACTED_SECRET_PLACEHOLDER,
          senderId: 'NYSANGH',
          baseUrl: 'https://sms.samayasms.com.np/smsapi/index.php',
          defaultCountryCode: '977',
          webhookUrl: '',
          templates: DEFAULT_SMS_TEMPLATES,
        },
      },
    );

    assert.equal(requestedGets.filter((u) => u === 'read/SettingResource/all').length, 1);
    assert.equal(putBodies.length, 1);
    assert.equal(putBodies[0]?.url, 'update/SettingResource/13');
    const firstSmsPayload = ((putBodies[0]?.body.inner_content as Record<string, unknown>)
      .notifications as Record<string, unknown>).sms as Record<string, unknown>;
    assert.equal(firstSmsPayload.apiKey, 'real-live-key');
    assert.equal(firstSmsPayload.apiSecret, 'real-live-secret');
    assert.equal(preserved.settings.apiKey, 'real-live-key');

    const updated = await saveNotificationSettings(
      {
        enabled: true,
        provider: 'samayasms',
        apiKey: 'new-key-123',
        apiSecret: 'new-secret-456',
        senderId: 'NYSANGH',
        baseUrl: 'https://sms.samayasms.com.np/smsapi/index.php',
        defaultCountryCode: '977',
        webhookUrl: '',
        templates: DEFAULT_SMS_TEMPLATES,
      },
      { resourceId: '13', settings: preserved.settings },
    );

    assert.equal(requestedGets.filter((u) => u === 'read/SettingResource/all').length, 2);
    assert.equal(putBodies.length, 2);
    const secondSmsPayload = ((putBodies[1]?.body.inner_content as Record<string, unknown>)
      .notifications as Record<string, unknown>).sms as Record<string, unknown>;
    assert.equal(secondSmsPayload.apiKey, 'new-key-123');
    assert.equal(secondSmsPayload.apiSecret, 'new-secret-456');
    assert.equal(updated.settings.apiKey, 'new-key-123');
  });

  test('executeGlobalSearch skips read/BranchResource/all when bootstrap branches are supplied', async () => {
    const requestedUrls: string[] = [];
    apiClient.get = (async (url: string) => {
      requestedUrls.push(url);
      if (url.startsWith('members/list')) {
        return { success: true, data: { items: [], total: 0 } };
      }
      if (url.startsWith('bills/list')) {
        return { success: true, data: { items: [], total: 0 } };
      }
      if (url.startsWith('vehicles/owners')) {
        return { success: true, data: { items: [], total: 0 } };
      }
      if (url === 'read/BillingRuleResource/all') {
        return { Data: [] };
      }
      if (url === 'read/VehicleCategoryResource/all') {
        return { Data: [] };
      }
      return { Data: [] };
    }) as typeof apiClient.get;

    const bootstrapBranches = parseBranchList([
      {
        id: '10',
        resource_name: 'BranchResource',
        inner_content: {
          code: 'MAIN',
          name: 'Main Branch',
          address: 'Hetauda',
          phone: '9800000001',
          contactPerson: 'Hari',
          status: 'ACTIVE',
          billingEntityIds: ['1'],
          allowManualReceiptAmountOverride: false,
        },
      },
    ]);
    const groupedSettings = buildGroupedSettingsDocumentFromResolved({
      schemaVersion: 1,
      fiscalYear: { selector: { yearsBack: 4, yearsForward: 1, archivedYears: [] } },
    });

    const results = await executeGlobalSearch('Hetauda', {
      canReadReceipts: true,
      branches: bootstrapBranches,
      groupedSettings,
    });

    assert.equal(requestedUrls.includes('read/BranchResource/all'), false);
    assert.equal(requestedUrls.includes('read/SettingResource/all'), false);
    assert.equal(results.branches.length, 1);
    assert.equal(results.branches[0]?.name, 'Main Branch');

    const billingRulesHook = readWorkspaceFile('features', 'billing-rules', 'hooks', 'useBillingRules.ts');
    assert.ok(billingRulesHook.includes('buildGroupedSettingsDocumentFromResolved'));
    assert.ok(billingRulesHook.includes('{ groupedSettings }'));

    const receiptsHook = readWorkspaceFile('features', 'receipts', 'hooks', 'use-receipts.ts');
    assert.ok(receiptsHook.includes('useBootstrapFiscalYearSettings'));
    assert.ok(receiptsHook.includes('fiscalYearSettings'));
  });
});
