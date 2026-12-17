import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import {
  buildInitialUserFormValues,
  clearUserFormFieldError,
  getUserFormErrorMessages,
  UserForm,
} from '@/features/administration/users/components/UserForm';
import {
  buildPolicyInputFromAccessDraft,
  buildUserOverrideInputFromAccessDraft,
  extractUserAccessPermissionsDraft,
} from '@/features/administration/users/components/UserPermissionConfigPanel';
import { userUpdateSchema, parseUser } from '@/features/administration/users/schemas/user.schema';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import {
  computeUserStats,
  filterUserRecords,
  formatLastLogin,
  sortUserRecords,
} from '@/features/administration/users/utils/user-management';
import { UsersTable } from '@/features/administration/users/components/UsersTable';
import { Role } from '@/types/auth';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';

const sampleBranches: BranchRecord[] = [
  {
    id: '10',
    name: 'मुख्य कार्यालय',
    code: 'MAIN',
    address: 'Hetauda',
    phone: '057-520000',
    contactPerson: 'Admin',
    billingEntityIds: [],
    allowManualReceiptAmountOverride: false,
    status: 'ACTIVE',
  },
];

describe('User form validation, role normalization, and modal popup', () => {
  it('clears field errors by deleting keys instead of storing undefined entries that trigger an empty error banner', () => {
    const untouched = clearUserFormFieldError({}, 'name');
    assert.deepEqual(Object.keys(untouched), []);
    assert.deepEqual(getUserFormErrorMessages(untouched), []);

    const partialCleared = clearUserFormFieldError(
      { name: 'नाम आवश्यक छ।', email: 'मान्य इमेल लेख्नुहोस्।' },
      'name',
    );
    assert.deepEqual(Object.keys(partialCleared), ['email']);
    assert.deepEqual(getUserFormErrorMessages(partialCleared), ['मान्य इमेल लेख्नुहोस्।']);

    const fullyCleared = clearUserFormFieldError(partialCleared, 'email');
    assert.deepEqual(Object.keys(fullyCleared), []);
    assert.deepEqual(getUserFormErrorMessages(fullyCleared), []);
  });

  it('normalizes case-variant roles and branch IDs when initializing UserForm for editing', () => {
    const adminUser: UserRecord = {
      id: 'u-1',
      name: 'Nikesh',
      email: 'nikeshmainali@gmail.com',
      role: 'admin',
      status: 'Active',
      branchId: '10',
    };
    const adminValues = buildInitialUserFormValues(adminUser);
    assert.equal(adminValues.role, Role.Admin);
    assert.equal(adminValues.branchId, '10');
    assert.equal(adminValues.status, 'Active');
    assert.equal(
      userUpdateSchema.safeParse({
        ...adminValues,
        password: adminValues.password || undefined,
        confirmPassword: adminValues.confirmPassword || undefined,
      }).success,
      true,
    );

    const operatorValues = buildInitialUserFormValues({
      ...adminUser,
      role: 'OPERATOR',
      status: 'inactive',
    });
    assert.equal(operatorValues.role, Role.Operator);
    assert.equal(operatorValues.status, 'Inactive');
  });

  it('does not show "सेभ गर्नुअघि यी विवरण मिलाउनुहोस्।" banner on initial render in create or edit mode', () => {
    const createHtml = renderComponentHtml(
      createElement(UserForm, {
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertExcludesText(createHtml, 'सेभ गर्नुअघि यी विवरण मिलाउनुहोस्।');
    assertContainsText(createHtml, 'प्रयोगकर्ता सिर्जना');

    const editHtml = renderComponentHtml(
      createElement(UserForm, {
        user: {
          id: 'u-2',
          name: 'nikesh',
          email: 'nikeshmainali@gmail.com',
          role: 'user',
          status: 'Active',
          branchId: '10',
        },
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        onSubmit: async () => {},
        onUpdate: async () => {},
        onCancel: () => {},
      }),
    );
    assertExcludesText(editHtml, 'सेभ गर्नुअघि यी विवरण मिलाउनुहोस्।');
    assertContainsText(editHtml, 'परिवर्तन सेभ गर्नुहोस्');
  });

  it('renders Create User and Edit User forms inline inside UsersPage while hiding the user list', () => {
    const source = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(source.includes('{isFormViewOpen ? ('));
    assert.ok(source.includes('<Card className="overflow-hidden">'));
    assert.ok(source.includes('<UserForm'));
    assert.ok(source.includes('सूचीमा फर्कनुहोस्'));
    assert.equal(source.includes('open={formDialogOpen}'), false);
    assert.equal(source.includes('open={isFormViewOpen}'), false);

    const listBranchStart = source.indexOf(') : (');
    const formBranchSource = source.slice(source.indexOf('{isFormViewOpen ? ('), listBranchStart);
    assert.equal(formBranchSource.includes('<UserFilters'), false);
    assert.equal(formBranchSource.includes('<UsersTable'), false);
    assert.equal(formBranchSource.includes('<DataTablePagination'), false);

    assert.ok(source.includes('reloadBranches()'));
    assert.ok(source.includes('handleRefresh'));
    assert.equal(source.includes('stats.thirdRoleLabel'), false);
    assert.ok(source.includes('[Role.Admin, Role.User]'));

    const userFormSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UserForm.tsx');
    assert.equal(userFormSource.includes("label: 'Operator'"), false);
    assert.equal(userFormSource.includes("label: 'Cashier'"), false);

    const useUsersSource = readWorkspaceFile('features', 'administration', 'users', 'hooks', 'useUsers.ts');
    assert.ok(useUsersSource.includes("useCan('UserResource', 'READ')"));
    assert.ok(useUsersSource.includes('enabled,'));
  });

  it('computes user KPI stats, parses typed search tokens, sorts columns, and formats lastLoginAt', () => {
    const users: UserRecord[] = [
      { id: '1', name: 'Hotline', email: 'pnyhetauda@gmail.com', role: 'User', status: 'Active', branchId: '1', branchName: 'Main Branch', lastLoginAt: '2026-11-11T15:39:00' },
      { id: '2', name: 'Admin User', email: 'admin@sangh.com', role: 'Admin', status: 'Active', branchId: '2', branchName: 'मुख्य कार्यालय हेटौंडा', lastLoginAt: '2026-08-25T11:32:00' },
      { id: '3', name: 'उपेन्द्र खतिवडा', email: 'nybs2036@gmail.com', role: 'Operator', status: 'Inactive', branchId: '2', branchName: 'मुख्य कार्यालय हेटौंडा', lastLoginAt: null },
    ];

    const stats = computeUserStats(users);
    assert.equal(stats.total, 3);
    assert.equal(stats.active, 2);
    assert.equal(stats.inactive, 1);
    assert.equal(stats.admins, 1);
    assert.equal(stats.standardUsers, 1);
    assert.equal(stats.thirdRoleCount, 1);
    assert.equal(stats.thirdRoleLabel, 'Operator प्रयोगकर्ता');

    const viewerStats = computeUserStats([
      ...users.slice(0, 2),
      { id: '4', name: 'Viewer Account', email: 'viewer@sangh.com', role: 'Viewer', status: 'Active', branchId: '1', branchName: 'Main Branch' },
    ]);
    assert.equal(viewerStats.thirdRoleCount, 1);
    assert.equal(viewerStats.thirdRoleLabel, 'Viewer प्रयोगकर्ता');

    // Typed search tokens: role:admin, status:inactive, branch:main
    assert.deepEqual(
      filterUserRecords(users, { search: 'role:admin', role: 'all', status: 'all', branch: 'all' }).map((u) => u.id),
      ['2'],
    );
    assert.deepEqual(
      filterUserRecords(users, { search: 'status:inactive', role: 'all', status: 'all', branch: 'all' }).map((u) => u.id),
      ['3'],
    );
    assert.deepEqual(
      filterUserRecords(users, { search: 'branch:main status:active', role: 'all', status: 'all', branch: 'all' }).map((u) => u.id),
      ['1'],
    );
    assert.deepEqual(
      filterUserRecords(users, { search: '', role: 'all', status: 'active', branch: '2' }).map((u) => u.id),
      ['2'],
    );

    // Sorting by lastLogin descending puts latest login first and null last
    assert.deepEqual(
      sortUserRecords(users, 'lastLogin', 'desc').map((u) => u.id),
      ['1', '2', '3'],
    );
    assert.equal(formatLastLogin(null, 'कहिल्यै लगइन छैन'), 'कहिल्यै लगइन छैन');
    assert.ok(formatLastLogin('2026-08-25T11:32:00', 'कहिल्यै लगइन छैन').includes('2026'));

    // parseUser extracts lastLoginAt from inner_content and external_content
    const parsedFromInner = parseUser({
      id: 9,
      resource_name: 'UserResource',
      inner_content: {
        name: 'Test',
        email: 'test@example.com',
        role: 'User',
        status: 'Active',
        branchId: 1,
        lastLoginAt: '2026-11-18T12:35:00Z',
      },
      external_content: null,
    });
    assert.equal(parsedFromInner.lastLoginAt, '2026-11-18T12:35:00Z');

    // UsersTable renders all expected headings and never-logged-in fallback
    const tableHtml = renderComponentHtml(
      createElement(UsersTable, {
        users,
        isLoading: false,
        sortKey: 'name',
        sortDirection: null,
        onSortChange: () => {},
        onView: () => {},
        onEdit: () => {},
        onToggleStatus: () => {},
      }),
    );
    assertContainsText(tableHtml, 'पछिल्लो लगइन');
    assertContainsText(tableHtml, 'कहिल्यै लगइन छैन');
    assertContainsText(tableHtml, 'ROLE');
    assertContainsText(tableHtml, 'कार्य');
  });

  it('renders इमेल, नाम, पासवर्ड, भूमिका (Role), and शाखा (Branch) inside the Profile tab in create and edit modes', () => {
    const createHtml = renderComponentHtml(
      createElement(UserForm, {
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );

    assertContainsText(createHtml, 'प्रोफाइल');
    assertContainsText(createHtml, 'पहुँच');
    assertContainsText(createHtml, 'इमेल');
    assertContainsText(createHtml, 'नाम');
    assertContainsText(createHtml, 'पासवर्ड');
    assertContainsText(createHtml, 'भूमिका (Role)');
    assertContainsText(createHtml, 'शाखा (Branch)');

    const editHtml = renderComponentHtml(
      createElement(UserForm, {
        user: {
          id: 'u-edit',
          name: 'Ram Thapa',
          email: 'ram@example.org',
          role: 'Operator',
          status: 'Active',
          branchId: '10',
        },
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        onSubmit: async () => {},
        onUpdate: async () => {},
        onCancel: () => {},
      }),
    );

    assertContainsText(editHtml, 'इमेल');
    assertContainsText(editHtml, 'नाम');
    assertContainsText(editHtml, 'पासवर्ड');
    assertContainsText(editHtml, 'भूमिका (Role)');
    assertContainsText(editHtml, 'शाखा (Branch)');
  });

  it('renders Invoice-repair-access and Vehicle Change cleanly inside the Access tab', () => {
    const accessHtml = renderComponentHtml(
      createElement(UserForm, {
        user: {
          id: 'u-acc',
          name: 'Operator One',
          email: 'op@example.org',
          role: 'Operator',
          status: 'Active',
          branchId: '10',
        },
        defaultTab: 'access',
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        tenantId: 'loadboard-sthaniya',
        permissionPolicies: [
          {
            id: 'pol-op',
            schemaVersion: '1.0',
            tenantId: 'loadboard-sthaniya',
            role: 'Operator',
            status: 'ACTIVE',
            branchIds: ['10'],
            allow: {
              BillResource: ['READ', 'UPDATE', 'REPAIR_INVOICE'],
              VehicleResource: ['READ', 'CONFIRM_NUMBER_CHANGE'],
            },
            deny: {
              BillResource: ['DELETE'],
            },
            requireAudit: ['BillResource:REPAIR_INVOICE', 'VehicleResource:CONFIRM_NUMBER_CHANGE'],
          },
        ],
        onSubmit: async () => {},
        onUpdate: async () => {},
        onCancel: () => {},
      }),
    );

    assertContainsText(accessHtml, 'रसिद सुधार पहुँच');
    assertContainsText(accessHtml, 'सवारी नम्बर परिवर्तन पुष्टि');
    assertContainsText(accessHtml, 'सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार दिनुहोस्');
    assertContainsText(accessHtml, 'हेर्ने (Read)');
    assertContainsText(accessHtml, 'सुधार (Update)');
    assertContainsText(accessHtml, 'रद्द (Void)');
    assertContainsText(accessHtml, 'हटाउने (Delete)');
    assertContainsText(accessHtml, 'मुख्य कार्यालय');
    assertExcludesText(accessHtml, 'PermissionResource');
    assertExcludesText(accessHtml, 'VehicleResource:CONFIRM_NUMBER_CHANGE');

    const usersPageSource = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(usersPageSource.includes('useRolePermissionPolicy'));
    assert.ok(usersPageSource.includes('getRolePolicy'));
    assert.equal(usersPageSource.includes('endpoints.resources.permission'), false);
    assert.equal(usersPageSource.includes('PermissionResource अद्यावधिक भयो'), false);
  });

  it('extracts and builds PermissionResource payloads for Invoice-repair-access and Vehicle Change while preserving unrelated resources', () => {
    const existingPolicy = {
      id: 'pol-11',
      schemaVersion: '1.0',
      tenantId: 'loadboard-sthaniya',
      role: 'Operator',
      status: 'ACTIVE' as const,
      branchIds: ['10'],
      allow: {
        BillResource: ['CREATE', 'READ', 'PRINT', 'DELETE'],
        MemberResource: ['READ', 'UPDATE'],
        ReportResource: ['READ'],
        VehicleResource: ['READ', 'BLACKLIST'],
      },
      deny: {
        BillResource: ['DELETE'],
      },
      requireAudit: ['MemberResource:CHANGE_OWNER'],
    };

    const extracted = extractUserAccessPermissionsDraft(existingPolicy, '10');
    assert.equal(extracted.invoiceRepair.read, true);
    assert.equal(extracted.invoiceRepair.update, false);
    assert.equal(extracted.invoiceRepair.void, false);
    // Explicit deny overrides allow for BillResource:DELETE
    assert.equal(extracted.invoiceRepair.delete, false);
    assert.equal(extracted.invoiceRepair.scope, 'branch');
    assert.equal(extracted.invoiceRepair.branchId, '10');
    assert.equal(extracted.vehicleChange.confirmNumberChange, false);

    // Turning Read OFF forces Update, Void, and Delete OFF in built policy payload
    const readOffPayload = buildPolicyInputFromAccessDraft(
      existingPolicy,
      {
        ...extracted,
        dirty: true,
        invoiceRepair: {
          ...extracted.invoiceRepair,
          read: false,
          update: true,
          void: true,
          delete: true,
          scope: 'organization',
        },
        vehicleChange: {
          confirmNumberChange: true,
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'Operator', fallbackBranchId: '10' },
    );

    assert.deepEqual(readOffPayload.branchIds, []);
    assert.deepEqual(readOffPayload.allow.BillResource, ['CREATE', 'PRINT']);
    assert.deepEqual([...(readOffPayload.deny.BillResource ?? [])].sort(), ['DELETE', 'READ']);
    assert.deepEqual(readOffPayload.allow.MemberResource, ['READ', 'UPDATE']);
    assert.deepEqual(readOffPayload.allow.ReportResource, ['READ']);
    assert.deepEqual(readOffPayload.allow.VehicleResource, ['READ', 'BLACKLIST', 'CONFIRM_NUMBER_CHANGE']);
    assert.ok(readOffPayload.requireAudit.includes('MemberResource:CHANGE_OWNER'));
    assert.ok(readOffPayload.requireAudit.includes('VehicleResource:CONFIRM_NUMBER_CHANGE'));
    assert.equal(readOffPayload.requireAudit.includes('BillResource:REPAIR_INVOICE'), false);

    // Granting Update + Void + Delete with branch scope updates allow/deny/requireAudit cleanly
    const fullRepairPayload = buildPolicyInputFromAccessDraft(
      existingPolicy,
      {
        ...extracted,
        dirty: true,
        invoiceRepair: {
          read: true,
          update: true,
          void: true,
          delete: true,
          scope: 'branch',
          branchId: '10',
          preservedMultiBranchIds: [],
        },
        vehicleChange: {
          confirmNumberChange: false,
        },
      },
      { tenantId: 'loadboard-sthaniya', role: 'Operator', fallbackBranchId: '10' },
    );

    assert.deepEqual(fullRepairPayload.branchIds, [10]);
    assert.ok(fullRepairPayload.allow.BillResource?.includes('CREATE'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('PRINT'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('READ'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('UPDATE'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('CORRECT'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('REPAIR_INVOICE'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('VOID'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('CANCEL'));
    assert.ok(fullRepairPayload.allow.BillResource?.includes('DELETE'));
    assert.equal(fullRepairPayload.deny.BillResource, undefined);
    assert.ok(fullRepairPayload.requireAudit.includes('BillResource:CORRECT'));
    assert.ok(fullRepairPayload.requireAudit.includes('BillResource:REPAIR_INVOICE'));
    assert.ok(fullRepairPayload.requireAudit.includes('BillResource:VOID'));
    assert.ok(fullRepairPayload.requireAudit.includes('BillResource:CANCEL'));
    assert.ok(fullRepairPayload.requireAudit.includes('BillResource:DELETE'));
    assert.deepEqual(fullRepairPayload.allow.MemberResource, ['READ', 'UPDATE']);
    assert.deepEqual(fullRepairPayload.allow.VehicleResource, ['READ', 'BLACKLIST']);
  });

  it('builds per-user override payloads, defaults branch users to यो शाखा, and renders per-user reset/extra modules UI', () => {
    const baselineUserPolicy = {
      id: '24',
      schemaVersion: '1.0',
      tenantId: 'loadboard-sthaniya',
      role: 'User',
      status: 'ACTIVE' as const,
      branchIds: [],
      allow: {
        BillResource: ['CREATE'],
        MemberResource: ['READ', 'UPDATE', 'CREATE'],
        ReportResource: ['READ'],
      },
      deny: {
        BillResource: ['READ', 'DELETE'],
      },
      requireAudit: [],
    };

    const baselineDraft = extractUserAccessPermissionsDraft(baselineUserPolicy, '3');
    assert.equal(baselineDraft.invoiceRepair.read, false);
    // Branch User with empty role branchIds defaults to OWN_BRANCH ('branch'), NOT 'organization'
    assert.equal(baselineDraft.invoiceRepair.scope, 'branch');
    assert.equal(baselineDraft.invoiceRepair.branchId, '3');

    // Enabling Read (Own Branch) + Report Export creates a surgical user override
    const ownBranchOverride = buildUserOverrideInputFromAccessDraft(
      baselineUserPolicy,
      null,
      {
        ...baselineDraft,
        dirty: true,
        invoiceRepair: {
          ...baselineDraft.invoiceRepair,
          read: true,
          scope: 'branch',
          branchId: '3',
        },
        extraActions: {
          ...(baselineDraft.extraActions ?? {}),
          'ReportResource:EXPORT': true,
          'MemberResource:UPDATE': false,
        },
      },
      { assignedBranchId: '3' },
    );

    assert.equal(ownBranchOverride.branchScope, 'OWN_BRANCH');
    assert.deepEqual(ownBranchOverride.branchIds, [3]);
    assert.deepEqual(ownBranchOverride.allow.BillResource, ['READ']);
    assert.deepEqual(ownBranchOverride.allow.ReportResource, ['EXPORT']);
    assert.deepEqual(ownBranchOverride.deny.MemberResource, ['UPDATE']);
    assert.equal(ownBranchOverride.deny.BillResource, undefined);

    // Selecting organization scope emits ALL_BRANCHES + ['*']
    const orgScopeOverride = buildUserOverrideInputFromAccessDraft(
      baselineUserPolicy,
      null,
      {
        ...baselineDraft,
        dirty: true,
        invoiceRepair: {
          ...baselineDraft.invoiceRepair,
          read: true,
          scope: 'organization',
          branchId: '3',
        },
      },
      { assignedBranchId: '3' },
    );
    assert.equal(orgScopeOverride.branchScope, 'ALL_BRANCHES');
    assert.deepEqual(orgScopeOverride.branchIds, ['*']);

    // Per-user UI shows custom badge, reset button, and extra module controls
    const perUserHtml = renderComponentHtml(
      createElement(UserForm, {
        user: {
          id: '2',
          name: 'Branch Staff',
          email: 'test@gmail.com',
          role: 'User',
          status: 'Active',
          branchId: '3',
        },
        defaultTab: 'access',
        isSaving: false,
        branches: sampleBranches,
        isLoadingBranches: false,
        branchesError: null,
        tenantId: 'loadboard-sthaniya',
        userPermissionResolution: {
          tenantId: 'loadboard-sthaniya',
          userId: '2',
          role: 'User',
          assignedBranchId: '3',
          hasUserOverride: true,
          rolePolicy: baselineUserPolicy,
          userOverride: {
            schemaVersion: '1.0',
            tenantId: 'loadboard-sthaniya',
            userId: '2',
            role: 'User',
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
        },
        onResetPermissions: async () => {},
        onSubmit: async () => {},
        onUpdate: async () => {},
        onCancel: () => {},
      }),
    );

    assertContainsText(perUserHtml, 'व्यक्तिगत अनुमति');
    assertContainsText(perUserHtml, 'भूमिकाको डिफल्टमा फर्काउनुहोस्');
    assertContainsText(perUserHtml, 'अतिरिक्त मोड्युल पहुँच');
    assertContainsText(perUserHtml, 'रिपोर्ट पहुँच');
  });
});
