import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_PAGE_SIZE_OPTIONS,
  getPaginationMetrics,
  resolvePageSizeOptions,
} from '@/components/data-tables/DataTablePagination';

const ROOT = process.cwd();

describe('DataTablePagination helpers and consistency', () => {
  test('getPaginationMetrics computes first, middle, last, clamped, and empty page states', () => {
    assert.deepEqual(getPaginationMetrics(1, 25, 188), {
      pageCount: 8,
      currentPage: 1,
      firstItem: 1,
      lastItem: 25,
      total: 188,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(3, 25, 188), {
      pageCount: 8,
      currentPage: 3,
      firstItem: 51,
      lastItem: 75,
      total: 188,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(8, 25, 188), {
      pageCount: 8,
      currentPage: 8,
      firstItem: 176,
      lastItem: 188,
      total: 188,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(0, 25, 188), {
      pageCount: 8,
      currentPage: 1,
      firstItem: 1,
      lastItem: 25,
      total: 188,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(99, 25, 188), {
      pageCount: 8,
      currentPage: 8,
      firstItem: 176,
      lastItem: 188,
      total: 188,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(2, 25, 0), {
      pageCount: 1,
      currentPage: 1,
      firstItem: 0,
      lastItem: 0,
      total: 0,
      pageSize: 25,
    });

    assert.deepEqual(getPaginationMetrics(1, 0, -5), {
      pageCount: 1,
      currentPage: 1,
      firstItem: 0,
      lastItem: 0,
      total: 0,
      pageSize: 1,
    });
  });

  test('resolvePageSizeOptions includes active pageSize, deduplicates, filters invalid values, and sorts ascending', () => {
    assert.equal(DEFAULT_PAGE_SIZE, 50);
    assert.deepEqual(DEFAULT_PAGE_SIZE_OPTIONS, [10, 25, 50, 100]);
    assert.deepEqual(resolvePageSizeOptions(25), [10, 25, 50, 100]);
    assert.deepEqual(resolvePageSizeOptions(15, [25, 50, 100]), [15, 25, 50, 100]);
    assert.deepEqual(resolvePageSizeOptions(8, [100, 25, 25, 0, -5, 50]), [8, 25, 50, 100]);
  });

  test('all paginated pages use reusable DataTablePagination without bespoke RegistryPagination or ReportPagination helpers', () => {
    const migratedFiles = [
      'features/vehicle/tqms/components/TqmsMemberRegistryPage.tsx',
      'features/reports/components/VehicleCategoryReportPage.tsx',
      'features/platform/components/OrganizationDirectory.tsx',
      'features/platform/components/PlatformDashboard.tsx',
      'features/administration/users/components/UsersPage.tsx',
      'features/billing-rules/components/BillingRulesPage.tsx',
      'features/members/components/MembersTable.tsx',
      'features/receipts/components/ReceiptList.tsx',
      'features/reports/components/FeeHeadWiseReportPage.tsx',
      'features/reports/components/IncomeReportPage.tsx',
      'features/reports/components/MemberTransactionReportPage.tsx',
      'features/reports/components/ReportDataTable.tsx',
      'features/vehicle/blacklist/components/VehicleBlacklistPage.tsx',
      'features/vehicle/compliance/components/VehicleCompliancePage.tsx',
      'features/vehicle/tqms/components/TqmsOwnerDirectoryPage.tsx',
    ];

    for (const relativePath of migratedFiles) {
      const content = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
      assert.match(content, /DataTablePagination/, `${relativePath} should use DataTablePagination`);
      assert.doesNotMatch(content, /function\s+(RegistryPagination|ReportPagination)/, `${relativePath} should not define bespoke pagination`);
    }
  });
});
