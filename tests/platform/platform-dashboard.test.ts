import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';

import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { AuditTrailEntry } from '@/features/audit/types/audit.types';
import type { RolePermissionPolicy } from '@/features/permissions/types/permission.types';
import { normalizePlatformOverviewPayload } from '@/features/platform/api/platform-overview.api';
import { LodbodBrandLogo } from '@/features/platform/components/LodbodBrandLogo';
import { PlatformTruckArtScene } from '@/features/platform/components/PlatformTruckArtScene';
import { AnimatedNumber } from '@/components/common/AnimatedNumber';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { IncomeTrendChart } from '@/features/dashboard/components/IncomeTrendChart';
import {
  deriveActivityTimeline,
  derivePlatformFeatures,
  derivePlatformKpis,
  derivePlatformOrganizations,
} from '@/features/platform/utils/derive-platform-tenants';
import { DEFAULT_GROUPED_SETTINGS } from '@/features/settings/api/grouped-settings.api';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

const sampleEntities: BillingEntityRecord[] = [
  {
    id: '2',
    entity: 'Alpha Transport Sangh',
    registrationNumber: 'REG-200',
    panNumber: '600000002',
    contactPerson: 'Sita Rai',
    email: 'alpha@example.org',
    phoneNumber: '057-520200',
    hotlineNumber: '',
    website: '',
    address: 'Birgunj',
    status: 'ACTIVE',
    isDefault: false,
  },
  {
    id: '1',
    entity: 'Narayani Transport Association',
    registrationNumber: 'REG-100',
    panNumber: '600000001',
    contactPerson: 'Ram Thapa',
    email: 'narayani@example.org',
    phoneNumber: '057-520100',
    hotlineNumber: '9800000001',
    website: 'https://narayani.example.org',
    address: 'Hetauda',
    status: 'ACTIVE',
    isDefault: true,
  },
];

const sampleBranches: BranchRecord[] = [
  {
    id: 'b1',
    name: 'Hetauda Main',
    code: 'MAIN',
    address: 'Hetauda',
    phone: '057-520100',
    contactPerson: 'Ram',
    billingEntityIds: ['1'],
    allowManualReceiptAmountOverride: false,
    status: 'ACTIVE',
  },
  {
    id: 'b2',
    name: 'Unassigned Legacy Branch',
    code: 'LEG',
    address: 'Chitwan',
    phone: '',
    contactPerson: '',
    billingEntityIds: [],
    allowManualReceiptAmountOverride: false,
    status: 'INACTIVE',
  },
  {
    id: 'b3',
    name: 'Birgunj Branch',
    code: 'BRJ',
    address: 'Birgunj',
    phone: '051-520200',
    contactPerson: 'Sita',
    billingEntityIds: ['2'],
    allowManualReceiptAmountOverride: false,
    status: 'ACTIVE',
  },
];

const sampleUsers: UserRecord[] = [
  { id: 'u1', name: 'Admin', email: 'admin@example.org', role: 'Admin', status: 'Active', branchId: 'b1' },
  { id: 'u2', name: 'Cashier', email: 'cashier@example.org', role: 'Cashier', status: 'Inactive', branchId: null },
  { id: 'u3', name: 'Branch Operator', email: 'op@example.org', role: 'Operator', status: 'Active', branchId: 'b3' },
];

const samplePolicies: RolePermissionPolicy[] = [
  {
    id: 'p1',
    schemaVersion: '1.0',
    tenantId: 'default',
    role: 'Admin',
    status: 'ACTIVE',
    branchIds: [],
    allow: { '*': ['*'] },
    deny: {},
    requireAudit: [],
  },
  {
    id: 'p2',
    schemaVersion: '1.0',
    tenantId: 'default',
    role: 'Operator',
    status: 'ACTIVE',
    branchIds: ['b3'],
    allow: { BillResource: ['CREATE', 'READ'] },
    deny: {},
    requireAudit: [],
  },
];

