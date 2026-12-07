import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';

const ROOT = process.cwd();

describe('Sticky table headers across list tables', () => {
  test('Table defaults to page scrolling and keeps only horizontal overflow for wide tables', () => {
    const html = renderComponentHtml(
      createElement(
        Table,
        { 'aria-label': 'Sample table' },
        createElement(
          TableHeader,
          null,
          createElement(TableRow, null, createElement(TableHead, null, 'Column')),
        ),
        createElement(
          TableBody,
          null,
          createElement(TableRow, null, createElement(TableCell, null, 'Value')),
        ),
      ),
    );

    assertContainsText(html, 'data-sticky-header="false"');
    assertContainsText(html, 'overflow-x-auto');
    assertExcludesText(html, 'max-h-[70vh]');
    assertExcludesText(html, 'overflow-auto');
    assertContainsText(html, 'bg-muted');
  });

  test('Table with stickyHeader={false} remains unbounded vertically', () => {
    const html = renderComponentHtml(
      createElement(
        Table,
        { 'aria-label': 'Nested table', stickyHeader: false },
        createElement(
          TableHeader,
          null,
          createElement(TableRow, null, createElement(TableHead, null, 'Column')),
        ),
        createElement(
          TableBody,
          null,
          createElement(TableRow, null, createElement(TableCell, null, 'Value')),
        ),
      ),
    );

    assertContainsText(html, 'data-sticky-header="false"');
    assertExcludesText(html, 'max-h-[70vh]');
    assertExcludesText(html, 'overflow-auto');
  });

  test('Table and DataTable list components do not add vertical scroll containers', () => {
    const listTableFiles = [
      'features/reports/components/IncomeReportTable.tsx',
      'features/reports/components/ReportDataTable.tsx',
      'features/reports/components/MemberTransactionReportPage.tsx',
      'features/reports/components/FeeHeadWiseReportPage.tsx',
      'features/reports/components/VehicleCategoryReportPage.tsx',
      'features/receipts/components/ReceiptTable.tsx',
      'features/vehicle/tqms/components/TqmsMemberRegistryPage.tsx',
      'features/vehicle/tqms/components/TqmsOwnerDirectoryPage.tsx',
      'features/vehicle/compliance/components/VehicleCompliancePage.tsx',
      'features/vehicle/type/components/VehicleTypeTable.tsx',
      'features/administration/users/components/UsersTable.tsx',
      'features/administration/billing-entities/components/BillingEntitiesTable.tsx',
      'features/administration/branches/components/BranchesTable.tsx',
      'features/billing-rules/components/BillingRuleForm.tsx',
      'features/billing-rules/components/VehicleTypeRuleMatrix.tsx',
    ];

    for (const relativePath of listTableFiles) {
      const content = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
      assert.doesNotMatch(
        content,
        /overflow-auto/,
        `${relativePath} should rely on page scrolling instead of a nested vertical scroll container`,
      );
    }
  });

  test('raw <table> list components do not clip rows in bounded scroll containers', () => {
    const rawListTableFiles = [
      'features/dashboard/components/RecentBillingTable.tsx',
      'features/platform/components/OrganizationDirectory.tsx',
      'features/platform/components/PlatformDashboard.tsx',
      'features/platform/components/PlatformUsersDirectory.tsx',
      'features/platform/components/OrganizationWorkspace.tsx',
      'features/platform/components/PlatformSystemHealth.tsx',
      'features/platform/components/PlatformJobsConsole.tsx',
      'features/reconciliation/components/ReconciliationComparisonTable.tsx',
      'features/reconciliation/components/ReconciliationMemberHistory.tsx',
      'features/billing/components/membership/MembershipHistory.tsx',
      'features/settings/components/TqmsDataSyncControl.tsx',
    ];

    for (const relativePath of rawListTableFiles) {
      const content = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
      assert.doesNotMatch(content, /max-h-[^"]*overflow-auto/, `${relativePath} should not bound table height`);
      assert.doesNotMatch(content, /sticky top-0/, `${relativePath} should use a normal page-scrolling header`);
    }
  });
});
