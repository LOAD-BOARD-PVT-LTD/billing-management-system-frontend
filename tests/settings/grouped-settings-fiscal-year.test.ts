import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildGroupedSettingsDocumentFromResolved,
  DEFAULT_GROUPED_SETTINGS,
  fetchGroupedSettingsDocument,
  findGroupedSettingRecord,
} from '@/features/settings/api/grouped-settings.api';
import {
  deriveCalendarFiscalYears,
  fetchFiscalYearManagement,
  updateBillingFiscalYearAccess,
} from '@/features/settings/api/fiscal-year-management.api';
import { saveTqmsSanghBranchFilter } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { saveArrearsRuleSettings, selectArrearsRuleSettings } from '@/features/vehicle/compliance/api/arrears-settings.api';
import { saveLinkedFeeRules, selectLinkedFeeRules } from '@/features/settings/api/linked-fee-rules.api';
import { resolveLinkedBillingRuleIds } from '@/features/billing/utils/resolve-linked-billing-rules';
import { getArrearsListRows } from '@/features/vehicle/compliance/utils/arrears-list';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { fetchNotificationSettings, saveNotificationSettings } from '@/features/notifications/api/notification-settings.api';
import { vehicleResourceToBillingVehicle } from '@/features/reconciliation';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import { apiClient } from '@/lib/api/client';

