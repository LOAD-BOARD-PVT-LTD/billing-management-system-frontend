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

  it('renders both Create User and Edit User forms inside a modal Dialog popup in UsersPage', () => {
    const source = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(source.includes('<Dialog'));
    assert.ok(source.includes('open={formDialogOpen}'));
    assert.ok(source.includes('<DialogContent'));
    assert.ok(source.includes('<UserForm'));
    assert.equal(source.includes('{(createOpen || editingUser) && (\n        <Card'), false);
    assert.ok(source.includes('reloadBranches()'));
    assert.ok(source.includes('handleRefresh'));
    assert.ok(source.includes('stats.thirdRoleLabel'));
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
});