describe('Multi-tenant Platform Dashboard (Real API Aggregation & Clean Source)', () => {
  test('derivePlatformFeatures reflects real SettingResource module states', () => {
    const features = derivePlatformFeatures({
      ...DEFAULT_GROUPED_SETTINGS,
      SanghBranch: 'Hetauda',
      vat: { enabled: true, rate: 13, billingEntityIds: ['1'] },
      smsSettings: { ...DEFAULT_GROUPED_SETTINGS.smsSettings, enabled: true, provider: 'samayasms' },
    });

    assert.equal(features.length, 9);
    assert.equal(features.find((f) => f.id === 'vat')?.enabled, true);
    assert.equal(features.find((f) => f.id === 'vat')?.detail, '13% rate');
    assert.equal(features.find((f) => f.id === 'sms-gateway')?.enabled, true);
    assert.equal(features.find((f) => f.id === 'sms-gateway')?.detail, 'SAMAYASMS');
    assert.equal(features.find((f) => f.id === 'tqms-sync')?.enabled, true);
    assert.equal(features.find((f) => f.id === 'tqms-sync')?.detail, 'Hetauda');
    assert.equal(features.find((f) => f.id === 'linked-fee-rules')?.enabled, false);
    assert.equal(features.find((f) => f.id === 'general-billing')?.enabled, false);

    const enabledGeneralFeatures = derivePlatformFeatures({
      ...DEFAULT_GROUPED_SETTINGS,
      generalBilling: { enabled: true },
    });
    assert.equal(enabledGeneralFeatures.find((f) => f.id === 'general-billing')?.enabled, true);

    const featureManagementSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformFeatureManagement.tsx');
    assert.ok(featureManagementSource.includes("'generalBilling'"));
    assert.ok(featureManagementSource.includes("case 'generalBilling':"));
  });

  test('derivePlatformOrganizations links branches, users, and policies accurately and sorts primary first', () => {
    const orgs = derivePlatformOrganizations({
      entities: sampleEntities,
      branches: sampleBranches,
      users: sampleUsers,
      policies: samplePolicies,
      settings: DEFAULT_GROUPED_SETTINGS,
    });

    assert.equal(orgs.length, 2);
    // Primary default entity sorts first
    assert.equal(orgs[0]?.id, '1');
    assert.equal(orgs[0]?.name, 'Narayani Transport Association');
    // Unassigned branch & unassigned user fall back to primary entity
    assert.equal(orgs[0]?.branchCount, 2);
    assert.equal(orgs[0]?.activeBranchCount, 1);
    assert.equal(orgs[0]?.userCount, 2);
    assert.equal(orgs[0]?.activeUserCount, 1);
    assert.equal(orgs[0]?.rolePolicies.length, 1);

    assert.equal(orgs[1]?.id, '2');
    assert.equal(orgs[1]?.branchCount, 1);
    assert.equal(orgs[1]?.userCount, 1);
    assert.equal(orgs[1]?.rolePolicies.length, 2);
  });

  test('derivePlatformKpis and deriveActivityTimeline normalize live summary and audit logs', () => {
    const features = derivePlatformFeatures({
      ...DEFAULT_GROUPED_SETTINGS,
      vat: { enabled: true, rate: 13, billingEntityIds: ['1'] },
    });
    const organizations = derivePlatformOrganizations({
      entities: sampleEntities,
      branches: sampleBranches,
      users: sampleUsers,
      policies: samplePolicies,
      settings: DEFAULT_GROUPED_SETTINGS,
    });

    const kpis = derivePlatformKpis({
      organizations,
      branches: sampleBranches,
      users: sampleUsers,
      policies: samplePolicies,
      features,
      auditSummary: {
        totalEvents: 42,
        totalEntries: 42,
        todayEvents: 7,
        uniqueActors: 3,
        uniqueResources: 4,
        byCategory: [],
        byAction: [],
        byOutcome: [],
        byResource: [],
        latestTimestamp: null,
      },
      dashboardStats: {
        members: 200,
        activeMembers: 165,
        newSubscriptions: 20,
        inactiveMembers: 25,
        displacedMembers: 10,
      },
    });

    assert.equal(kpis.totalOrganizations, 2);
    assert.equal(kpis.activeOrganizations, 2);
    assert.equal(kpis.totalBranches, 3);
    assert.equal(kpis.activeBranches, 2);
    assert.equal(kpis.totalUsers, 3);
    assert.equal(kpis.activeUsers, 2);
    assert.equal(kpis.activePolicies, 2);
    assert.equal(kpis.totalAuditEvents, 42);
    assert.equal(kpis.activeMembers, 165);

    const auditEntries: AuditTrailEntry[] = [
      {
        id: 'aud-1',
        category: 'RESOURCE',
        action: 'CREATE',
        outcome: 'SUCCESS',
        statusCode: 201,
        resourceName: 'BillingEntityResource',
        resourceId: '1',
        actorName: 'Ram Thapa',
        actorEmail: 'admin@example.org',
        actorRole: 'Admin',
        actorId: 'u1',
        tenantId: 'default',
        branchId: 'b1',
        branchName: 'Hetauda Main',
        ipAddress: '127.0.0.1',
        timestamp: '2026-12-01T08:00:00Z',
        summary: 'Created organization',
        changes: [],
        raw: {},
      },
      {
        id: 'aud-2',
        category: 'BILLING',
        action: 'DELETE',
        outcome: 'SUCCESS',
        statusCode: 200,
        resourceName: 'BillResource',
        resourceId: '99',
        actorName: '',
        actorEmail: '',
        actorRole: '',
        actorId: '',
        tenantId: '',
        branchId: '',
        branchName: '',
        ipAddress: '',
        timestamp: '',
        summary: '',
        changes: [],
        raw: {},
      },
    ];

    const timeline = deriveActivityTimeline(auditEntries);
    assert.equal(timeline.length, 2);
    assert.equal(timeline[0]?.tone, 'emerald');
    assert.equal(timeline[0]?.actor, 'Ram Thapa');
    assert.equal(timeline[1]?.tone, 'rose');
    assert.equal(timeline[1]?.actor, 'System');
    assert.equal(timeline[1]?.summary, 'BillResource #99');
  });

  test('platform components remove all preview mock references and retain page-scrolling header & pagination contracts', () => {
    assert.equal(
      fs.existsSync(path.join(process.cwd(), 'features', 'platform', 'model', 'preview-data.ts')),
      false,
      'preview-data.ts mock file should be deleted',
    );

    const filesToCheck = [
      ['features', 'platform', 'components', 'PlatformDashboard.tsx'],
      ['features', 'platform', 'components', 'OrganizationDirectory.tsx'],
      ['features', 'platform', 'components', 'OrganizationWorkspace.tsx'],
      ['features', 'platform', 'components', 'PlatformSidebar.tsx'],
      ['features', 'platform', 'components', 'PlatformHeader.tsx'],
    ] as const;

    for (const segments of filesToCheck) {
      const source = readWorkspaceFile(...segments);
      const label = segments.join('/');
      assertNoForbiddenPatterns(
        source,
        ['PLATFORM_PREVIEW_ORGANIZATIONS', 'PLATFORM_PREVIEW_NOTICE', 'preview-data'],
        label,
      );
    }

    const dashboardSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformDashboard.tsx');
    assert.ok(dashboardSource.includes('usePlatformOverview'));
    assert.ok(dashboardSource.includes('DataTablePagination'));
    assert.equal(dashboardSource.includes('sticky top-0'), false);

    const directorySource = readWorkspaceFile('features', 'platform', 'components', 'OrganizationDirectory.tsx');
    assert.ok(directorySource.includes('usePlatformOverview'));
    assert.ok(directorySource.includes('DataTablePagination'));
    assert.equal(directorySource.includes('sticky top-0'), false);
  });

  test('LodbodBrandLogo and PlatformTruckArtScene render orange & black truck branding and animations', () => {
    const lightLogo = renderComponentHtml(
      createElement(LodbodBrandLogo, { variant: 'light', subtitle: 'Control Plane' }),
    );
    assertContainsText(lightLogo, 'LOD');
    assertContainsText(lightLogo, 'BOD');
    assertContainsText(lightLogo, '#EA5A29');
    assertContainsText(lightLogo, '#111215');

    const darkLogo = renderComponentHtml(
      createElement(LodbodBrandLogo, { variant: 'dark' }),
    );
    assertContainsText(darkLogo, 'LOD');
    assertContainsText(darkLogo, 'BOD');
    assertContainsText(darkLogo, 'text-white');

    const heroScene = renderComponentHtml(
      createElement(PlatformTruckArtScene, { variant: 'hero' }),
    );
    assertContainsText(heroScene, 'LODBOD');
    assertContainsText(heroScene, 'animate-lodbod-wheel');
    assertContainsText(heroScene, 'animate-lodbod-road');
    assertContainsText(heroScene, 'animate-lodbod-bob');

    const bannerScene = renderComponentHtml(
      createElement(PlatformTruckArtScene, { variant: 'banner' }),
    );
    assertContainsText(bannerScene, 'LODBOD');
    assertContainsText(bannerScene, 'animate-lodbod-glide');
  });

  test('Platform admin login route, shell routing, and Lodbod orange-black theme replace violet across all platform components', () => {
    const loginRoutePath = path.join(process.cwd(), 'app', '(platform)', 'platform', 'login', 'page.tsx');
    assert.equal(fs.existsSync(loginRoutePath), true, '/platform/login route page must exist');

    const loginRouteSource = readWorkspaceFile('app', '(platform)', 'platform', 'login', 'page.tsx');
    assert.ok(loginRouteSource.includes('PlatformAdminLoginPage'));

    const loginPageSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformAdminLoginPage.tsx');
    assert.ok(loginPageSource.includes('PlatformTruckArtScene'));
    assert.ok(loginPageSource.includes('/platform/dashboard'));
    assert.ok(loginPageSource.includes('#EA5A29'));

    const shellSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformShell.tsx');
    assert.ok(shellSource.includes("pathname === '/platform/login'"));
    assert.ok(shellSource.includes("router.replace('/platform/login')"));
    assert.ok(shellSource.includes('platform-lodbod-theme'));

    const dashboardSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformDashboard.tsx');
    assert.ok(dashboardSource.includes('PlatformTruckArtScene'));
    assert.ok(dashboardSource.includes('#EA5A29'));

    const platformComponentsDir = path.join(process.cwd(), 'features', 'platform', 'components');
    const componentFiles = fs.readdirSync(platformComponentsDir).filter((file) => file.endsWith('.tsx'));
    for (const file of componentFiles) {
      const source = readWorkspaceFile('features', 'platform', 'components', file);
      assertNoForbiddenPatterns(source, ['violet-', 'indigo-'], `features/platform/components/${file}`);
    }
  });

  test('Tenant and Platform dashboards share GPU-composited animations, route transitions, and reduced-motion support', () => {
    const globalsCss = readWorkspaceFile('app', 'globals.css');
    assert.ok(globalsCss.includes('@keyframes dash-fade-up'));
    assert.ok(globalsCss.includes('@keyframes dash-card-in'));
    assert.ok(globalsCss.includes('@keyframes dash-bar-grow'));
    assert.ok(globalsCss.includes('@keyframes dash-shimmer'));
    assert.ok(globalsCss.includes('.animate-dash-enter'));
    assert.ok(globalsCss.includes('.animate-dash-card'));
    assert.ok(globalsCss.includes('.dash-card-interactive'));
    assert.ok(globalsCss.includes('@media (prefers-reduced-motion: reduce)'));

    const tenantLayout = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'layout.tsx');
    assert.ok(tenantLayout.includes('animate-dash-enter'));
    assertNoForbiddenPatterns(tenantLayout, ['framer-motion'], 'app/(dashboard)/dashboard/layout.tsx');

    const platformShell = readWorkspaceFile('features', 'platform', 'components', 'PlatformShell.tsx');
    assert.ok(platformShell.includes('key={pathname}'));
    assert.ok(platformShell.includes('animate-dash-enter'));

    const tenantHome = readWorkspaceFile('features', 'dashboard', 'pages', 'DashboardHome.tsx');
    assert.ok(tenantHome.includes('animate-dash-enter'));
    assert.ok(tenantHome.includes('animate-dash-shimmer'));

    const tenantMetricCard = readWorkspaceFile('features', 'dashboard', 'components', 'DashboardMetricCard.tsx');
    assert.ok(tenantMetricCard.includes('animate-dash-card'));
    assert.ok(tenantMetricCard.includes('dash-card-interactive'));

    const platformDashboard = readWorkspaceFile('features', 'platform', 'components', 'PlatformDashboard.tsx');
    assert.ok(platformDashboard.includes('animate-dash-enter'));
    assert.ok(platformDashboard.includes('animate-dash-card'));
    assert.ok(platformDashboard.includes('dash-card-interactive'));
    assert.ok(platformDashboard.includes('animate-dash-bar'));

    assert.ok(globalsCss.includes('@keyframes dash-slide-right'));
    assert.ok(globalsCss.includes('@keyframes dash-ring-reveal'));
    assert.ok(globalsCss.includes('@keyframes dash-peak-pulse'));
    assert.ok(globalsCss.includes('.animate-dash-row'));
    assert.ok(tenantHome.includes('items-start'));
    const leftColumnStart = tenantHome.indexOf('<IncomeTrendChart');
    const recentBillingIdx = tenantHome.indexOf('<RecentBillingTable');
    const vehicleBreakdownIdx = tenantHome.indexOf('<VehicleBreakdown');
    assert.ok(leftColumnStart !== -1 && recentBillingIdx !== -1 && vehicleBreakdownIdx !== -1);
    assert.ok(recentBillingIdx < vehicleBreakdownIdx, 'RecentBillingTable flows inside left column right beneath IncomeTrendChart');

    const animatedHtml = renderComponentHtml(
      createElement(AnimatedNumber, {
        value: 12500,
        formatter: (n) => `रु ${Math.round(n)}`,
      }),
    );
    assertContainsText(animatedHtml, 'रु 12500');

    const chartHtml = renderComponentHtml(
      createElement(IncomeTrendChart, {
        fiscalYear: '2082/2083',
        totalIncome: 15000,
        growthPct: 12.5,
        data: [
          { label: 'बैशाख', amount: 5000 },
          { label: 'जेठ', amount: 10000 },
        ],
      }),
    );
    assertContainsText(chartHtml, 'animate-dash-line');
    assertContainsText(chartHtml, 'animate-dash-area');
    assertContainsText(chartHtml, 'animate-dash-dot');
    assertContainsText(chartHtml, 'animate-dash-peak-pulse');
    assertContainsText(chartHtml, 'उच्चतम महिना');
    assertContainsText(chartHtml, 'मासिक औसत');
    assertContainsText(chartHtml, 'सक्रिय महिना');
  });

  test('normalizePlatformOverviewPayload parses real nested backend overview payload accurately', () => {
    const parsed = normalizePlatformOverviewPayload({
      tenantBranches: {
        totalTenants: 2,
        tenants: [
          {
            sanghBranch: 'lodbod-sthaniya',
            branchesCount: 3,
            vehiclesCount: 120,
            billsCount: 450,
            collectionAmount: 985000.5,
            usersCount: 6,
          },
          {
            sanghBranch: 'narayani-sthaniya',
            branchesCount: 2,
            vehiclesCount: 80,
            billsCount: 210,
            collectionAmount: 420000,
            usersCount: 4,
          },
        ],
      },
      users: {
        totalUsers: 11,
        byRole: { SuperAdmin: 1, Admin: 2, Cashier: 8 },
      },
      integrations: {
        sms: { enabled: true, provider: 'sparrow', configured: true },
        esewa: { enabled: true, receiptsCount: 34 },
        tqms: {
          configured: true,
          sanghBranch: 'lodbod-sthaniya',
          lastVehicleSyncAt: '2026-12-22T07:00:00Z',
        },
      },
      activity: {
        totalActionLogs: 940,
        recent24hActionLogs: 58,
        lastActionAt: '2026-12-22T09:15:00Z',
        totalAuditEntries: 412,
        recent24hAuditEntries: 19,
        lastAuditAt: '2026-12-22T09:14:00Z',
      },
    });

    assert.ok(parsed);
    assert.equal(parsed.tenantCount, 2);
    assert.equal(parsed.branchCount, 5);
    assert.equal(parsed.userCount, 11);
    assert.equal(parsed.activeBillsCount, 660);
    assert.equal(parsed.tenantBranches.totalTenants, 2);
    assert.equal(parsed.tenantBranches.tenants.length, 2);
    assert.deepEqual(parsed.users.byRole, { SuperAdmin: 1, Admin: 2, Cashier: 8 });
    assert.equal(parsed.integrations.sms.provider, 'sparrow');
    assert.equal(parsed.integrations.esewa.receiptsCount, 34);
    assert.equal(parsed.integrations.tqms.configured, true);
    assert.deepEqual(parsed.activity, {
      totalActionLogs: 940,
      recent24hActionLogs: 58,
      lastActionAt: '2026-12-22T09:15:00Z',
      totalAuditEntries: 412,
      recent24hAuditEntries: 19,
      lastAuditAt: '2026-12-22T09:14:00Z',
    });

    const flat = normalizePlatformOverviewPayload({ tenantCount: 3, userCount: 7 });
    assert.ok(flat);
    assert.equal(flat.tenantCount, 3);
    assert.equal(flat.userCount, 7);
    assert.equal(normalizePlatformOverviewPayload(null), null);
  });

  test('SuperAdmin-only audit, action log, and platform overview queries are gated cleanly', () => {
    const auditConsole = readWorkspaceFile('features', 'audit', 'components', 'AuditLogsConsole.tsx');
    assert.ok(auditConsole.includes('useAuditSummary(isSuperAdmin'));
    assert.ok(auditConsole.includes('isSuperAdmin && activeTab === \'audit\''));
    assert.ok(auditConsole.includes('isSuperAdmin && activeTab === \'actions\''));
    assert.ok(auditConsole.includes('isSuperAdmin && Boolean(selectedAudit || selectedAction)'));

    const jobsConsole = readWorkspaceFile('features', 'platform', 'components', 'PlatformJobsConsole.tsx');
    assert.ok(jobsConsole.includes('const canReadActionLogs = isSuperAdmin;'));

    const healthConsole = readWorkspaceFile('features', 'platform', 'components', 'PlatformSystemHealth.tsx');
    assert.ok(healthConsole.includes('useAuditSummary(isSuperAdmin)'));
    assert.ok(healthConsole.includes('enabled: isSuperAdmin'));

    const overviewHook = readWorkspaceFile('features', 'platform', 'hooks', 'usePlatformOverview.ts');
    assert.ok(overviewHook.includes('enabled: isProjectedApiEnabled && isSuperAdmin'));
    assert.ok(overviewHook.includes("const canReadAudit = isSuperAdmin && can('AuditTrailResource', 'READ');"));
  });

  test('LoadingSpinner and Button render custom kinetic orbital prism SVG and PlatformAdminLoginPage uses generated hero backdrop', () => {
    const inlineSpinnerHtml = renderComponentHtml(
      createElement(LoadingSpinner, { label: 'Loading data', size: 'md' }),
    );
    assertContainsText(inlineSpinnerHtml, 'animate-kinetic-orbit-cw');
    assertContainsText(inlineSpinnerHtml, 'animate-kinetic-orbit-ccw');
    assertContainsText(inlineSpinnerHtml, 'animate-kinetic-core-morph');
    assertContainsText(inlineSpinnerHtml, 'animate-kinetic-dot-wave');
    assertContainsText(inlineSpinnerHtml, 'role="status"');
    assertContainsText(inlineSpinnerHtml, 'aria-busy="true"');
    assert.equal(inlineSpinnerHtml.includes('LoaderCircle'), false);

    const fullScreenSpinnerHtml = renderComponentHtml(
      createElement(LoadingSpinner, { label: 'Booting platform', size: 'lg', fullScreen: true }),
    );
    assertContainsText(fullScreenSpinnerHtml, 'animate-kinetic-progress-sweep');

    const loadingButtonHtml = renderComponentHtml(
      createElement(Button, { loading: true }, 'Saving'),
    );
    assertContainsText(loadingButtonHtml, 'animate-kinetic-orbit-cw');
    assertContainsText(loadingButtonHtml, 'aria-busy="true"');

    const heroPath = path.join(process.cwd(), 'public', 'images', 'platform-login-hero.png');
    assert.equal(fs.existsSync(heroPath), true, 'public/images/platform-login-hero.png must exist');
    assert.ok(fs.statSync(heroPath).size > 10_000, 'Hero image must be non-empty');

    const loginPageSource = readWorkspaceFile('features', 'platform', 'components', 'PlatformAdminLoginPage.tsx');
    assert.ok(loginPageSource.includes('/images/platform-login-hero.png'));
    assert.ok(loginPageSource.includes('PlatformTruckArtScene'));
    assert.ok(loginPageSource.includes('Platform3DFreightScene'));
    assert.ok(loginPageSource.includes('ssr: false'));
    assert.ok(loginPageSource.includes('/platform/dashboard'));
    assert.ok(loginPageSource.includes('#EA5A29'));
    assertNoForbiddenPatterns(loginPageSource, ['violet-', 'indigo-'], 'PlatformAdminLoginPage.tsx');

    for (const modelFile of ['freight-truck.gltf', 'flatbed-truck.gltf', 'cargo-truck.gltf']) {
      const modelPath = path.join(process.cwd(), 'public', 'models', modelFile);
      assert.equal(fs.existsSync(modelPath), true, `public/models/${modelFile} must exist`);
      const parsedModel = JSON.parse(fs.readFileSync(modelPath, 'utf8')) as { asset?: { version?: string } };
      assert.equal(parsedModel.asset?.version, '2.0', `${modelFile} must be a valid glTF 2.0 model`);
    }

    const sceneSource = readWorkspaceFile('features', 'platform', 'components', 'Platform3DFreightScene.tsx');
    assert.ok(sceneSource.includes('GLTFLoader'));
    assert.ok(sceneSource.includes('OrbitControls'));
    assert.ok(sceneSource.includes('/models/freight-truck.gltf'));
    assert.ok(sceneSource.includes('/models/flatbed-truck.gltf'));
    assert.ok(sceneSource.includes('/models/cargo-truck.gltf'));
    assert.ok(sceneSource.includes('#EA5A29'));
    assert.ok(sceneSource.includes('dispose()'));
    assertNoForbiddenPatterns(sceneSource, ['violet-', 'indigo-'], 'Platform3DFreightScene.tsx');
  });
});