describe('Grouped SettingResource, Migration, Multi-Active Fiscal Year, and Vehicle SMS Metadata', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.put = originalPut;
  });

  test('migrates legacy keyed SettingResource records into SettingResource/1 for Loadboard sthaniya without losing values', async () => {
    const legacyResources = [
      {
        id: 7,
        resource_name: 'SettingResource',
        inner_content: { key: 'organization-vat', rate: 13, enabled: true, billingEntityIds: ['1'] },
        external_content: null,
      },
      {
        id: 6,
        resource_name: 'SettingResource',
        inner_content: {
          key: 'arrears-list-rules',
          monthlyPaid: { enabled: true, fiscalYearId: '15f21721-50e8-41af-9596-9d8cdb8d6a16', billingRuleId: '5' },
          paidExpired: { enabled: true, billingRuleId: '5' },
        },
        external_content: null,
      },
      {
        id: 5,
        resource_name: 'SettingResource',
        inner_content: {
          key: 'linked-fee-rules',
          rules: [
            {
              id: 'f72c97c7-ddd4-4d35-bbdd-86e4746e57db',
              active: true,
              fiscalYearId: '15f21721-50e8-41af-9596-9d8cdb8d6a16',
              linkedFeeHeadId: '21',
              sourceFeeHeadId: '3',
              oncePerFiscalYear: true,
            },
          ],
          enabled: true,
        },
        external_content: null,
      },
      {
        id: 3,
        resource_name: 'SettingResource',
        inner_content: { key: 'fiscal-year-selector', yearsBack: 4, yearsForward: 1, archivedYears: [] },
        external_content: null,
      },
      {
        id: 1,
        resource_name: 'SettingResource',
        inner_content: { key: 'tqms-sangh-branch-filter', branchName: 'Loadboard sthaniya' },
        external_content: null,
      },
      {
        id: 4,
        resource_name: 'SettingResource',
        inner_content: { key: 'billing-sms-phone', phone: '9600331176', vehicleId: '23437' },
        external_content: { phoneChangeReason: 'Number pariwartan bhayeko' },
      },
      {
        id: 2,
        resource_name: 'SettingResource',
        inner_content: {
          key: 'fiscal-year-management',
          fiscalYears: [{ id: '15f21721-50e8-41af-9596-9d8cdb8d6a16', code: '2082/83', name: '2082/83', status: 'ACTIVE', endDate: '2026-07-16', startDate: '2025-07-17' }],
        },
        external_content: null,
      },
    ];

    let putPath = '';
    let putBody: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => (legacyResources as T);
    apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
      putPath = path;
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    const doc = await fetchGroupedSettingsDocument();
    assert.equal(doc.resourceId, '1');
    assert.equal(doc.needsMigration, true);
    assert.equal(doc.settings.SanghBranch, 'Loadboard sthaniya');
    assert.deepEqual(doc.settings.vat, { enabled: true, rate: 13, billingEntityIds: ['1'] });
    assert.equal(doc.settings.arrears.monthlyPaid.billingRuleId, '5');
    assert.equal(doc.settings.linkedFeeRules.enabled, true);
    assert.equal(doc.settings.linkedFeeRules.rules.length, 1);
    assert.deepEqual(doc.settings.fiscalYear.billingAccess, {
      previousYear: null,
      nextYear: null,
    });

    // Saving any section writes the consolidated object to SettingResource/1
    await saveLinkedFeeRules(doc.settings.linkedFeeRules, { resourceId: doc.resourceId, settings: doc.settings.linkedFeeRules });
    assert.equal(putPath, 'update/SettingResource/1');
    assert.equal(putBody?.id, 1);
    const savedContent = putBody?.inner_content as Record<string, unknown>;
    assert.equal(((savedContent.integrations as Record<string, unknown>).tqms as Record<string, unknown>).SanghBranch, 'Loadboard sthaniya');
    assert.deepEqual((savedContent.billing as Record<string, unknown>).vat, { enabled: true, rate: 13, billingEntityIds: ['1'] });
  });

  test('fetchGroupedSettingsDocument matches record by SanghBranch and preserves all sections including string activeFiscalYears', async () => {
    apiClient.get = async <T>(): Promise<T> => ([
      {
        id: 11,
        resource_name: 'SettingResource',
        inner_content: {
          schemaVersion: 1,
          integrations: { tqms: { SanghBranch: 'Other Branch' } },
          billing: { vat: { enabled: false, rate: 13, billingEntityIds: [] } },
        },
      },
      {
        id: 12,
        resource_name: 'SettingResource',
        inner_content: {
          schemaVersion: 1,
          integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
          fiscalYear: {
            selector: { yearsBack: 4, yearsForward: 1, archivedYears: [] },
            activeFiscalYears: '2083/84',
            billingAccess: {
              previousYear: {
                fiscalYear: '2082/83',
                status: 'OPEN',
                updatedAt: '2026-11-22T05:56:33.000Z',
                updatedBy: 'System Administrator',
              },
              nextYear: null,
            },
          },
          billing: {
            arrears: {
              monthlyPaid: { enabled: true, fiscalYear: '2082/83', billingRuleId: '5' },
              paidExpired: { enabled: true, billingRuleId: '5' },
            },
            linkedFeeRules: {
              enabled: true,
              rules: [
                {
                  id: 'r1',
                  active: true,
                  fiscalYear: '2082/83',
                  linkedFeeHeadId: '21',
                  sourceFeeHeadId: '3',
                  oncePerFiscalYear: true,
                },
              ],
            },
            vat: { enabled: true, rate: 13, billingEntityIds: ['1'] },
          },
        },
      },
    ] as T);

    const doc = await fetchGroupedSettingsDocument('loadboard sthaniya');
    assert.equal(doc.resourceId, '12');
    assert.equal(doc.settings.SanghBranch, 'Loadboard sthaniya');
    assert.deepEqual(doc.settings.fiscalYear.billingAccess, {
      previousYear: {
        fiscalYear: '2082/83',
        status: 'OPEN',
        updatedAt: '2026-11-22T05:56:33.000Z',
        updatedBy: 'System Administrator',
      },
      nextYear: null,
    });
    assert.equal(doc.settings.arrears.monthlyPaid.fiscalYear, '2082/83');
    assert.equal(doc.settings.arrears.monthlyPaid.billingRuleId, '5');
    assert.equal(doc.settings.linkedFeeRules.enabled, true);
    assert.equal(doc.settings.linkedFeeRules.rules[0].fiscalYear, '2082/83');
    assert.deepEqual(doc.settings.vat, { enabled: true, rate: 13, billingEntityIds: ['1'] });
  });

  test('updating one section or smsSettings preserves sibling sections and SanghBranch', async () => {
    let putBody: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => ([{
      id: 1,
      resource_name: 'SettingResource',
      inner_content: {
        schemaVersion: 1,
        integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
        billing: {
          vat: { enabled: true, rate: 13, billingEntityIds: ['1'] },
        },
      },
    }] as T);
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    await saveArrearsRuleSettings(
      {
        paidExpired: { enabled: true, billingRuleId: '5' },
        monthlyPaid: { enabled: true, fiscalYear: '2083/84', billingRuleId: '5' },
      },
      { resourceId: '1', settings: DEFAULT_GROUPED_SETTINGS.arrears },
    );

    const content = putBody?.inner_content as Record<string, unknown>;
    assert.equal(putBody?.id, 1);
    assert.equal(((content.integrations as Record<string, unknown>).tqms as Record<string, unknown>).SanghBranch, 'Loadboard sthaniya');
    assert.deepEqual((content.billing as Record<string, unknown>).vat, { enabled: true, rate: 13, billingEntityIds: ['1'] });

    const smsDoc = await fetchNotificationSettings();
    await saveNotificationSettings(smsDoc.settings, smsDoc);
    assert.deepEqual(((putBody?.inner_content as Record<string, unknown>).billing as Record<string, unknown>).vat, { enabled: true, rate: 13, billingEntityIds: ['1'] });

    await saveTqmsSanghBranchFilter('Loadboard sthaniya', { resourceId: '1', branchName: '' });
  });

  test('persists monthly-paid configuration as a fee head rather than a billing rule', async () => {
    let putBody: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => ([{
      id: 1,
      resource_name: 'SettingResource',
      inner_content: { schemaVersion: 1, integrations: { tqms: { SanghBranch: '' } } },
    }] as T);
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    await saveArrearsRuleSettings(
      {
        ...DEFAULT_GROUPED_SETTINGS.arrears,
        monthlyPaid: { enabled: true, fiscalYear: 'fy-1', feeHeadId: 'monthly-fee-head' },
      },
      { resourceId: '1', settings: DEFAULT_GROUPED_SETTINGS.arrears },
    );

    const content = putBody?.inner_content as Record<string, unknown>;
    const billing = content.billing as Record<string, unknown>;
    const arrears = billing.arrears as Record<string, unknown>;
    assert.deepEqual(arrears.monthlyPaid, {
      enabled: true,
      fiscalYear: 'fy-1',
      feeHeadId: 'monthly-fee-head',
    });
  });

  test('current fiscal year is always auto-active and previous/next year billing access can be opened and closed', async () => {
    let serverSetting = {
      id: 1,
      resource_name: 'SettingResource',
      inner_content: {
        schemaVersion: 1,
        integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
        fiscalYear: {
          selector: { yearsBack: 4, yearsForward: 1, archivedYears: [] },
          billingAccess: { previousYear: null, nextYear: null },
        },
        billing: {
          vat: { enabled: true, rate: 13, billingEntityIds: ['1'] },
          arrears: {
            monthlyPaid: { enabled: true, fiscalYear: '2082/83', billingRuleId: '5' },
            paidExpired: { enabled: true, billingRuleId: '5' },
          },
          linkedFeeRules: { enabled: true, rules: [] },
        },
        notifications: { sms: { templates: DEFAULT_GROUPED_SETTINGS.smsSettings.templates } },
      },
    };
    let lastPutBody: Record<string, unknown> | undefined;
    const baseDate = new Date('2026-11-22T06:00:00Z'); // BS 2083 (Mangsir) -> 2083/84
    apiClient.get = async <T>(): Promise<T> => ([serverSetting] as T);
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      lastPutBody = body as Record<string, unknown>;
      serverSetting = lastPutBody as typeof serverSetting;
      return undefined as T;
    };

    const initial = await fetchFiscalYearManagement(baseDate);
    assert.equal(initial.currentFiscalYear, '2083/84');
    assert.equal(initial.previousYearControl.fiscalYear, '2082/83');
    assert.equal(initial.previousYearControl.status, 'CLOSED');
    assert.equal(initial.nextYearControl.fiscalYear, '2084/85');
    assert.equal(initial.nextYearControl.status, 'CLOSED');
    assert.deepEqual(initial.billingFiscalYears.map((y) => y.name), ['2083/84']);
    const defaultYear = initial.fiscalYears.find((y) => y.isDefault);
    assert.equal(defaultYear?.name, '2083/84');
    assert.equal(defaultYear?.status, 'ACTIVE');

    // Open previous year (2082/83)
    const openedPrevAt = new Date('2026-11-22T06:05:00Z');
    const afterOpenPrev = await updateBillingFiscalYearAccess(
      'previousYear',
      'OPEN',
      'System Administrator',
      initial,
      baseDate,
      openedPrevAt,
    );
    assert.equal(afterOpenPrev.previousYearControl.status, 'OPEN');
    assert.equal(afterOpenPrev.previousYearControl.updatedAt, '2026-11-22T06:05:00.000Z');
    assert.equal(afterOpenPrev.previousYearControl.updatedBy, 'System Administrator');
    assert.deepEqual(afterOpenPrev.billingFiscalYears.map((y) => y.name), ['2083/84', '2082/83']);

    const innerAfterPrev = lastPutBody?.inner_content as Record<string, unknown>;
    assert.deepEqual((innerAfterPrev.billing as Record<string, unknown>).vat, {
      enabled: true,
      rate: 13,
      billingEntityIds: ['1'],
    });
    assert.equal(
      ((innerAfterPrev.integrations as Record<string, unknown>).tqms as Record<string, unknown>).SanghBranch,
      'Loadboard sthaniya',
    );
    assert.equal('activeFiscalYears' in (innerAfterPrev.fiscalYear as Record<string, unknown>), false);

    // Open next year (2084/85)
    const openedNextAt = new Date('2026-11-22T06:10:00Z');
    const afterOpenNext = await updateBillingFiscalYearAccess(
      'nextYear',
      'OPEN',
      'System Administrator',
      afterOpenPrev,
      baseDate,
      openedNextAt,
    );
    assert.equal(afterOpenNext.nextYearControl.status, 'OPEN');
    assert.deepEqual(
      afterOpenNext.billingFiscalYears.map((y) => y.name),
      ['2084/85', '2083/84', '2082/83'],
    );

    // Close next year (2084/85)
    const closedNextAt = new Date('2026-11-22T06:15:00Z');
    const afterCloseNext = await updateBillingFiscalYearAccess(
      'nextYear',
      'CLOSED',
      'Ram Admin',
      afterOpenNext,
      baseDate,
      closedNextAt,
    );
    assert.equal(afterCloseNext.nextYearControl.status, 'CLOSED');
    assert.equal(afterCloseNext.nextYearControl.updatedAt, '2026-11-22T06:15:00.000Z');
    assert.equal(afterCloseNext.nextYearControl.updatedBy, 'Ram Admin');
    assert.deepEqual(afterCloseNext.billingFiscalYears.map((y) => y.name), ['2083/84', '2082/83']);

    // Automatic transition & reset when calendar rolls into 2084/85 (Shrawan BS 2084)
    const rolledOver = await fetchFiscalYearManagement(new Date('2027-07-20T06:00:00Z'));
    assert.equal(rolledOver.currentFiscalYear, '2084/85');
    assert.equal(rolledOver.previousYearControl.fiscalYear, '2083/84');
    assert.equal(rolledOver.previousYearControl.status, 'CLOSED');
    assert.equal(rolledOver.nextYearControl.fiscalYear, '2085/86');
    assert.equal(rolledOver.nextYearControl.status, 'CLOSED');
    assert.deepEqual(rolledOver.billingFiscalYears.map((y) => y.name), ['2084/85']);
    const rolledCalendar = deriveCalendarFiscalYears({
      baseDate: new Date('2027-07-20T06:00:00Z'),
      billingAccess: afterOpenNext.groupedSettings.fiscalYear.billingAccess,
    });
    assert.deepEqual(
      rolledCalendar.filter((y) => y.status === 'ACTIVE').map((y) => y.name),
      ['2084/85'],
    );
  });

  test('vehicleResourceToBillingVehicle reads smsPhone from metadata and defaults to TQMS owner phone when unchanged', () => {
    const baseResource: VehicleResourceDocument = {
      id: '100',
      resource: { id: 100, resource_name: 'VehicleResource' },
      innerContent: {
        VehicleId: '101',
        VehicleNumber: 'Ba 1 Ja 1234',
        VehicleType: 'Taxi',
        Owners: [{ Name: 'Ram Bahadur', Phone: '9841000001', isDhani: true }],
      },
      externalContent: {},
    };

    const unchanged = vehicleResourceToBillingVehicle(baseResource);
    assert.equal(unchanged.phone, '9841000001');
    assert.equal(unchanged.smsPhone, '9841000001');

    const withMetadataSms: VehicleResourceDocument = {
      ...baseResource,
      innerContent: {
        ...baseResource.innerContent,
        metadata: { smsPhone: '9851223344' },
      },
    };
    const changed = vehicleResourceToBillingVehicle(withMetadataSms);
    assert.equal(changed.phone, '9841000001');
    assert.equal(changed.smsPhone, '9851223344');
  });

  test('resolves and saves linked fee rules from bootstrap-resolved settings and tenant-scoped grouped records', async () => {
    const sampleRule = {
      id: 'linked-rule-1',
      fiscalYear: '2083/2084',
      sourceFeeHeadId: 'fh-1',
      linkedFeeHeadId: 'fh-2',
      active: true,
      oncePerFiscalYear: false,
    };

    const resolvedDoc = buildGroupedSettingsDocumentFromResolved({
      schemaVersion: 1,
      billing: {
        linkedFeeRules: {
          enabled: true,
          rules: [sampleRule],
        },
      },
    });
    assert.ok(resolvedDoc);
    const selectedFromResolved = selectLinkedFeeRules(resolvedDoc);
    assert.equal(selectedFromResolved.settings.enabled, true);
    assert.equal(selectedFromResolved.settings.rules.length, 1);
    assert.equal(selectedFromResolved.settings.rules[0]?.id, 'linked-rule-1');

    // Empty-SanghBranch grouped record is still matched when tenant SanghBranch is provided
    const emptyBranchRecord = {
      id: 42,
      resource_name: 'SettingResource',
      inner_content: {
        schemaVersion: 1,
        billing: {
          linkedFeeRules: {
            enabled: true,
            rules: [sampleRule],
          },
        },
      },
      external_content: null,
    };
    const found = findGroupedSettingRecord([emptyBranchRecord], 'Loadboard sthaniya');
    assert.ok(found);
    assert.equal(found.resourceId, '42');
    assert.equal(found.settings.linkedFeeRules.rules.length, 1);

    // Saving linked fee rules for a tenant sets SanghBranch cleanly via PUT when resource exists
    let putUrl = '';
    let putBody: Record<string, unknown> | null = null;
    apiClient.get = async <T>() => [emptyBranchRecord] as T;
    apiClient.put = async <T>(url: string, body: unknown) => {
      putUrl = url;
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    const saved = await saveLinkedFeeRules(
      { enabled: true, rules: [sampleRule] },
      { resourceId: '42', settings: { enabled: true, rules: [] } },
      'Loadboard sthaniya',
    );
    assert.equal(saved.resourceId, '42');
    assert.equal(putUrl, 'update/SettingResource/42');
    assert.ok(putBody);
    const inner = (putBody as Record<string, unknown>).inner_content as Record<string, unknown>;
    assert.equal(
      ((inner.integrations as Record<string, unknown>).tqms as Record<string, unknown>).SanghBranch,
      'Loadboard sthaniya',
    );

    // Normalized fiscal-year matching activates linked rules even if delimiter differs
    const linkedResolution = resolveLinkedBillingRuleIds({
      settings: { enabled: true, rules: [sampleRule] },
      fiscalYear: '2083-2084',
      rules: [
        {
          id: 'rule-src',
          scope: 'COMMON',
          billingEntityId: null,
          vehicleCategoryId: null,
          feeHeadId: 'fh-1',
          fiscalYear: '2083-2084',
          amount: 500,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          status: 'ACTIVE',
        },
        {
          id: 'rule-dst',
          scope: 'COMMON',
          billingEntityId: null,
          vehicleCategoryId: null,
          feeHeadId: 'fh-2',
          fiscalYear: '2083-2084',
          amount: 300,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          status: 'ACTIVE',
        },
      ],
      selectedRuleIds: new Set(['rule-src']),
      coveredFeeHeadIds: new Set(),
      suppressedRuleIds: new Set(),
    });
    assert.equal(linkedResolution.selectedRuleIds.has('rule-dst'), true);
    assert.equal(linkedResolution.autoLinkedRuleIds.has('rule-dst'), true);
  });

  test('hydrates arrears.monthlyPaid, arrears.paidExpired, linkedFeeRules, and vat from bootstrap settingsResolved payload', () => {
    const settingsResolved = {
      schemaVersion: 1,
      billing: {
        vat: { rate: 13.0, enabled: true, billingEntityIds: ['10'] },
        arrears: {
          monthlyPaid: { enabled: true, fiscalYear: '2083/84', billingRuleId: '136' },
          paidExpired: { enabled: true, billingRuleId: '12' },
        },
        linkedFeeRules: {
          enabled: true,
          rules: [
            {
              id: '33305d86-e3a2-4252-a0b4-39c986b8d5f1',
              active: true,
              fiscalYear: '2083/84',
              linkedFeeHeadId: '137',
              sourceFeeHeadId: '161',
              oncePerFiscalYear: true,
            },
          ],
        },
      },
      integrations: {
        tqms: { SanghBranch: 'Loadboard sthaniya' },
      },
    };

    const groupedDoc = buildGroupedSettingsDocumentFromResolved(settingsResolved);
    assert.ok(groupedDoc);
    assert.equal(groupedDoc.settings.SanghBranch, 'Loadboard sthaniya');
    assert.equal(groupedDoc.settings.vat.enabled, true);
    assert.deepEqual(groupedDoc.settings.vat.billingEntityIds, ['10']);

    const arrears = selectArrearsRuleSettings(groupedDoc);
    assert.equal(arrears.settings.paidExpired.enabled, true);
    assert.equal(arrears.settings.paidExpired.billingRuleId, '12');
    assert.equal(arrears.settings.monthlyPaid.enabled, true);
    assert.equal(arrears.settings.monthlyPaid.fiscalYear, '2083/84');
    assert.equal(arrears.settings.monthlyPaid.billingRuleId, '136');

    const linked = selectLinkedFeeRules(groupedDoc);
    assert.equal(linked.settings.enabled, true);
    assert.equal(linked.settings.rules[0]?.linkedFeeHeadId, '137');

    const receipts: ReceiptRecord[] = [
      {
        id: 'r-match',
        receiptNumber: 'MAIN-1',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/2084',
        branchName: 'Main',
        vehicleNumber: 'Ga 1 Kha 9901',
        customerName: 'Owner 1',
        paymentMethod: 'Cash',
        billingDate: '2026-08-01',
        paymentDate: '2026-08-01',
        validUntil: '2026-09-01',
        finalDigits: '9901',
        status: 'PAID',
        organizationName: 'Sangh',
        userName: 'Admin',
        printedCopyCount: 1,
        totalAmount: 500,
        bill: {
          id: 'r-match',
          receiptNumber: 'MAIN-1',
          createdAt: '2026-08-01T00:00:00Z',
          content: {
            fiscalYear: '2083/2084',
            fiscalYearName: '2083/2084',
            billingType: 'MEMBERSHIP',
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
            vehicle: { id: 'v-match', vehicleNumber: 'Ga 1 Kha 9901', vehicleType: 'Truck', ownerName: 'Owner 1', phone: '9800000000', address: '' },
            billingDate: '2026-08-01',
            periodStart: '2026-08-01',
            periodEnd: '2026-09-01',
            billingMonths: 1,
            items: [{ ruleId: '136', feeHeadId: 'fh-m', title: 'Monthly', billingEntityId: '10', billingEntity: 'Sangh', amount: 500 }],
            subtotal: 500,
            discount: 0,
            total: 500,
            paymentMethod: 'Cash',
            note: '',
          },
        },
      },
      {
        id: 'r-other',
        receiptNumber: 'MAIN-2',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        branchName: 'Main',
        vehicleNumber: 'Ga 1 Kha 9902',
        customerName: 'Owner 2',
        paymentMethod: 'Cash',
        billingDate: '2026-08-01',
        paymentDate: '2026-08-01',
        validUntil: '2026-09-01',
        finalDigits: '9902',
        status: 'PAID',
        organizationName: 'Sangh',
        userName: 'Admin',
        printedCopyCount: 1,
        totalAmount: 500,
        bill: {
          id: 'r-other',
          receiptNumber: 'MAIN-2',
          createdAt: '2026-08-01T00:00:00Z',
          content: {
            fiscalYear: '2083/84',
            fiscalYearName: '2083/84',
            billingType: 'MEMBERSHIP',
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
            vehicle: { id: 'v-other', vehicleNumber: 'Ga 1 Kha 9902', vehicleType: 'Truck', ownerName: 'Owner 2', phone: '9800000000', address: '' },
            billingDate: '2026-08-01',
            periodStart: '2026-08-01',
            periodEnd: '2026-09-01',
            billingMonths: 1,
            items: [{ ruleId: '999', feeHeadId: 'fh-o', title: 'Other', billingEntityId: '10', billingEntity: 'Sangh', amount: 500 }],
            subtotal: 500,
            discount: 0,
            total: 500,
            paymentMethod: 'Cash',
            note: '',
          },
        },
      },
    ];

    const monthlyRows = getArrearsListRows({
      view: 'monthlyPaid',
      vehicles: [],
      receipts,
      paidExpiredRuleId: arrears.settings.paidExpired.billingRuleId,
      monthlyFiscalYear: arrears.settings.monthlyPaid.fiscalYear,
      monthlyRuleId: arrears.settings.monthlyPaid.billingRuleId,
    });
    assert.deepEqual(monthlyRows.map((row) => row.vehicleId), ['v-match']);
  });

  test('persists paid-expired configuration as a fee head and filters expired receipts by feeHeadId', async () => {
    let putBody: Record<string, unknown> | undefined;
    apiClient.get = async <T>(): Promise<T> => ([{
      id: 1,
      resource_name: 'SettingResource',
      inner_content: { schemaVersion: 1, integrations: { tqms: { SanghBranch: '' } } },
    }] as T);
    apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    await assert.rejects(
      () => saveArrearsRuleSettings(
        {
          paidExpired: { enabled: true, feeHeadId: '' },
          monthlyPaid: { enabled: false, fiscalYear: '', feeHeadId: '' },
        },
        { resourceId: '1', settings: DEFAULT_GROUPED_SETTINGS.arrears },
      ),
      { message: 'तिरेको तर म्याद सकिएको सूचीका लागि शुल्क शीर्षक छान्नुहोस्।' },
    );

    await saveArrearsRuleSettings(
      {
        paidExpired: { enabled: true, feeHeadId: 'fh-expired-target' },
        monthlyPaid: { enabled: false, fiscalYear: '', feeHeadId: '' },
      },
      { resourceId: '1', settings: DEFAULT_GROUPED_SETTINGS.arrears },
    );

    const content = putBody?.inner_content as Record<string, unknown>;
    const billing = content.billing as Record<string, unknown>;
    const arrears = billing.arrears as Record<string, unknown>;
    assert.deepEqual(arrears.paidExpired, {
      enabled: true,
      feeHeadId: 'fh-expired-target',
    });

    const receipts: ReceiptRecord[] = [
      {
        id: 'r-exp-match',
        receiptNumber: 'MAIN-1',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        branchName: 'Main',
        vehicleNumber: 'Ga 1 Kha 9911',
        customerName: 'Owner 1',
        paymentMethod: 'Cash',
        billingDate: '2024-01-01',
        paymentDate: '2024-01-01',
        validUntil: '2024-02-01',
        finalDigits: '9911',
        status: 'PAID',
        organizationName: 'Sangh',
        userName: 'Admin',
        printedCopyCount: 1,
        totalAmount: 500,
        bill: {
          id: 'r-exp-match',
          receiptNumber: 'MAIN-1',
          createdAt: '2024-01-01T00:00:00Z',
          content: {
            fiscalYear: '2083/84',
            fiscalYearName: '2083/84',
            billingType: 'MEMBERSHIP',
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
            vehicle: { id: 'v-exp-match', vehicleNumber: 'Ga 1 Kha 9911', vehicleType: 'Truck', ownerName: 'Owner 1', phone: '9800000000', address: '' },
            billingDate: '2024-01-01',
            periodStart: '2024-01-01',
            periodEnd: '2024-02-01',
            billingMonths: 1,
            items: [{ ruleId: 'rule-1', feeHeadId: 'fh-expired-target', title: 'Target', billingEntityId: '10', billingEntity: 'Sangh', amount: 500 }],
            subtotal: 500,
            discount: 0,
            total: 500,
            paymentMethod: 'Cash',
            note: '',
          },
        },
      },
      {
        id: 'r-exp-other',
        receiptNumber: 'MAIN-2',
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        branchName: 'Main',
        vehicleNumber: 'Ga 1 Kha 9912',
        customerName: 'Owner 2',
        paymentMethod: 'Cash',
        billingDate: '2024-01-01',
        paymentDate: '2024-01-01',
        validUntil: '2024-02-01',
        finalDigits: '9912',
        status: 'PAID',
        organizationName: 'Sangh',
        userName: 'Admin',
        printedCopyCount: 1,
        totalAmount: 500,
        bill: {
          id: 'r-exp-other',
          receiptNumber: 'MAIN-2',
          createdAt: '2024-01-01T00:00:00Z',
          content: {
            fiscalYear: '2083/84',
            fiscalYearName: '2083/84',
            billingType: 'MEMBERSHIP',
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
            vehicle: { id: 'v-exp-other', vehicleNumber: 'Ga 1 Kha 9912', vehicleType: 'Truck', ownerName: 'Owner 2', phone: '9800000000', address: '' },
            billingDate: '2024-01-01',
            periodStart: '2024-01-01',
            periodEnd: '2024-02-01',
            billingMonths: 1,
            items: [{ ruleId: 'rule-2', feeHeadId: 'fh-other', title: 'Other', billingEntityId: '10', billingEntity: 'Sangh', amount: 500 }],
            subtotal: 500,
            discount: 0,
            total: 500,
            paymentMethod: 'Cash',
            note: '',
          },
        },
      },
    ];

    const paidExpiredRows = getArrearsListRows({
      view: 'paidExpired',
      vehicles: [],
      receipts,
      paidExpiredFeeHeadId: 'fh-expired-target',
      monthlyFiscalYear: '',
      monthlyFeeHeadId: '',
    });
    assert.deepEqual(paidExpiredRows.map((row) => row.vehicleId), ['v-exp-match']);
  });
});
