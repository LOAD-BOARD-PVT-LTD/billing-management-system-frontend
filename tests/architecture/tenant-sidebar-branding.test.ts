import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { SidebarBranding } from '@/components/common/layout/SidebarNav';
import { SidebarProvider } from '@/components/ui/sidebar';
import {
  deriveOrganizationConfigFromTenantData,
  extractResolvedLogoUrl,
  resolveOrganizationConfiguration,
} from '@/contexts/organization-context';
import {
  extractResolvedLogoUrl as extractBootstrapResolvedLogoUrl,
  normalizeBootstrapPayload,
} from '@/features/bootstrap/api/bootstrap.api';
import { endpoints } from '@/lib/api/endpoints';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Tenant Left Sidebar Branding, Header Cleanup, Logo Fallback & New Endpoints', () => {
  test('endpoints.ts exposes all Milestone 1 Postman route helpers cleanly', () => {
    assert.equal(endpoints.platform.uploadLogo, 'platform/tenants/logo');
    assert.equal(endpoints.lodbod.sanghBranches, 'integrations/lodbod/v1/sangh-branches');
    assert.equal(endpoints.sms.sendBulk, 'sms/send-bulk');
    assert.equal(endpoints.users.list(), 'users/list');
    assert.equal(
      endpoints.users.list({ page: 2, pageSize: 20, search: 'ram', status: 'ACTIVE' }),
      'users/list?page=2&pageSize=20&search=ram&status=ACTIVE',
    );
    assert.equal(
      endpoints.resources.vehicleCategory.createBatch(),
      'create-batch/VehicleCategoryResource',
    );
  });

  test('extractResolvedLogoUrl and deriveOrganizationConfigFromTenantData resolve settingsResolved.logoUrl without Narayani leaks', () => {
    assert.equal(extractResolvedLogoUrl(null), undefined);
    assert.equal(extractResolvedLogoUrl({ logoUrl: '/files/lumbini-logo.png' }), '/files/lumbini-logo.png');
    assert.equal(extractBootstrapResolvedLogoUrl({ logo_url: 'https://cdn.example.com/pokhara.webp' }), 'https://cdn.example.com/pokhara.webp');
    assert.equal(extractResolvedLogoUrl({ branding: { logoUrl: '/uploads/chitwan.png' } }), '/uploads/chitwan.png');
    assert.equal(extractResolvedLogoUrl({ logoUrl: 'javascript:alert(1)' }), undefined);
    assert.equal(extractResolvedLogoUrl({ logoUrl: '//evil.example.com/logo.png' }), undefined);

    const bootstrapPayload = normalizeBootstrapPayload({
      settingsResolved: {
        schemaVersion: 1,
        logoUrl: '/files/lumbini-settings-logo.png',
      },
      billingEntities: [
        {
          id: '20',
          Entity: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          Status: 'ACTIVE',
          Default: true,
          Address: 'बुटवल, रूपन्देही',
        },
      ],
      branches: [],
    });
    assert.ok(bootstrapPayload);
    const settingsLogoUrl = extractResolvedLogoUrl(bootstrapPayload.settingsResolved);
    assert.equal(settingsLogoUrl, '/files/lumbini-settings-logo.png');

    // 5-arg signature uses settingsLogoUrl when primary entity lacks logoUrl
    const derivedFromSettings = deriveOrganizationConfigFromTenantData(
      'lumbini-sangh',
      bootstrapPayload.billingEntities,
      bootstrapPayload.branches,
      undefined,
      settingsLogoUrl,
    );
    assert.equal(derivedFromSettings.nameNepali, 'लुम्बिनी ट्रक यातायात व्यवसायी संघ');
    assert.equal(derivedFromSettings.logoUrl, '/files/lumbini-settings-logo.png');

    // Primary entity logoUrl takes precedence over settingsLogoUrl
    const derivedEntityPreferred = deriveOrganizationConfigFromTenantData(
      'lumbini-sangh',
      [
        {
          ...bootstrapPayload.billingEntities[0],
          logoUrl: '/files/lumbini-entity-logo.png',
        },
      ],
      [],
      undefined,
      settingsLogoUrl,
    );
    assert.equal(derivedEntityPreferred.logoUrl, '/files/lumbini-entity-logo.png');

    // Backward compatible 3-arg and 4-arg calls + Narayani zero-leak isolation
    const derived3Arg = deriveOrganizationConfigFromTenantData('pokhara-sangh', [], []);
    assert.equal(derived3Arg.logoUrl, undefined);
    const derived4Arg = deriveOrganizationConfigFromTenantData('pokhara-sangh', [], [], 'पोखरा यातायात संघ');
    assert.equal(derived4Arg.nameNepali, 'पोखरा यातायात संघ');

    const resolvedState = resolveOrganizationConfiguration('lumbini-sangh', derivedFromSettings);
    assert.equal(resolvedState.organization.logoUrl, '/files/lumbini-settings-logo.png');
    assert.equal(resolvedState.organization.nameNepali.includes('नारायणी'), false);
  });

  test('SidebarBranding renders tenant logo, tenant name, and subtitle in expanded mode and compact stack when collapsed', () => {
    const expandedHtml = renderToStaticMarkup(
      React.createElement(
        SidebarProvider,
        { defaultOpen: true },
        React.createElement(SidebarBranding, {
          organizationName: 'नारायणी यातायात व्यवसायी संघ',
          logoUrl: '/files/narayani-logo.jpeg',
          tagline: 'सदस्यता शुल्क व्यवस्थापन प्रणाली',
        }),
      ),
    );
    assert.ok(expandedHtml.includes('data-testid="sidebar-tenant-branding"'));
    assert.ok(expandedHtml.includes('/files/narayani-logo.jpeg'));
    assert.ok(expandedHtml.includes('नारायणी यातायात व्यवसायी संघ'));
    assert.ok(expandedHtml.includes('सदस्यता शुल्क व्यवस्थापन प्रणाली'));

    const collapsedHtml = renderToStaticMarkup(
      React.createElement(
        SidebarProvider,
        { defaultOpen: false },
        React.createElement(SidebarBranding, {
          organizationName: 'लुम्बिनी ट्रक यातायात व्यवसायी संघ',
          logoUrl: '/files/lumbini-logo.png',
          tagline: 'सदस्यता शुल्क व्यवस्थापन प्रणाली',
        }),
      ),
    );
    assert.ok(collapsedHtml.includes('data-testid="sidebar-tenant-branding"'));
    assert.ok(collapsedHtml.includes('flex-col items-center justify-center'));
    assert.ok(collapsedHtml.includes('/files/lumbini-logo.png'));
    assert.ok(collapsedHtml.includes('data-sidebar="trigger"'));
    assert.equal(collapsedHtml.includes('नारायणी'), false);
  });

  test('SidebarNav, DashboardShell, DashboardHome, DashboardWelcome, and providers match Milestone 1 invariants', () => {
    const sidebarSource = readWorkspaceFile('components', 'common', 'layout', 'SidebarNav.tsx');
    assert.ok(sidebarSource.includes('TenantLogoAvatar'));
    assert.ok(sidebarSource.includes("'सदस्यता शुल्क व्यवस्थापन प्रणाली'"));
    assert.equal(sidebarSource.includes('useOptionalTenantContext'), false);
    assert.equal(sidebarSource.includes('sidebar-selected-sangh'), false);
    assert.ok(sidebarSource.includes('SidebarSearchParamsReader'));
    assert.ok(sidebarSource.includes('useBaseSidebarNavData'));

    const shellSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'DashboardShell.tsx');
    assert.equal(shellSource.includes('header-tenant-branding'), false);
    assert.equal(/<Suspense fallback=\{null\}>\s*<SidebarNav\s*\/>\s*<\/Suspense>/u.test(shellSource), false);

    const homeSource = readWorkspaceFile('features', 'dashboard', 'pages', 'DashboardHome.tsx');
    assert.equal(homeSource.includes('सदस्यता शुल्क व्यवस्थापन प्रणाली'), false);

    const welcomeSource = readWorkspaceFile('features', 'dashboard', 'components', 'DashboardWelcome.tsx');
    assert.equal(welcomeSource.includes('सदस्यता शुल्क व्यवस्थापन प्रणाली'), false);

    const appProvidersSource = readWorkspaceFile('provider', 'app-providers.tsx');
    assert.ok(appProvidersSource.includes('extractResolvedLogoUrl'));
    assert.ok(appProvidersSource.includes('settingsLogoUrl'));

    const syncSource = readWorkspaceFile('provider', 'tenant-organization-sync.tsx');
    assert.ok(syncSource.includes('extractResolvedLogoUrl'));
    assert.ok(syncSource.includes('useGroupedSettingsQuery'));
    assert.ok(syncSource.includes('selectReceiptTemplateSettings'));
    assert.ok(syncSource.includes('requireReceiptTemplate: true'));
  });
});
