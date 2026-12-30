import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  canAccessRoute,
  canAll,
  canAny,
  EMPTY_DENY_ALL_PERMISSIONS,
  evaluatePermission,
  filterAllowedBranches,
  ForbiddenState,
  hasBranchAccess,
  normalizePermissionCatalog,
  normalizePermissionsResponse,
  normalizeUserPermissionResolution,
  requiresAudit,
  resolveFilterVisibility,
} from '@/features/permissions';
import { normalizeBootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { seedBootstrapCaches } from '@/features/bootstrap/utils/seed-bootstrap-caches';
import { permissionsKeys } from '@/lib/query/query-keys';
import {
  buildPermissionNav,
  buildPrimaryNav,
  canAccessDashboardPath,
} from '@/components/common/layout/navigation/sidebar-config';
import {
  buildPolicyInputFromAccessDraft,
  extractUserAccessPermissionsDraft,
} from '@/features/administration/users/components/UserPermissionConfigPanel';
import { ReceiptFilters } from '@/features/receipts/components/ReceiptFilters';
import { IncomeReportFilters } from '@/features/reports/components/IncomeReportFilters';
import { assertExcludesText } from '@/tests/helpers/ui-test-utils';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('Permissions v1.0 normalization, deny-by-default evaluation, and route guards', () => {
  it('normalizes v1.0 role policies, PermissionResource envelopes, and legacy access payloads', () => {
    const v1Policy = normalizePermissionsResponse({
      schemaVersion: '1.0',
      tenantId: 'loadboard-sthaniya',
      role: 'Cashier',
      status: 'ACTIVE',
      branchIds: [1, 2],
      allow: {
        BillResource: ['CREATE', 'read', 'PRINT'],
        ReportResource: ['READ'],
      },
      deny: {
        BillResource: ['DELETE'],
      },
      requireAudit: ['BillResource:ROLLBACK'],
    });

    assert.equal(v1Policy.loaded, true);
    assert.equal(v1Policy.source, 'v1');
    assert.equal(v1Policy.status, 'ACTIVE');
    assert.deepEqual(v1Policy.branchIds, ['1', '2']);
    assert.deepEqual(v1Policy.allow.BillResource, ['CREATE', 'READ', 'PRINT']);
    assert.deepEqual(v1Policy.deny.BillResource, ['DELETE']);

    const wrappedPolicy = normalizePermissionsResponse({
      id: 9,
      inner_content: JSON.stringify({
        role: 'Operator',
        status: 'ACTIVE',
        allow: { MemberResource: ['READ'] },
      }),
    });
    assert.equal(wrappedPolicy.loaded, true);
    assert.equal(wrappedPolicy.allow.MemberResource?.[0], 'READ');

    const legacyPolicy = normalizePermissionsResponse({
      user_id: 5,
      role: 'Operator',
      allowed: ['BillResource:READ', 'CREATE:MemberResource'],
    });
    assert.equal(legacyPolicy.loaded, true);
    assert.equal(legacyPolicy.source, 'legacy');
    assert.deepEqual(legacyPolicy.allow.BillResource, ['READ']);
    assert.deepEqual(legacyPolicy.allow.MemberResource, ['CREATE']);
  });

  it('degrades malformed, empty, or inactive permission payloads safely to deny-by-default', () => {
    const empty = normalizePermissionsResponse(null);
    assert.equal(empty.loaded, false);
    assert.equal(evaluatePermission(empty, { resource: 'BillResource', action: 'READ' }), false);

    const inactive = normalizePermissionsResponse({
      role: 'Cashier',
      status: 'INACTIVE',
      allow: { '*': ['*'] },
    });
    assert.equal(inactive.status, 'INACTIVE');
    assert.equal(evaluatePermission(inactive, { resource: 'BillResource', action: 'READ' }), false);

    assert.equal(evaluatePermission(EMPTY_DENY_ALL_PERMISSIONS, { resource: 'BillResource', action: 'READ' }), false);
  });

  it('enforces explicit deny precedence, wildcards, branch scoping, and audit requirements', () => {
    const policy = normalizePermissionsResponse({
      role: 'Cashier',
      status: 'ACTIVE',
      branchIds: [1],
      allow: {
        '*': ['READ'],
        BillResource: ['CREATE', 'PRINT', 'DELETE'],
      },
      deny: {
        BillResource: ['DELETE'],
      },
      requireAudit: ['BillResource:CREATE', 'UserResource:*'],
    });

    assert.equal(evaluatePermission(policy, { resource: 'BillResource', action: 'CREATE', branchId: 1 }), true);
    assert.equal(evaluatePermission(policy, { resource: 'BillResource', action: 'CREATE', branchId: 2 }), false);
    assert.equal(evaluatePermission(policy, { resource: 'BillResource', action: 'DELETE', branchId: 1 }), false);
    assert.equal(evaluatePermission(policy, { resource: 'MemberResource', action: 'READ' }), true);
    assert.equal(evaluatePermission(policy, { resource: 'MemberResource', action: 'UPDATE' }), false);

    assert.equal(canAny(policy, [{ resource: 'UserResource', action: 'DELETE' }, { resource: 'BillResource', action: 'PRINT' }]), true);
    assert.equal(canAll(policy, [{ resource: 'BillResource', action: 'CREATE' }, { resource: 'BillResource', action: 'DELETE' }]), false);

    assert.equal(hasBranchAccess(policy, '1'), true);
    assert.equal(hasBranchAccess(policy, '2'), false);
    const filteredBranches = filterAllowedBranches(
      [{ id: '1', name: 'Main' }, { id: '2', name: 'East' }],
      policy,
    );
    assert.deepEqual(filteredBranches.map((branch) => branch.id), ['1']);

    assert.equal(requiresAudit(policy, 'BillResource', 'CREATE'), true);
    assert.equal(requiresAudit(policy, 'UserResource', 'UPDATE'), true);
    assert.equal(requiresAudit(policy, 'MemberResource', 'READ'), false);
  });

  it('enforces deny-by-default route guards across /dashboard/* and /platform/*', () => {
    const cashier = normalizePermissionsResponse({
      role: 'Cashier',
      status: 'ACTIVE',
      allow: {
        BillResource: ['CREATE', 'READ', 'PRINT'],
        ReportResource: ['READ'],
      },
    });

    assert.equal(canAccessRoute('/dashboard', cashier), true);
    assert.equal(canAccessRoute('/dashboard/billing-new', cashier), true);
    assert.equal(canAccessRoute('/dashboard/receipts', cashier), true);
    assert.equal(canAccessRoute('/dashboard/income-report', cashier), true);
    assert.equal(canAccessRoute('/dashboard/users', cashier), false);
    assert.equal(canAccessRoute('/dashboard/notifications', cashier), false);
    assert.equal(canAccessRoute('/platform/roles', cashier), false);
    assert.equal(canAccessRoute('/unknown/route', cashier), false);

    const superAdmin = normalizePermissionsResponse(
      { role: 'Admin', status: 'INACTIVE', deny: { '*': ['*'] } },
      { tenantId: 'loadboard-sthaniya', role: 'SuperAdmin' },
    );
    assert.equal(superAdmin.status, 'ACTIVE');
    assert.deepEqual(superAdmin.allow, { '*': ['*'] });
    assert.deepEqual(superAdmin.deny, {});
    assert.equal(evaluatePermission(superAdmin, { resource: 'VehicleHistoryResource', action: 'ROLLBACK' }), true);
    assert.equal(canAccessRoute('/dashboard/notifications', superAdmin), true);
    assert.equal(canAccessRoute('/platform/roles', superAdmin), true);
    assert.equal(canAccessRoute('/platform/organizations/org-1/roles', superAdmin), true);
  });

  it('normalizes catalog shapes and renders accessible ForbiddenState fallback', () => {
    const catalog = normalizePermissionCatalog({
      BillResource: ['CREATE', 'READ', 'PRINT'],
      UserResource: { label: 'Users', actions: ['READ', 'UPDATE'] },
    });
    assert.equal(catalog.resources.length, 2);
    assert.deepEqual(catalog.resources[0], {
      resource: 'BillResource',
      actions: ['CREATE', 'READ', 'PRINT'],
    });

    const html = renderComponentHtml(
      createElement(ForbiddenState, { reason: 'Permission policy inactive' }),
    );
    assertContainsText(html, 'Access Denied');
    assertContainsText(html, 'Permission policy inactive');
  });

  it('shows Main and Report navigation sections and allows standard routes for User role', () => {
    const missingPolicyUser = normalizePermissionsResponse(null, {
      tenantId: 'narayani',
      role: 'User',
    });
    assert.equal(missingPolicyUser.loaded, true);
    assert.equal(missingPolicyUser.status, 'ACTIVE');

    const nav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(missingPolicyUser, reqs),
    );
    assert.ok(nav.main.length > 0);
    assert.ok(nav.reports.length > 0);
    assert.equal(nav.admin.length, 0);

    assert.equal(canAccessRoute('/dashboard', missingPolicyUser), true);
    assert.equal(canAccessRoute('/dashboard/billing-new', missingPolicyUser), true);
    assert.equal(canAccessRoute('/dashboard/receipts', missingPolicyUser), true);
    assert.equal(canAccessRoute('/dashboard/income-report', missingPolicyUser), true);
    assert.equal(canAccessRoute('/dashboard/users', missingPolicyUser), false);
    assert.equal(canAccessRoute('/dashboard/settings', missingPolicyUser), false);
    assert.equal(canAccessRoute('/platform/roles', missingPolicyUser), false);

    const partialUserWithDeny = normalizePermissionsResponse(
      {
        role: 'User',
        status: 'ACTIVE',
        allow: { BillResource: ['CREATE'] },
        deny: { MemberResource: ['READ'] },
      },
      { tenantId: 'narayani', role: 'User' },
    );
    assert.equal(canAccessRoute('/dashboard/income-report', partialUserWithDeny), true);
    assert.equal(canAccessRoute('/dashboard/members', partialUserWithDeny), false);
  });

  it('resolves branch and user filter visibility from permissions and hides restricted filters in receipts and reports', () => {
    const standardUser = normalizePermissionsResponse(null, {
      tenantId: 'narayani',
      role: 'User',
      branchIds: ['10'],
    });
    assert.deepEqual(resolveFilterVisibility(standardUser), {
      showBranchFilter: false,
      showUserFilter: false,
    });

    const adminUser = normalizePermissionsResponse({
      role: 'Admin',
      status: 'ACTIVE',
      branchIds: ['*'],
      allow: {
        BranchResource: ['READ'],
        UserResource: ['READ'],
      },
    });
    assert.deepEqual(resolveFilterVisibility(adminUser), {
      showBranchFilter: true,
      showUserFilter: true,
    });

    const multiBranchAuditor = normalizePermissionsResponse({
      role: 'Auditor',
      status: 'ACTIVE',
      branchIds: ['10', '20'],
      allow: {
        ReportResource: ['READ'],
      },
    });
    assert.deepEqual(resolveFilterVisibility(multiBranchAuditor), {
      showBranchFilter: true,
      showUserFilter: false,
    });

    const receiptFilterHtml = renderComponentHtml(
      createElement(ReceiptFilters, {
        records: [],
        filters: { search: '', dateFrom: '', dateTo: '', branch: 'all', user: 'all', status: 'all' },
        showBranchFilter: false,
        showUserFilter: false,
        onUpdate: () => {},
        onClear: () => {},
        isFiltered: false,
      }),
    );
    assertExcludesText(receiptFilterHtml, 'सबै शाखा');
    assertExcludesText(receiptFilterHtml, 'सबै प्रयोगकर्ता');

    const queryClient = new QueryClient();
    const incomeFilterHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(IncomeReportFilters, {
          filters: {
            fiscalYear: 'all',
            branch: 'all',
            user: 'all',
            billType: 'all',
            feeHead: 'all',
            dateFrom: '2026-04-14',
            dateTo: '2026-04-14',
            dateBasis: 'paymentDate',
          },
          fiscalYears: ['2082/2083'],
          branches: ['Main'],
          users: ['Admin'],
          feeHeads: [],
          isFiltered: false,
          showBranchFilter: false,
          showUserFilter: false,
          onUpdate: () => {},
          onClear: () => {},
        }),
      ),
    );
    assertExcludesText(incomeFilterHtml, 'income-branch');
    assertExcludesText(incomeFilterHtml, 'income-user');
  });

  it('hides प्रशासन (admin) navigation section for User role while preserving it for Admin role', () => {
    const userWithLookupReads = normalizePermissionsResponse(
      {
        role: 'User',
        status: 'ACTIVE',
        allow: {
          BillResource: ['CREATE', 'READ'],
          BillingEntityResource: ['READ'],
          BillingRuleResource: ['READ'],
          BranchResource: ['READ'],
          VehicleCategoryResource: ['READ'],
        },
      },
      { tenantId: 'narayani', role: 'User' },
    );

    const userNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(userWithLookupReads, reqs),
      { hideAdminSection: true },
    );
    assert.ok(userNav.main.length > 0);
    assert.ok(userNav.reports.length > 0);
    assert.equal(userNav.admin.length, 0);

    const adminWithPermissions = normalizePermissionsResponse({
      role: 'Admin',
      status: 'ACTIVE',
      allow: {
        '*': ['*'],
      },
    });
    const adminNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(adminWithPermissions, reqs),
      { hideAdminSection: false },
    );
    assert.ok(adminNav.main.length > 0);
    assert.ok(adminNav.reports.length > 0);
    assert.ok(adminNav.admin.length > 0);

    const sidebarSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'common', 'layout', 'SidebarNav.tsx'),
      'utf8',
    );
    assert.ok(sidebarSource.includes('const hideAdminSection = isStandardUser || !isAdminOrSuperAdmin;'));
    assert.ok(sidebarSource.includes('buildPermissionNav(t, canAny, { hideAdminSection, isSuperAdmin })'));

    // Role.User and non-Admin roles cannot access प्रशासन routes via canAccessRoute even with lookup READ grants
    assert.equal(canAccessRoute('/dashboard/billing-rules', userWithLookupReads), false);
    assert.equal(canAccessRoute('/dashboard/branches', userWithLookupReads), false);
    assert.equal(canAccessRoute('/dashboard/billing-entities', userWithLookupReads), false);
    assert.equal(canAccessRoute('/dashboard/vehicle-types', userWithLookupReads), false);
    assert.equal(canAccessRoute('/dashboard/users', userWithLookupReads), false);
    assert.equal(canAccessRoute('/dashboard/billing-new', userWithLookupReads), true);

    assert.equal(canAccessRoute('/dashboard/billing-rules', adminWithPermissions), true);
    assert.equal(canAccessRoute('/dashboard/branches', adminWithPermissions), true);
    assert.equal(canAccessRoute('/dashboard/users', adminWithPermissions), true);

    const operatorNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(userWithLookupReads, reqs),
      { role: 'Operator' },
    );
    assert.equal(operatorNav.admin.length, 0);
  });

  it('shows branch filter for org-wide User policy, enforces OWN_BRANCH default, and respects EFFECTIVE bootstrap permissions', () => {
    const orgWideUser = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'ALL_BRANCHES',
        branchIds: ['*'],
        allow: {
          BillResource: ['CREATE', 'READ', 'UPDATE', 'VOID'],
          BranchResource: ['READ'],
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'User', branchId: '6', branchIds: ['6'] },
    );
    assert.deepEqual(resolveFilterVisibility(orgWideUser), {
      showBranchFilter: true,
      showUserFilter: false,
    });

    const singleBranchUser = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'OWN_BRANCH',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ'],
          BranchResource: ['READ'],
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'User', branchId: '6', branchIds: ['6'] },
    );
    assert.deepEqual(resolveFilterVisibility(singleBranchUser), {
      showBranchFilter: false,
      showUserFilter: false,
    });

    // Authoritative EFFECTIVE bootstrap payload without BillResource:READ does NOT get overwritten by DEFAULT_USER_ALLOW
    const bootstrapPayload = normalizeBootstrapPayload(
      {
        user: { id: 2, name: 'Branch User', email: 'test@gmail.com', role: 'User', tenantId: 'loadboard-sthaniya', branchId: '3' },
        permissions: {
          schemaVersion: '1.0',
          scopeType: 'EFFECTIVE',
          tenantId: 'loadboard-sthaniya',
          userId: '2',
          role: 'User',
          status: 'ACTIVE',
          assignedBranchId: '3',
          branchScope: 'OWN_BRANCH',
          branchIds: [],
          hasUserOverride: false,
          allow: { BillResource: ['CREATE'], BranchResource: ['READ'] },
          deny: { BillResource: ['READ'] },
          requireAudit: [],
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'User' },
    );
    assert.ok(bootstrapPayload?.permissions);
    assert.equal(bootstrapPayload.permissions.branchScope, 'OWN_BRANCH');
    assert.deepEqual(bootstrapPayload.permissions.branchIds, ['3']);
    assert.equal(canAccessRoute('/dashboard/receipts', bootstrapPayload.permissions), false);
    assert.equal(canAccessRoute('/dashboard/billing-new', bootstrapPayload.permissions), true);
    assert.equal(resolveFilterVisibility(bootstrapPayload.permissions).showBranchFilter, false);

    // Live /permissions/catalog basicActions + domainActions + branchScopes + /permissions/users/{id} resolution
    const v1Catalog = normalizePermissionCatalog({
      schemaVersion: '1.0',
      resources: [
        {
          resource: 'BillResource',
          basicActions: ['CREATE', 'READ', 'UPDATE', 'DELETE'],
          domainActions: ['PRINT', 'REPRINT', 'REPAIR_INVOICE'],
          internalOnly: false,
          immutableWriteBlocked: false,
        },
      ],
      branchScopes: ['INHERIT', 'OWN_BRANCH', 'SPECIFIC_BRANCHES', 'ALL_BRANCHES'],
    });
    assert.deepEqual(v1Catalog.resources[0]?.actions, [
      'CREATE', 'READ', 'UPDATE', 'DELETE', 'PRINT', 'REPRINT', 'REPAIR_INVOICE',
    ]);
    assert.deepEqual(v1Catalog.branchScopes, ['INHERIT', 'OWN_BRANCH', 'SPECIFIC_BRANCHES', 'ALL_BRANCHES']);

    const resolution = normalizeUserPermissionResolution({
      success: true,
      tenantId: 'loadboard-sthaniya',
      userId: '2',
      role: 'User',
      assignedBranchId: '3',
      hasUserOverride: true,
      rolePolicy: {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        branchIds: [],
        allow: { BillResource: ['CREATE'] },
        deny: { BillResource: ['READ', 'DELETE'] },
      },
      userOverride: {
        schemaVersion: '1.0',
        status: 'ACTIVE',
        branchScope: 'OWN_BRANCH',
        branchIds: ['3'],
        allow: { BillResource: ['READ'] },
        deny: {},
        requireAudit: [],
      },
      effectivePolicy: {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        userId: '2',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '3',
        branchScope: 'OWN_BRANCH',
        branchIds: ['3'],
        hasUserOverride: true,
        allow: { BillResource: ['CREATE', 'READ'] },
        deny: { BillResource: ['DELETE'] },
        requireAudit: [],
      },
    });
    assert.equal(resolution?.hasUserOverride, true);
    assert.equal(resolution?.userOverride?.branchScope, 'OWN_BRANCH');
    assert.deepEqual(resolution?.effectivePolicy?.allow.BillResource, ['CREATE', 'READ']);

    const draft = extractUserAccessPermissionsDraft(
      {
        id: '11',
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        branchIds: ['6'],
        allow: { BillResource: ['CREATE', 'READ', 'PRINT'] },
        deny: {},
        requireAudit: [],
      },
      '6',
    );
    const readOffPolicy = buildPolicyInputFromAccessDraft(
      null,
      {
        ...draft,
        dirty: true,
        invoiceRepair: {
          ...draft.invoiceRepair,
          read: false,
          update: false,
          void: false,
          delete: false,
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'User', fallbackBranchId: '6' },
    );
    const evaluated = normalizePermissionsResponse(readOffPolicy, {
      tenantId: 'loadboard-sthaniya',
      role: 'User',
      branchId: '6',
      branchIds: ['6'],
    });
    assert.equal(evaluatePermission(evaluated, { resource: 'BillResource', action: 'READ' }), false);
    assert.equal(canAccessRoute('/dashboard/receipts', evaluated), false);
  });

  it('restricts /dashboard/vehicle-information strictly to SuperAdmin across route guards and navigation', () => {
    const adminWildcard = normalizePermissionsResponse({
      role: 'Admin',
      status: 'ACTIVE',
      branchIds: ['*'],
      allow: { '*': ['*'] },
    });
    const operatorWithVehicleRead = normalizePermissionsResponse({
      role: 'Operator',
      status: 'ACTIVE',
      allow: { VehicleResource: ['READ'], MemberResource: ['READ'] },
    });
    const cashierWithVehicleRead = normalizePermissionsResponse({
      role: 'Cashier',
      status: 'ACTIVE',
      allow: { VehicleResource: ['READ'], MemberResource: ['READ'] },
    });
    const standardUser = normalizePermissionsResponse(
      {
        role: 'User',
        status: 'ACTIVE',
        allow: { VehicleResource: ['READ'], MemberResource: ['READ'] },
      },
      { tenantId: 'narayani', role: 'User' },
    );
    const superAdmin = normalizePermissionsResponse(
      null,
      { tenantId: 'narayani', role: 'SuperAdmin' },
    );
    const superAdminVariant = normalizePermissionsResponse(
      null,
      { tenantId: 'narayani', role: 'super_admin' },
    );

    for (const restricted of [adminWildcard, operatorWithVehicleRead, cashierWithVehicleRead, standardUser]) {
      assert.equal(canAccessRoute('/dashboard/vehicle-information', restricted), false);
      assert.equal(canAccessRoute('/dashboard/vehicle-information/detail', restricted), false);
    }

    assert.equal(canAccessRoute('/dashboard/vehicle-information', superAdmin), true);
    assert.equal(canAccessRoute('/dashboard/vehicle-information/detail', superAdmin), true);
    assert.equal(canAccessRoute('/dashboard/vehicle-information', superAdminVariant), true);

    const adminNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(adminWildcard, reqs),
      { hideAdminSection: false, isSuperAdmin: false },
    );
    const userNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(standardUser, reqs),
      { hideAdminSection: true, isSuperAdmin: false },
    );
    const superAdminNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(superAdmin, reqs),
      { hideAdminSection: false, isSuperAdmin: true },
    );
    const superAdminByRoleNav = buildPermissionNav(
      (key) => key,
      (reqs) => canAny(superAdminVariant, reqs),
      { role: 'super_admin' },
    );

    assert.equal(adminNav.main.some((item) => item.href === '/dashboard/vehicle-information'), false);
    assert.equal(userNav.main.some((item) => item.href === '/dashboard/vehicle-information'), false);
    assert.equal(superAdminNav.main.some((item) => item.href === '/dashboard/vehicle-information'), true);
    assert.equal(superAdminByRoleNav.main.some((item) => item.href === '/dashboard/vehicle-information'), true);

    assert.equal(buildPrimaryNav((key) => key, true).main.some((item) => item.href === '/dashboard/vehicle-information'), false);
    assert.equal(buildPrimaryNav((key) => key, false).main.some((item) => item.href === '/dashboard/vehicle-information'), false);
    assert.equal(buildPrimaryNav((key) => key, true, true).main.some((item) => item.href === '/dashboard/vehicle-information'), true);

    assert.equal(canAccessDashboardPath('/dashboard/vehicle-information', false), false);
    assert.equal(canAccessDashboardPath('/dashboard/vehicle-information', true), false);
    assert.equal(canAccessDashboardPath('/dashboard/vehicle-information/detail', true), false);
    assert.equal(canAccessDashboardPath('/dashboard/vehicle-information', true, true), true);
  });

  it('handles legacy PermissionResource in bootstrap without blocking Admin effectivePermissions or overwriting valid caches', () => {
    const lumbiniUser = {
      id: 'admin@lumbinisangh.com',
      tenantId: 'lumbini-truck-yatayat-byawasayi-sangh',
      role: 'Admin' as const,
      branchId: '23',
    };
    const legacyPermissionResource = {
      id: 7,
      resource_name: 'PermissionResource',
      inner_content: {
        userId: 7,
        userRole: 'Admin',
        userPermissions: {},
        sthaniyaBranch: 'Lumbini Truck Yatayat Byawasayi Sangh',
        Allowed: [{ actions: 'all', resources: 'all' }],
      },
      external_content: {
        createdTime: '2026-11-24T10:27:20Z',
      },
    };
    const lumbiniEffectivePermissions = {
      schemaVersion: '1.0',
      scopeType: 'EFFECTIVE',
      tenantId: 'lumbini-truck-yatayat-byawasayi-sangh',
      userId: '7',
      role: 'Admin',
      status: 'ACTIVE',
      assignedBranchId: '1',
      branchScope: 'ALL_BRANCHES',
      branchIds: ['*'],
      hasUserOverride: false,
      allow: {
        BillResource: ['CREATE', 'READ', 'UPDATE', 'CANCEL', 'CORRECT', 'PRINT', 'REPRINT'],
        MemberResource: ['CREATE', 'READ', 'UPDATE'],
        ReportResource: ['READ', 'EXPORT'],
        SettingResource: ['READ', 'UPDATE'],
        UserResource: ['CREATE', 'READ', 'UPDATE'],
        VehicleResource: ['CREATE', 'READ', 'UPDATE'],
      },
      deny: {
        BillResource: ['DELETE', 'REPAIR_INVOICE', 'VOID'],
        SettingResource: ['MANAGE_FISCAL_YEAR', 'MANAGE_SMS'],
      },
      requireAudit: ['BillResource:CANCEL'],
    };

    // 1. Legacy-only PermissionResource in /bootstrap yields null so fallback works
    const legacyOnlyBootstrap = normalizeBootstrapPayload(
      {
        user: { id: 7, role: 'Admin', tenantId: lumbiniUser.tenantId, branchId: '23' },
        permissions: legacyPermissionResource,
      },
      lumbiniUser,
    );
    assert.ok(legacyOnlyBootstrap);
    assert.equal(legacyOnlyBootstrap.permissions, null);

    // 2. When both legacy permissions and v1 effectivePermissions are present, v1 wins with denies intact
    const combinedBootstrap = normalizeBootstrapPayload(
      {
        user: { id: 7, role: 'Admin', tenantId: lumbiniUser.tenantId, branchId: '23' },
        permissions: legacyPermissionResource,
        effectivePermissions: lumbiniEffectivePermissions,
      },
      lumbiniUser,
    );
    assert.ok(combinedBootstrap?.permissions);
    assert.equal(combinedBootstrap.permissions.loaded, true);
    assert.equal(combinedBootstrap.permissions.source, 'v1');
    assert.equal(combinedBootstrap.permissions.status, 'ACTIVE');
    for (const route of [
      '/dashboard',
      '/dashboard/billing-new',
      '/dashboard/receipts',
      '/dashboard/members',
      '/dashboard/settings',
      '/dashboard/users',
    ]) {
      assert.equal(canAccessRoute(route, combinedBootstrap.permissions), true, `Expected Admin access to ${route}`);
    }
    assert.equal(evaluatePermission(combinedBootstrap.permissions, { resource: 'BillResource', action: 'DELETE' }), false);
    assert.equal(evaluatePermission(combinedBootstrap.permissions, { resource: 'BillResource', action: 'REPAIR_INVOICE' }), false);
    assert.equal(evaluatePermission(combinedBootstrap.permissions, { resource: 'SettingResource', action: 'MANAGE_SMS' }), false);
    assert.equal(canAccessRoute('/dashboard/vehicle-information', combinedBootstrap.permissions), false);

    // 3. Explicitly INACTIVE v1 policy stays loaded=true and denies access
    const inactiveBootstrap = normalizeBootstrapPayload(
      {
        user: { id: 7, role: 'Admin', tenantId: lumbiniUser.tenantId, branchId: '23' },
        permissions: { ...lumbiniEffectivePermissions, status: 'INACTIVE' },
      },
      lumbiniUser,
    );
    assert.ok(inactiveBootstrap?.permissions);
    assert.equal(inactiveBootstrap.permissions.loaded, true);
    assert.equal(inactiveBootstrap.permissions.status, 'INACTIVE');
    assert.equal(canAccessRoute('/dashboard', inactiveBootstrap.permissions), false);

    // 4. seedBootstrapCaches does not overwrite an existing valid permissions entry when bootstrap.permissions is null or unloaded
    const queryClient = new QueryClient();
    const permKey = permissionsKeys.me(lumbiniUser.id, lumbiniUser.tenantId, lumbiniUser.role);
    queryClient.setQueryData(permKey, combinedBootstrap.permissions);

    seedBootstrapCaches(queryClient, legacyOnlyBootstrap, lumbiniUser);
    assert.deepEqual(queryClient.getQueryData(permKey), combinedBootstrap.permissions);

    seedBootstrapCaches(
      queryClient,
      { ...legacyOnlyBootstrap, permissions: EMPTY_DENY_ALL_PERMISSIONS },
      lumbiniUser,
    );
    assert.deepEqual(queryClient.getQueryData(permKey), combinedBootstrap.permissions);
    queryClient.clear();
  });
});
