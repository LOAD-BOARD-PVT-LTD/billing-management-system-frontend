import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertNoForbiddenPatterns,
  readWorkspaceFile,
} from '@/tests/helpers/source-assertions';

describe('Phase 3: Bundle Splitting, Shared Caching, Context Memoization & Hook Deduplication', () => {
  test('heavy PDF engines are lazily imported instead of statically bundled', () => {
    const reportExportIndex = readWorkspaceFile('shared', 'report-export', 'index.ts');
    assertNoForbiddenPatterns(
      reportExportIndex,
      ["from './pdf-engine'"],
      'shared/report-export/index.ts',
    );
    assert.ok(reportExportIndex.includes("import('./pdf-engine')"));

    const receiptDocService = readWorkspaceFile('features', 'receipts', 'services', 'receipt-document.service.ts');
    assertNoForbiddenPatterns(
      receiptDocService,
      ["from './receipt-pdf-generator'"],
      'receipt-document.service.ts',
    );
    assert.ok(receiptDocService.includes("import('./receipt-pdf-generator')"));
  });

  test('AdminSettingsPage and billing-new lazy-load heavy panels and dashboard layout drops framer-motion', () => {
    const adminSettings = readWorkspaceFile('features', 'settings', 'components', 'AdminSettingsPage.tsx');
    assert.ok(adminSettings.includes("import dynamic from 'next/dynamic'"));
    assert.ok(adminSettings.includes('dynamic('));
    assert.ok(adminSettings.includes('ताजा गर्नुहोस्'));
    assert.ok(adminSettings.includes('RefreshCw'));

    const billingNewClient = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'billing-new', 'BillingNewClient.tsx');
    assert.ok(billingNewClient.includes("import dynamic from 'next/dynamic'"));
    assert.ok(billingNewClient.includes('GeneralBillingWorkspace'));
    assert.equal(billingNewClient.includes('ताजा गर्नुहोस्'), false);
    assert.equal(billingNewClient.includes('RefreshCw'), false);

    const notificationsClient = readWorkspaceFile('features', 'notifications', 'components', 'NotificationsPageClient.tsx');
    assert.ok(notificationsClient.includes('ताजा गर्नुहोस्'));
    assert.ok(notificationsClient.includes('RefreshCw'));

    const organizationWorkspace = readWorkspaceFile('features', 'platform', 'components', 'OrganizationWorkspace.tsx');
    assert.ok(organizationWorkspace.includes('RefreshCw'));
    assert.ok(organizationWorkspace.includes('reloadAll'));

    const billingNewPage = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'billing-new', 'page.tsx');
    assert.ok(billingNewPage.includes('BillingNewClient'));
    assert.ok(billingNewPage.includes('HydrationBoundary'));

    const dashboardLayout = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'layout.tsx');
    assertNoForbiddenPatterns(dashboardLayout, ['framer-motion'], 'dashboard/layout.tsx');
  });

  test('context providers memoize their provider values', () => {
    const fontasyContext = readWorkspaceFile('contexts', 'fontasy-himali-context.tsx');
    assert.ok(fontasyContext.includes('useMemo('));
    assertNoForbiddenPatterns(
      fontasyContext,
      ['value={{ enabled, setEnabled }}'],
      'fontasy-himali-context.tsx',
    );

    const orgContext = readWorkspaceFile('contexts', 'organization-context.tsx');
    assert.ok(orgContext.includes('resolvedDefault = useMemo'));
  });

  test('all 11 settings slice hooks share useGroupedSettingsQuery without duplicate fetches', () => {
    const settingsHooks = [
      ['features', 'settings', 'hooks', 'useVatSettings.ts'],
      ['features', 'settings', 'hooks', 'useInsuranceEligibility.ts'],
      ['features', 'settings', 'hooks', 'useLinkedFeeRules.ts'],
      ['features', 'settings', 'hooks', 'useReceiptCancelWindow.ts'],
      ['features', 'settings', 'hooks', 'useFiscalYearSelectorSettings.ts'],
      ['features', 'settings', 'hooks', 'useFiscalYearManagement.ts'],
      ['features', 'settings', 'hooks', 'useDisplacedTaggingSetting.ts'],
      ['features', 'settings', 'hooks', 'useTqmsSanghBranchFilter.ts'],
      ['features', 'settings', 'hooks', 'useMahasangReportSettings.ts'],
      ['features', 'notifications', 'hooks', 'useNotificationSettings.ts'],
      ['features', 'vehicle', 'compliance', 'hooks', 'useArrearsRuleSettings.ts'],
    ] as const;

    for (const segments of settingsHooks) {
      const content = readWorkspaceFile(...segments);
      assert.ok(
        content.includes('useGroupedSettingsQuery('),
        `${segments.join('/')} should read from shared useGroupedSettingsQuery`,
      );
    }
  });

  test('column preference hooks delegate to reusable useColumnPreferences', () => {
    const columnHooks = [
      ['features', 'members', 'hooks', 'use-member-columns.ts'],
      ['features', 'receipts', 'hooks', 'use-receipt-columns.ts'],
      ['features', 'reports', 'hooks', 'use-income-report-columns.ts'],
      ['features', 'reports', 'hooks', 'use-mahasang-report-columns.ts'],
    ] as const;

    for (const segments of columnHooks) {
      const content = readWorkspaceFile(...segments);
      assert.ok(
        content.includes('useColumnPreferences<'),
        `${segments.join('/')} should use reusable useColumnPreferences hook`,
      );
    }
  });
});
