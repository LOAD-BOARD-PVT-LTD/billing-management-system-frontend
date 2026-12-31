import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';

import { deriveOrganizationConfigFromTenantData } from '@/contexts/organization-context';
import {
  BillingEntitiesTable,
  DEFAULT_TENANT_FALLBACK_ENTITY_ID,
} from '@/features/administration/billing-entities/components/BillingEntitiesTable';
import {
  INVALID_BILLING_ENTITY_LOGO_URL_ERROR,
  isValidBillingEntityLogoUrl,
  parseBillingEntity,
  toBillingEntityRequest,
  validateBillingEntity,
} from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type { BillingEntityFields, BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { BillingRule, FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import { onboardSanghTenant } from '@/features/platform/api/platform-tenants.api';
import { normalizeBootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { derivePlatformOrganizations } from '@/features/platform/utils/derive-platform-tenants';
import {
  extractBrandingEntities,
  resolveBillBranding,
} from '@/shared/document-generation/utils/resolve-bill-branding';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import {
  buildGroupedSettingsDocumentFromResolved,
  DEFAULT_GROUPED_SETTINGS,
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  fetchGroupedSettingsDocument,
  hasResolvedLodbodIntegrationSetting,
  hasResolvedReceiptTemplateSetting,
  normalizeReceiptTemplateRecord,
} from '@/features/settings/api/grouped-settings.api';
import {
  saveReceiptTemplateSettings,
  validateReceiptTemplateSettings,
} from '@/features/settings/api/receipt-template.api';
import {
  buildLodbodFeeHeadOptions,
  normalizeLodbodAllowedFeeHeadIds,
  saveLodbodIntegrationSettings,
  selectLodbodIntegrationSettings,
  summarizeLodbodFeeHeadSelection,
  validateLodbodIntegrationSettings,
} from '@/features/settings/api/lodbod-integration.api';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { apiClient } from '@/lib/api/client';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';

const sampleFiscalYears: FiscalYear[] = [
  {
    id: '2083/84',
    code: '2083/84',
    name: '2083/84',
    startDate: '2026-07-17',
    endDate: '2027-07-16',
    status: 'ACTIVE',
    isDefault: true,
  },
];

const sampleVehicleCategories: VehicleTypeRecord[] = [
  {
    id: 'cat-1',
    category: 'Heavy Truck',
    vehicleTypes: ['Truck 12 wheeler'],
  },
  {
    id: 'cat-2',
    category: 'Container',
    vehicleTypes: ['Container 14 wheeler'],
  },
];

const sampleFeeHeads: FeeHead[] = [
  {
    id: 'fh-late',
    code: 'LATE',
    name: 'बिलम्ब बापत',
    fiscalYear: '2083/84',
    displayOrder: 2,
    status: 'ACTIVE',
  },
  {
    id: 'fh-monthly',
    code: 'MONTHLY',
    name: 'सदस्यता मासिक शुल्क',
    fiscalYear: '2083/84',
    displayOrder: 1,
    status: 'ACTIVE',
  },
  {
    id: 'fh-inactive',
    code: 'OLD',
    name: 'पुरानो शुल्क',
    fiscalYear: '2083/84',
    displayOrder: 3,
    status: 'INACTIVE',
  },
  {
    id: 'fh-empty',
    code: 'EMPTY',
    name: 'नियम नभएको शीर्षक',
    fiscalYear: '2083/84',
    displayOrder: 4,
    status: 'ACTIVE',
  },
];

const sampleRules: BillingRule[] = [
  {
    id: 'r-1',
    feeHeadId: 'fh-late',
    fiscalYear: '2083/84',
    billingEntityId: null,
    scope: 'COMMON',
    vehicleCategoryId: null,
    frequency: 'ONE_TIME',
    period: null,
    validity: 'SAME_DAY',
    amount: 700,
    status: 'ACTIVE',
  },
  {
    id: 'r-2',
    feeHeadId: 'fh-monthly',
    fiscalYear: '2083/84',
    billingEntityId: null,
    scope: 'VEHICLE_TYPE',
    vehicleCategoryId: 'cat-1',
    frequency: 'PERIODIC',
    period: 'MONTH',
    validity: 'END_OF_MONTH',
    amount: 1500,
    status: 'ACTIVE',
  },
  {
    id: 'r-3',
    feeHeadId: 'fh-monthly',
    fiscalYear: '2083/84',
    billingEntityId: null,
    scope: 'VEHICLE_TYPE',
    vehicleCategoryId: 'cat-2',
    frequency: 'PERIODIC',
    period: 'MONTH',
    validity: 'END_OF_MONTH',
    amount: 2000,
    status: 'ACTIVE',
  },
  {
    id: 'r-4',
    feeHeadId: 'fh-monthly',
    fiscalYear: '2083/84',
    billingEntityId: null,
    scope: 'VEHICLE_TYPE',
    vehicleCategoryId: 'cat-2',
    frequency: 'PERIODIC',
    period: 'MONTH',
    validity: 'END_OF_MONTH',
    amount: 9999,
    status: 'INACTIVE',
  },
];

describe('Lodbod Integration Fee Heads SuperAdmin Configuration', () => {
  const originalGet = apiClient.get;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.put = originalPut;
  });

  test('parses integrations.lodbod from grouped and resolved settings with defaults and alias support', () => {
    assert.deepEqual(DEFAULT_GROUPED_SETTINGS.lodbodIntegration, {
      restrictFeeHeads: false,
      allowedFeeHeadIds: [],
    });

    assert.equal(hasResolvedLodbodIntegrationSetting({ schemaVersion: 1, integrations: { tqms: { SanghBranch: 'A' } } }), false);
    assert.equal(
      hasResolvedLodbodIntegrationSetting({
        schemaVersion: 1,
        integrations: { lodbod: { restrictFeeHeads: true, allowedFeeHeadIds: ['135'] } },
      }),
      true,
    );
    assert.equal(
      hasResolvedLodbodIntegrationSetting({
        schemaVersion: 1,
        integrations: { lodbod: { enabled: true } },
      }),
      true,
    );
    assert.equal(
      hasResolvedLodbodIntegrationSetting({
        schemaVersion: 1,
        lodbodIntegration: { allowedFeeHeadIds: [] },
      }),
      true,
    );

    const parsedDoc = buildGroupedSettingsDocumentFromResolved({
      schemaVersion: 1,
      integrations: {
        tqms: { SanghBranch: 'Loadboard sthaniya' },
        lodbod: {
          enabled: true,
          allowedFeeHeadIds: [' 135 ', 148, '135', '', '  ', null],
        },
      },
    });
    assert.ok(parsedDoc);
    assert.deepEqual(parsedDoc.settings.lodbodIntegration, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['135', '148'],
    });
    assert.deepEqual(selectLodbodIntegrationSettings(parsedDoc).settings, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['135', '148'],
    });
  });

  test('validateLodbodIntegrationSettings rejects empty restricted selection and normalizes valid IDs', () => {
    assert.deepEqual(
      normalizeLodbodAllowedFeeHeadIds([' fh-1 ', '', 'fh-2', 'fh-1']),
      ['fh-1', 'fh-2'],
    );

    assert.throws(
      () => validateLodbodIntegrationSettings({
        restrictFeeHeads: true,
        allowedFeeHeadIds: ['  ', ''],
      }),
      /कम्तीमा एउटा शुल्क शीर्षक छान्नुहोस्/u,
    );

    assert.deepEqual(
      validateLodbodIntegrationSettings({
        restrictFeeHeads: false,
        allowedFeeHeadIds: [],
      }),
      {
        restrictFeeHeads: false,
        allowedFeeHeadIds: [],
      },
    );

    assert.deepEqual(
      validateLodbodIntegrationSettings({
        restrictFeeHeads: true,
        allowedFeeHeadIds: [' 135 ', '148', '135'],
      }),
      {
        restrictFeeHeads: true,
        allowedFeeHeadIds: ['135', '148'],
      },
    );
  });

  test('saveLodbodIntegrationSettings persists integrations.lodbod while preserving sibling SettingResource sections', async () => {
    let putPath = '';
    let putBody: Record<string, unknown> | undefined;

    apiClient.get = async <T>(): Promise<T> => ([
      {
        id: 13,
        resource_name: 'SettingResource',
        inner_content: {
          schemaVersion: 1,
          integrations: {
            tqms: { SanghBranch: 'Loadboard sthaniya' },
          },
          billing: {
            vat: { enabled: true, rate: 13, billingEntityIds: ['10'] },
            generalBilling: { enabled: true },
          },
        },
      },
    ] as T);
    apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
      putPath = path;
      putBody = body as Record<string, unknown>;
      return undefined as T;
    };

    const existing = await fetchGroupedSettingsDocument('Loadboard sthaniya');
    const saved = await saveLodbodIntegrationSettings(
      { restrictFeeHeads: true, allowedFeeHeadIds: ['135', ' 148 ', '135'] },
      selectLodbodIntegrationSettings(existing),
      'Loadboard sthaniya',
    );

    assert.equal(putPath, 'update/SettingResource/13');
    assert.equal(putBody?.id, 13);
    assert.equal(saved.resourceId, '13');
    assert.deepEqual(saved.settings, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['135', '148'],
    });

    const inner = putBody?.inner_content as Record<string, unknown>;
    const integrations = inner.integrations as Record<string, unknown>;
    const billing = inner.billing as Record<string, unknown>;

    assert.deepEqual(integrations.tqms, { SanghBranch: 'Loadboard sthaniya' });
    assert.deepEqual(integrations.lodbod, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['135', '148'],
    });
    assert.deepEqual(billing.vat, { enabled: true, rate: 13, billingEntityIds: ['10'] });
    assert.deepEqual(billing.generalBilling, { enabled: true });
  });

  test('buildLodbodFeeHeadOptions and summarizeLodbodFeeHeadSelection aggregate scope, ranges, ordering, and stale heads', () => {
    const options = buildLodbodFeeHeadOptions({
      feeHeads: sampleFeeHeads,
      rules: sampleRules,
      fiscalYears: sampleFiscalYears,
      vehicleCategories: sampleVehicleCategories,
      selectedFeeHeadIds: ['fh-monthly', 'fh-inactive', 'fh-missing'],
    });

    // Active sorted by displayOrder first, selected inactive appended after, unselected inactive omitted
    assert.deepEqual(
      options.map((option) => option.id),
      ['fh-monthly', 'fh-late', 'fh-empty', 'fh-inactive'],
    );

    const monthly = options.find((option) => option.id === 'fh-monthly');
    assert.ok(monthly);
    assert.equal(monthly.scope, 'VEHICLE_TYPE');
    assert.equal(monthly.activeRuleCount, 2);
    assert.equal(monthly.minAmount, 1500);
    assert.equal(monthly.maxAmount, 2000);
    assert.deepEqual(monthly.vehicleCategoryNames, ['Heavy Truck', 'Container']);

    const late = options.find((option) => option.id === 'fh-late');
    assert.ok(late);
    assert.equal(late.scope, 'COMMON');
    assert.equal(late.activeRuleCount, 1);
    assert.equal(late.minAmount, 700);
    assert.equal(late.maxAmount, 700);

    const empty = options.find((option) => option.id === 'fh-empty');
    assert.ok(empty);
    assert.equal(empty.scope, 'UNCONFIGURED');
    assert.equal(empty.activeRuleCount, 0);
    assert.equal(empty.minAmount, null);
    assert.equal(empty.maxAmount, null);

    const inactive = options.find((option) => option.id === 'fh-inactive');
    assert.ok(inactive);
    assert.equal(inactive.isInactive, true);

    const summary = summarizeLodbodFeeHeadSelection(options, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['fh-monthly', 'fh-late', 'fh-inactive', 'fh-missing'],
    });
    assert.equal(summary.totalActiveCount, 3);
    assert.equal(summary.selectedCount, 4);
    assert.equal(summary.commonSelectedCount, 1);
    assert.equal(summary.vehicleTypeSelectedCount, 1);
    assert.deepEqual(summary.staleSelectedIds, ['fh-inactive', 'fh-missing']);
  });

  test('SuperAdmin platform views mount LodbodFeeHeadsControl and follow theme & sticky-header rules', () => {
    const controlSource = readWorkspaceFile('features', 'platform', 'components', 'LodbodFeeHeadsControl.tsx');
    assert.ok(controlSource.includes('isSuperAdmin'));
    assert.ok(controlSource.includes('SuperAdmin access is required to modify Lodbod integration fee heads.'));
    assert.ok(controlSource.includes('role="radiogroup"'));
    assert.ok(controlSource.includes('integrations.lodbod'));
    assert.ok(controlSource.includes('Online Payment'));
    assertNoForbiddenPatterns(
      controlSource,
      ['violet-', 'indigo-', 'sticky top-0'],
      'features/platform/components/LodbodFeeHeadsControl.tsx',
    );

    const dashboardSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformDashboard.tsx');
    assert.ok(dashboardSource.includes('LodbodFeeHeadsControl'));
    assert.ok(dashboardSource.includes('OrganizationFormPanel'));
    assert.equal(dashboardSource.includes('OrganizationFormDialog'), false);

    const integrationsConsoleSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformIntegrationsConsole.tsx');
    assert.ok(integrationsConsoleSource.includes('LodbodFeeHeadsControl'));
    assert.ok(integrationsConsoleSource.includes('allowTenantSwitch'));
    assert.ok(integrationsConsoleSource.includes('requireLodbodIntegration: true'));

    const settingsConsoleSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformSettingsConsole.tsx');
    assert.ok(settingsConsoleSource.includes('requireLodbodIntegration: true'));
    assert.ok(settingsConsoleSource.includes('Lodbod Online Payment Fee Heads'));

    const orgWorkspaceSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationWorkspace.tsx');
    assert.ok(orgWorkspaceSource.includes('LodbodFeeHeadsControl'));
    assert.ok(orgWorkspaceSource.includes('Lodbod API Fee Heads'));
    assert.ok(orgWorkspaceSource.includes('Lodbod Online Payment Fee Heads'));
    assert.ok(orgWorkspaceSource.includes('sanghBranch={organizationBranch}'));
    assert.ok(orgWorkspaceSource.includes('OrganizationFormPanel'));
    assert.equal(orgWorkspaceSource.includes('OrganizationFormDialog'), false);
    assertNoForbiddenPatterns(
      orgWorkspaceSource,
      ['sticky top-0'],
      'features/platform/components/OrganizationWorkspace.tsx',
    );

    const overviewHookSource = readWorkspaceFile('features', 'platform', 'hooks', 'usePlatformOverview.ts');
    assert.ok(overviewHookSource.includes('requireLodbodIntegration: true'));
  });

  test('tenant logoUrl is persisted, parsed, cleared, validated, and propagated through platform & organization context', () => {
    assert.equal(isValidBillingEntityLogoUrl('/files/logo.png'), true);
    assert.equal(isValidBillingEntityLogoUrl('https://cdn.example.com/logo.webp'), true);
    assert.equal(isValidBillingEntityLogoUrl(''), true);
    assert.equal(isValidBillingEntityLogoUrl('javascript:alert(1)'), false);
    assert.equal(isValidBillingEntityLogoUrl('//evil.example.com/logo.png'), false);

    const baseFields: BillingEntityFields = {
      entity: 'Pokhara Sangh',
      registrationNumber: 'REG-10',
      panNumber: '601234567',
      contactPerson: 'Hari',
      email: 'info@pokharasangh.org',
      phoneNumber: '9841234567',
      hotlineNumber: '061-555111',
      website: 'https://pokharasangh.org',
      logoUrl: '/files/pokhara-logo.png',
      address: 'Pokhara',
      status: 'ACTIVE',
      isDefault: true,
    };

    assert.equal(validateBillingEntity(baseFields), null);
    assert.equal(
      validateBillingEntity({ ...baseFields, logoUrl: 'javascript:alert(1)' }),
      INVALID_BILLING_ENTITY_LOGO_URL_ERROR,
    );

    const createRequest = toBillingEntityRequest(baseFields);
    assert.equal(createRequest.inner_content.logoUrl, '/files/pokhara-logo.png');

    const clearedRequest = toBillingEntityRequest({ ...baseFields, logoUrl: '' }, '42');
    assert.equal(clearedRequest.inner_content.logoUrl, '');

    const parsedCamel = parseBillingEntity({
      id: 42,
      resource_name: 'BillingEntityResource',
      inner_content: { ...createRequest.inner_content },
    });
    assert.equal(parsedCamel.logoUrl, '/files/pokhara-logo.png');

    const parsedSnake = parseBillingEntity({
      id: 43,
      resource_name: 'BillingEntityResource',
      inner_content: {
        ...createRequest.inner_content,
        logoUrl: undefined,
        logo_url: 'https://cdn.example.com/sangh-logo.png',
      },
    });
    assert.equal(parsedSnake.logoUrl, 'https://cdn.example.com/sangh-logo.png');

    const entityRecord: BillingEntityRecord = { id: '42', ...baseFields };
    const orgConfig = deriveOrganizationConfigFromTenantData('pokhara-sangh', [entityRecord], []);
    assert.equal(orgConfig.logoUrl, '/files/pokhara-logo.png');

    const orgSummaries = derivePlatformOrganizations({
      entities: [entityRecord],
      branches: [],
      users: [],
      policies: [],
      settings: DEFAULT_GROUPED_SETTINGS,
    });
    assert.equal(orgSummaries[0]?.logoUrl, '/files/pokhara-logo.png');
  });

  test('onboardSanghTenant forwards tenant logoUrl into PDF branding manifest and BillingEntityResource', async () => {
    const originalPost = apiClient.post;
    const originalPut = apiClient.put;
    const originalFetch = globalThis.fetch;
    let atomicPayload: Record<string, unknown> | null = null;

    apiClient.post = (async <T,>(reqPath: string, body?: unknown) => {
      if (reqPath === 'platform/tenants/admin') {
        atomicPayload = (body ?? {}) as Record<string, unknown>;
        return {
          ids: {
            adminUserId: 91,
            settingId: 31,
            billingEntityIds: [41],
            billingRuleIds: [201, 202, 203],
            permissionPolicyIds: [301],
          },
        } as T;
      }
      return { id: 100 } as T;
    }) as typeof apiClient.post;
    apiClient.put = (async <T,>() => ({ id: 31 }) as T) as typeof apiClient.put;
    globalThis.fetch = (async () => new Response(JSON.stringify({ token: 'tok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

    try {
      await onboardSanghTenant(
        {
          sanghBranch: 'Logo Test Sangh',
          sanghCode: 'LTS',
          organizationName: 'Logo Test Sangh',
          initialBranchName: 'Main',
          adminEmail: 'admin@logotest.org',
          adminPassword: 'ChangeMeStrong#2083',
          logoUrl: '/files/logo-test.png',
        },
        { preFlightSanghCodes: [] },
      );

      assert.ok(atomicPayload);
      const payload = atomicPayload as {
        pdfTemplate?: { manifest?: { branding?: { logoUrl?: string } } };
        billingEntities?: Array<{ logoUrl?: string }>;
      };
      assert.equal(payload.pdfTemplate?.manifest?.branding?.logoUrl, '/files/logo-test.png');
      assert.equal(payload.billingEntities?.[0]?.logoUrl, '/files/logo-test.png');
    } finally {
      apiClient.post = originalPost;
      apiClient.put = originalPut;
      globalThis.fetch = originalFetch;
    }
  });

  test('platform SuperAdmin pages use on-page forms/panels with zero modal Dialog imports and support logo upload', () => {
    assert.equal(
      fs.existsSync(path.join(process.cwd(), 'features', 'platform', 'components', 'OrganizationFormDialog.tsx')),
      false,
      'OrganizationFormDialog.tsx should be removed in favor of OrganizationFormPanel.tsx',
    );

    const formPanelSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationFormPanel.tsx');
    assert.ok(formPanelSource.includes('uploadFile'));
    assert.ok(formPanelSource.includes('logoUrl'));
    assert.ok(formPanelSource.includes('Remove Logo'));

    const onboardingSource = readWorkspaceFile('features', 'platform', 'components', 'TenantOnboardingPage.tsx');
    assert.ok(onboardingSource.includes('uploadFile'));
    assert.ok(onboardingSource.includes('logoUrl'));

    const platformDir = path.join(process.cwd(), 'features', 'platform', 'components');
    const platformFiles = fs.readdirSync(platformDir).filter((file) => file.endsWith('.tsx'));
    for (const file of platformFiles) {
      const source = readWorkspaceFile('features', 'platform', 'components', file);
      assertNoForbiddenPatterns(
        source,
        ['@/components/ui/dialog', '<Dialog', 'OrganizationFormDialog'],
        `features/platform/components/${file}`,
      );
    }

    for (const [segments, label] of [
      [['features', 'permissions', 'components', 'PermissionManagementConsole.tsx'], 'PermissionManagementConsole.tsx'],
      [['features', 'audit', 'components', 'AuditLogsConsole.tsx'], 'AuditLogsConsole.tsx'],
    ] as const) {
      const source = readWorkspaceFile(...segments);
      assertNoForbiddenPatterns(source, ['@/components/ui/dialog', '<Dialog'], label);
    }
  });

  test('bootstrap preserves valid billingEntities logoUrl, rejects unsafe schemes, and app shells display TenantLogoAvatar', () => {
    const normalized = normalizeBootstrapPayload({
      billingEntities: [
        {
          id: '10',
          Entity: 'Narayani Sangh',
          Status: 'ACTIVE',
          Default: true,
          logoUrl: '/files/narayani-logo.png',
        },
        {
          id: '11',
          Entity: 'Snake Case Logo Sangh',
          Status: 'ACTIVE',
          logo_url: 'https://cdn.example.com/snake-logo.webp',
        },
        {
          id: '12',
          Entity: 'Unsafe Logo Sangh',
          Status: 'ACTIVE',
          logoUrl: 'javascript:alert(1)',
        },
      ],
    });
    assert.ok(normalized);
    assert.equal(normalized.billingEntities[0]?.logoUrl, '/files/narayani-logo.png');
    assert.equal(normalized.billingEntities[1]?.logoUrl, 'https://cdn.example.com/snake-logo.webp');
    assert.equal(normalized.billingEntities[2]?.logoUrl, undefined);

    const billingEntitiesHookSource = readWorkspaceFile(
      'features',
      'administration',
      'billing-entities',
      'hooks',
      'useBillingEntities.ts',
    );
    assert.ok(billingEntitiesHookSource.includes('queryClient.setQueryData'));
    assert.ok(billingEntitiesHookSource.includes('await refetchBootstrap()'));

    const publicFileProxySource = readWorkspaceFile('lib', 'api', 'public-file-proxy.ts');
    assert.ok(publicFileProxySource.includes('isCloudflareWorkersRuntime'));
    assert.ok(publicFileProxySource.includes('proxyPublicFileViaFetch'));

    for (const segments of [
      ['features', 'platform', 'components', 'PlatformSidebar.tsx'],
      ['features', 'platform', 'components', 'PlatformHeader.tsx'],
      ['features', 'platform', 'components', 'PlatformDashboard.tsx'],
      ['features', 'platform', 'components', 'OrganizationDirectory.tsx'],
      ['features', 'platform', 'components', 'OrganizationWorkspace.tsx'],
      ['features', 'administration', 'billing-entities', 'components', 'BillingEntitiesTable.tsx'],
      ['features', 'auth', 'components', 'LoginHeader.tsx'],
    ] as const) {
      const source = readWorkspaceFile(...segments);
      assert.ok(source.includes('TenantLogoAvatar'), `${segments.join('/')} must render TenantLogoAvatar`);
    }

    const avatarSource = readWorkspaceFile('features', 'platform', 'components', 'TenantLogoAvatar.tsx');
    assertNoForbiddenPatterns(
      avatarSource,
      ['violet-', 'indigo-', '@/components/ui/dialog', 'useEffect'],
      'features/platform/components/TenantLogoAvatar.tsx',
    );
  });

  test('extractBrandingEntities reads capitalized backend keys + logoUrl and resolveBillBranding propagates tenant branding & logo', () => {
    const entities = extractBrandingEntities([
      {
        id: 10,
        resource_name: 'BillingEntityResource',
        inner_content: {
          Entity: 'पोखरा यातायात व्यवसायी संघ',
          Address: 'पृथ्वीचोक, पोखरा',
          Default: true,
          Status: 'ACTIVE',
          'Registration Number': '12/083.084',
          'PAN number': '601234567',
          logoUrl: '/files/pokhara-logo.png',
        },
      },
      {
        id: 11,
        resource_name: 'BillingEntityResource',
        inner_content: {
          entity: 'Sub Entity',
          address: 'Lakeside',
          is_default: false,
          status: 'ACTIVE',
          registration_number: '99',
          pan_number: '609999999',
          logo_url: 'javascript:alert(1)',
        },
      },
    ]);

    assert.equal(entities.length, 2);
    assert.equal(entities[0]?.entity, 'पोखरा यातायात व्यवसायी संघ');
    assert.equal(entities[0]?.address, 'पृथ्वीचोक, पोखरा');
    assert.equal(entities[0]?.isDefault, true);
    assert.equal(entities[0]?.registrationNumber, '12/083.084');
    assert.equal(entities[0]?.panNumber, '601234567');
    assert.equal(entities[0]?.logoUrl, '/files/pokhara-logo.png');
    assert.equal(entities[1]?.logoUrl, undefined);

    const sampleBill = {
      id: 'b-1',
      receiptNumber: 'PKR-01.1',
      createdAt: '2026-12-01T10:00:00Z',
      content: {
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Pokhara', BranchCode: 'PKR-01', address: '', phone: '', contactPerson: '' },
        vehicle: { id: 'v-1', vehicleNumber: 'GA-1-KHA-100', vehicleType: 'Truck', ownerName: 'Owner', phone: '9841234567', address: '' },
        billingDate: '2026-12-01',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        billingMonths: 1,
        items: [{ ruleId: 'r-1', feeHeadId: 'fh-1', title: 'Monthly', billingEntityId: '11', billingEntity: 'Sub Entity', amount: 1000 }],
        subtotal: 1000,
        discount: 0,
        total: 1000,
        paymentMethod: 'Cash',
        note: '',
      },
    } as SavedBill;

    const resolved = resolveBillBranding(sampleBill, entities, {
      regionalOfficeText: '(शाखा कार्यालयहरू: पोखरा, लेखनाथ)',
    });
    assert.equal(resolved.name, 'Sub Entity');
    assert.equal(resolved.logoUrl, '/files/pokhara-logo.png');
    assert.equal(resolved.regionalOfficeText, '(शाखा कार्यालयहरू: पोखरा, लेखनाथ)');

    const generatorSource = readWorkspaceFile('features', 'receipts', 'services', 'receipt-pdf-generator.ts');
    assert.ok(generatorSource.includes('isJpegBytes'));
    assert.equal(generatorSource.includes('tenantBranchContacts'), false);
    assert.ok(generatorSource.includes('brand.regionalOfficeText'));
    assert.equal(generatorSource.includes('getReceiptConstantContacts'), false);
    assert.ok(generatorSource.includes('resolveReceiptContacts'));

    const routeSource = readWorkspaceFile('app', 'receipts', '[receiptId]', 'pdf', 'route.ts');
    assert.ok(routeSource.includes('extractBrandingEntities'));
    assert.equal(routeSource.includes('export function extractBrandingEntities'), false);
  });

  test('BillingEntitiesTable shadows and locks primary tenant entity for non-SuperAdmin while preserving secondary editability', () => {
    const primary: BillingEntityRecord = {
      id: '10',
      entity: 'नारायणी यातायात व्यवसायी संघ',
      registrationNumber: '12345678',
      panNumber: '08-11-434',
      contactPerson: 'Admin',
      email: 'info@narayani.org',
      phoneNumber: '9808572753',
      hotlineNumber: '',
      website: '',
      address: 'Hetauda',
      status: 'ACTIVE',
      isDefault: true,
    };
    const secondary: BillingEntityRecord = {
      ...primary,
      id: '11',
      entity: 'Secondary Entity',
      email: 'sub@narayani.org',
      isDefault: false,
    };

    const html = renderComponentHtml(
      createElement(BillingEntitiesTable, {
        rows: [primary, secondary],
        canManagePrimaryEntity: false,
        onEdit: () => {},
        onStatusChange: () => {},
        isSaving: false,
      }),
    );
    assertContainsText(html, 'मुख्य इकाइ SuperAdmin / संस्था सेटिङ्सबाट व्यवस्थापन हुन्छ।');
    assertContainsText(html, 'bg-muted/35 opacity-75');
    assertContainsText(html, 'disabled=""');
    assertContainsText(html, 'sub@narayani.org');

    const pageSource = readWorkspaceFile(
      'features',
      'administration',
      'billing-entities',
      'components',
      'BillingEntitiesPage.tsx',
    );
    assert.ok(pageSource.includes('canManagePrimaryEntity={isSuperAdmin}'));
    assert.ok(pageSource.includes('logoUrl: record.logoUrl'));
    assert.ok(pageSource.includes('record.isDefault && !isSuperAdmin'));
  });

  test('BillingEntitiesTable and BillingEntitiesPage lock default tenant at top, keep secondary entities editable, and omit sthaniya badges', () => {
    const primary: BillingEntityRecord = {
      id: '10',
      entity: 'नारायणी यातायात व्यवसायी संघ',
      registrationNumber: '12345678',
      panNumber: '08-11-434',
      contactPerson: 'Admin',
      email: 'info@narayani.org',
      phoneNumber: '9808572753',
      hotlineNumber: '',
      website: '',
      address: 'Hetauda',
      status: 'ACTIVE',
      isDefault: true,
    };
    const fallbackPrimary: BillingEntityRecord = {
      ...primary,
      id: DEFAULT_TENANT_FALLBACK_ENTITY_ID,
    };
    const secondary: BillingEntityRecord = {
      ...primary,
      id: '11',
      entity: 'Secondary Entity',
      email: 'sub@narayani.org',
      isDefault: false,
    };

    const assertButtonDisabledState = (html: string, ariaLabel: string, expectedDisabled: boolean) => {
      const escapedLabel = ariaLabel.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      const match = html.match(new RegExp(`<button[^>]*aria-label="${escapedLabel}"[^>]*>`, 'u'));
      assert.ok(match, `Expected button with aria-label="${ariaLabel}"`);
      assert.equal(/\bdisabled=""|\bdata-disabled=""/u.test(match[0]), expectedDisabled, match[0]);
    };

    const tenantAdminHtml = renderComponentHtml(
      createElement(BillingEntitiesTable, {
        rows: [primary, secondary],
        canManagePrimaryEntity: false,
        onEdit: () => {},
        onStatusChange: () => {},
        isSaving: false,
      }),
    );

    assert.equal((tenantAdminHtml.match(/bg-muted\/35 opacity-75/gu) ?? []).length, 1);
    assertButtonDisabledState(tenantAdminHtml, `${primary.entity} सम्पादन गर्नुहोस्`, true);
    assertButtonDisabledState(tenantAdminHtml, `${primary.entity} को अवस्था परिवर्तन गर्नुहोस्`, true);
    assertButtonDisabledState(tenantAdminHtml, `${secondary.entity} सम्पादन गर्नुहोस्`, false);
    assertButtonDisabledState(tenantAdminHtml, `${secondary.entity} को अवस्था परिवर्तन गर्नुहोस्`, false);
    assertContainsText(tenantAdminHtml, 'मुख्य इकाइ SuperAdmin / संस्था सेटिङ्सबाट व्यवस्थापन हुन्छ।');
    assertContainsText(tenantAdminHtml, 'मुख्य इकाइ SuperAdmin प्लेटफर्मबाट मात्र सम्पादन गर्न मिल्छ।');
    assertContainsText(tenantAdminHtml, 'sub@narayani.org');

    const fallbackHtml = renderComponentHtml(
      createElement(BillingEntitiesTable, {
        rows: [fallbackPrimary, secondary],
        canManagePrimaryEntity: true,
        onEdit: () => {},
        onStatusChange: () => {},
        isSaving: false,
      }),
    );
    assert.equal((fallbackHtml.match(/bg-muted\/35 opacity-75/gu) ?? []).length, 1);
    assertButtonDisabledState(fallbackHtml, `${fallbackPrimary.entity} सम्पादन गर्नुहोस्`, true);
    assertButtonDisabledState(fallbackHtml, `${fallbackPrimary.entity} को अवस्था परिवर्तन गर्नुहोस्`, true);
    assertButtonDisabledState(fallbackHtml, `${secondary.entity} सम्पादन गर्नुहोस्`, false);
    assertButtonDisabledState(fallbackHtml, `${secondary.entity} को अवस्था परिवर्तन गर्नुहोस्`, false);
    assertContainsText(fallbackHtml, 'मुख्य इकाइ SuperAdmin प्लेटफर्मबाट मात्र सम्पादन गर्न मिल्छ।');

    const pageSource = readWorkspaceFile(
      'features',
      'administration',
      'billing-entities',
      'components',
      'BillingEntitiesPage.tsx',
    );
    assert.ok(pageSource.includes('DEFAULT_TENANT_FALLBACK_ENTITY_ID'));
    assert.ok(pageSource.includes('canManagePrimaryEntity={isSuperAdmin}'));
    assert.equal(pageSource.includes('canManageEntities={isSuperAdmin}'), false);
    assert.ok(pageSource.includes('allowDefaultToggle={isSuperAdmin}'));
    assert.ok(pageSource.includes('बिलिङ इकाइ थप्नुहोस्'));
    assert.equal(pageSource.includes('data-testid="billing-entities-selected-sangh"'), false);

    const noDefaultDerived = deriveOrganizationConfigFromTenantData(
      'loadboard-sthaniya',
      [
        { ...secondary, id: '2', entity: 'Test', status: 'INACTIVE', isDefault: false },
        { ...secondary, id: '3', entity: 'Test entity', status: 'ACTIVE', isDefault: false },
      ],
      [],
    );
    assert.equal(noDefaultDerived.nameNepali, undefined);

    const fallbackDerived = deriveOrganizationConfigFromTenantData('pokhara-sangh', [], [], 'पोखरा यातायात संघ');
    assert.equal(fallbackDerived.nameNepali, 'पोखरा यातायात संघ');

    const entityPreferred = deriveOrganizationConfigFromTenantData('pokhara-sangh', [primary, secondary], [], 'अन्य संघ');
    assert.equal(entityPreferred.nameNepali, primary.entity);

    const shellSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'DashboardShell.tsx');
    assert.equal(shellSource.includes('data-testid="header-selected-sangh"'), false);
    assert.equal(/<Suspense fallback=\{null\}>\s*<SidebarNav\s*\/>\s*<\/Suspense>/u.test(shellSource), false);

    const sidebarSource = readWorkspaceFile('components', 'common', 'layout', 'SidebarNav.tsx');
    assert.equal(sidebarSource.includes('data-testid="sidebar-selected-sangh"'), false);
    assert.equal(sidebarSource.includes('useOptionalTenantContext'), false);

    const homeSource = readWorkspaceFile('features', 'dashboard', 'pages', 'DashboardHome.tsx');
    assert.equal(homeSource.includes('data-testid="dashboard-selected-sangh"'), false);

    const providersSource = readWorkspaceFile('provider', 'app-providers.tsx');
    assert.ok(providersSource.includes('extractInitialSanghName'));
    assert.ok(providersSource.includes('deriveOrganizationConfigFromTenantData'));
    assert.equal(providersSource.includes('initialSanghName,\n        ),'), false);
  });

  test('preserves sanghBranch on BillingEntityResource, resolves receiptTemplate without Narayani leaks, and wires header & SuperAdmin UI', async () => {
    const withBranch = toBillingEntityRequest({
      entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
      registrationNumber: '12345678',
      panNumber: '08-11-4343',
      contactPerson: 'Lumbini Admin',
      email: 'lumbini@example.com',
      phoneNumber: '9808572752',
      hotlineNumber: '',
      website: '',
      logoUrl: '/files/lumbini-logo.png',
      sanghBranch: 'Lumbini-sangh',
      address: 'Lumbini Province (P5), Rupandehi',
      status: 'ACTIVE',
      isDefault: true,
    }, '14');
    assert.equal(withBranch.inner_content.sanghBranch, 'Lumbini-sangh');

    const withoutBranch = toBillingEntityRequest({
      entity: 'No Branch Entity',
      registrationNumber: '11',
      panNumber: '22',
      contactPerson: 'Admin',
      email: 'a@example.com',
      phoneNumber: '9800000000',
      hotlineNumber: '',
      website: '',
      address: 'Kathmandu',
      status: 'ACTIVE',
      isDefault: false,
    });
    assert.equal('sanghBranch' in withoutBranch.inner_content, false);

    const parsedTopLevel = parseBillingEntity({
      id: 14,
      resource_name: 'BillingEntityResource',
      sanghBranch: 'Lumbini-sangh',
      inner_content: {
        Entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
        Status: 'ACTIVE',
        Default: true,
        logoUrl: '/files/lumbini-logo.png',
      },
    });
    assert.equal(parsedTopLevel.sanghBranch, 'Lumbini-sangh');

    const normalizedBoot = normalizeBootstrapPayload({
      billingEntities: [
        {
          id: '14',
          Entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          Status: 'ACTIVE',
          Default: true,
          sanghBranch: 'Lumbini-sangh',
          logoUrl: '/files/lumbini-logo.png',
          Address: 'Lumbini Province (P5), Rupandehi',
          'PAN number': '08-11-4343',
          'Registration Number': '12345678',
        },
      ],
    });
    assert.equal(normalizedBoot?.billingEntities[0]?.sanghBranch, 'Lumbini-sangh');

    assert.equal(hasResolvedReceiptTemplateSetting({ receipts: { cancellation: { enabled: false, hours: 24 } } }), false);
    assert.equal(hasResolvedReceiptTemplateSetting({ receipts: { template: { layout: 'modern_bordered' } } }), true);

    const normalizedTemplate = normalizeReceiptTemplateRecord({
      layout: 'modern_bordered',
      receiptTitle: '  भुक्तानी रसिद  ',
      regionalOfficeText: '  (लुम्बिनी प्रदेश अन्तर्गत)  ',
      contactBranches: [
        { name: 'बुटवल', phones: '071-555111, 9841234567' },
        { name: '', phones: '' },
      ],
      showLogo: true,
      showPanNumber: false,
      footerNote: '  धन्यवाद!  ',
    });
    assert.equal(normalizedTemplate.layout, 'modern_bordered');
    assert.equal(normalizedTemplate.receiptTitle, 'भुक्तानी रसिद');
    assert.equal(normalizedTemplate.contactBranches.length, 1);
    assert.equal(normalizedTemplate.showPanNumber, false);
    assert.equal(normalizedTemplate.footerNote, 'धन्यवाद!');

    assert.equal(
      validateReceiptTemplateSettings({ ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS, receiptTitle: '   ' }),
      'Receipt title is required.',
    );

    const originalGet = apiClient.get;
    const originalPut = apiClient.put;
    let capturedBody: unknown = null;
    apiClient.get = (async () => [
      {
        id: 77,
        resource_name: 'SettingResource',
        inner_content: {
          schemaVersion: 1,
          integrations: { tqms: { SanghBranch: 'Lumbini-sangh' }, lodbod: { restrictFeeHeads: true, allowedFeeHeadIds: ['10'] } },
          billing: { vat: { enabled: true, rate: 13, billingEntityIds: ['14'] } },
          receipts: { cancellation: { enabled: true, hours: 12 } },
        },
      },
    ]) as typeof apiClient.get;
    apiClient.put = (async (_url: string, body: unknown) => {
      capturedBody = body;
      return undefined;
    }) as typeof apiClient.put;

    try {
      await saveReceiptTemplateSettings(normalizedTemplate, 'Lumbini-sangh');
    } finally {
      apiClient.get = originalGet;
      apiClient.put = originalPut;
    }

    const putInner = (capturedBody as { inner_content: Record<string, unknown> }).inner_content;
    assert.deepEqual((putInner.integrations as { lodbod: unknown }).lodbod, {
      restrictFeeHeads: true,
      allowedFeeHeadIds: ['10'],
    });
    assert.deepEqual((putInner.receipts as { cancellation: unknown }).cancellation, {
      enabled: true,
      hours: 12,
    });
    assert.equal((putInner.receipts as { template: { layout: string } }).template.layout, 'modern_bordered');

    const sampleBill = {
      id: 'b-lumbini',
      receiptNumber: 'LMB-01.1',
      createdAt: '2026-12-29T10:00:00Z',
      content: {
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingType: 'MEMBERSHIP',
        branch: { id: '1', name: 'Butwal', BranchCode: 'LMB-01', address: '', phone: '', contactPerson: '' },
        vehicle: { id: 'v-1', vehicleNumber: 'LU-1-KHA-100', vehicleType: 'Truck', ownerName: 'Owner', phone: '9841234567', address: '' },
        billingDate: '2026-12-29',
        periodStart: '2026-12-29',
        periodEnd: '2027-01-29',
        billingMonths: 1,
        items: [{ ruleId: 'r-1', feeHeadId: 'fh-1', title: 'Monthly', billingEntityId: '1', billingEntity: 'Missing', amount: 1000 }],
        subtotal: 1000,
        discount: 0,
        total: 1000,
        paymentMethod: 'Cash',
        note: '',
      },
    } as SavedBill;

    const lumbiniBranding = resolveBillBranding(
      sampleBill,
      [
        {
          id: '14',
          entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          address: 'Lumbini Province (P5), Rupandehi',
          registrationNumber: '12345678',
          panNumber: '08-11-4343',
          logoUrl: '/files/lumbini-logo.png',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
      undefined,
      normalizedTemplate,
    );
    assert.equal(lumbiniBranding.name, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.equal(lumbiniBranding.officeAddress, 'Lumbini Province (P5), Rupandehi');
    assert.equal(lumbiniBranding.logoUrl, '/files/lumbini-logo.png');
    assert.equal(lumbiniBranding.receiptTitle, 'भुक्तानी रसिद');
    assert.equal(lumbiniBranding.layout, 'modern_bordered');
    assert.equal(lumbiniBranding.regionalOfficeText, '(लुम्बिनी प्रदेश अन्तर्गत)');
    assert.equal(lumbiniBranding.contactBranches?.[0]?.name, 'बुटवल');
    assert.equal(lumbiniBranding.showPanNumber, false);
    assert.equal(lumbiniBranding.footerNote, 'धन्यवाद!');

    const lumbiniNoTemplate = resolveBillBranding(
      sampleBill,
      [
        {
          id: '14',
          entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          address: 'Lumbini Province (P5), Rupandehi',
          registrationNumber: '12345678',
          panNumber: '08-11-4343',
          logoUrl: '/files/lumbini-logo.png',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
    );
    assert.equal(lumbiniNoTemplate.regionalOfficeText, '');

    const shellSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'DashboardShell.tsx');
    assert.equal(shellSource.includes('data-testid="header-tenant-branding"'), false);
    assert.equal(shellSource.includes('data-testid="header-selected-sangh"'), false);
    assert.equal(/<Suspense fallback=\{null\}>\s*<SidebarNav\s*\/>\s*<\/Suspense>/u.test(shellSource), false);

    const sidebarSource = readWorkspaceFile('components', 'common', 'layout', 'SidebarNav.tsx');
    assert.ok(sidebarSource.includes('TenantLogoAvatar'));
    assert.ok(sidebarSource.includes('सदस्यता शुल्क व्यवस्थापन प्रणाली'));

    const templateControlSource = readWorkspaceFile('features', 'platform', 'components', 'ReceiptTemplateControl.tsx');
    assertNoForbiddenPatterns(
      templateControlSource,
      ['violet-', 'indigo-', '@/components/ui/dialog', '<Dialog', 'sticky top-0'],
      'features/platform/components/ReceiptTemplateControl.tsx',
    );
    const orgFormSource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationFormPanel.tsx');
    assertNoForbiddenPatterns(
      orgFormSource,
      ['violet-', 'indigo-', '@/components/ui/dialog', '<Dialog', 'sticky top-0'],
      'features/platform/components/OrganizationFormPanel.tsx',
    );
    assert.ok(orgFormSource.includes('platform-org-sangh-branch'));
  });
});
