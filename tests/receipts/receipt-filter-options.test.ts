import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildReceiptFilterOptions,
  matchesReceiptBranchFilter,
  matchesReceiptUserFilter,
  resolveReceiptApiUserFilter,
  formatReceiptBranchOptionLabel,
} from '@/features/receipts/utils/receipt-filter-options';
import { createTestReceipt } from '@/tests/helpers/fixtures';

describe('Receipt filter options (branches & users)', () => {
  it('displays all 6 system Sakhas and all system users even when receipts only exist for 3 Sakhas and 2 users', () => {
    const systemBranches = [
      { name: 'मुख्य कार्यालय (हेटौंडा)' },
      { name: 'चितवन शाखा' },
      { name: 'परासी शाखा' },
      { name: 'काठमाडौं शाखा' },
      { name: 'पोखरा शाखा' },
      { name: 'वीरगञ्ज शाखा' },
    ];
    const systemUsers = [
      { name: 'Admin', email: 'admin@narayanisangh.com' },
      { name: 'Chitwan Operator', email: 'chitwan@narayanisangh.com' },
      { name: 'Pokhara Operator', email: 'pokhara@narayanisangh.com' },
      { name: 'Birgunj Operator', email: 'birgunj@narayanisangh.com' },
    ];
    const receipts = [
      createTestReceipt('1', { branchName: 'मुख्य कार्यालय (हेटौंडा)', userName: 'Admin' }),
      createTestReceipt('2', { branchName: 'चितवन शाखा', userName: 'Chitwan Operator' }),
      createTestReceipt('3', { branchName: 'परासी शाखा', userName: 'Admin' }),
    ];

    const result = buildReceiptFilterOptions(receipts, systemBranches, systemUsers);

    assert.equal(result.branches.length, 6);
    for (const branch of systemBranches) {
      assert.ok(result.branches.includes(branch.name), `Missing branch: ${branch.name}`);
    }

    assert.equal(result.users.length, 4);
    for (const user of systemUsers) {
      assert.ok(result.users.includes(user.name), `Missing user: ${user.name}`);
    }
  });

  it('populates options cleanly when there are zero receipts', () => {
    const result = buildReceiptFilterOptions(
      [],
      [{ name: 'Hetauda' }, { name: 'Chitwan' }],
      [{ name: 'Operator One', email: 'op1@example.com' }],
    );

    assert.deepEqual(result.branches, ['Chitwan', 'Hetauda']);
    assert.deepEqual(result.users, ['Operator One']);
  });

  it('keeps active systemBranches exclusively when configured and falls back to receipt values when systemBranches is empty', () => {
    const withSystem = buildReceiptFilterOptions(
      [
        createTestReceipt('1', { branchName: 'hetauda', userName: 'admin' }),
        createTestReceipt('2', { branchName: 'Legacy Branch', userName: 'Legacy Operator' }),
      ],
      [{ name: 'Hetauda' }],
      [{ name: 'Admin', email: 'admin@example.com' }],
    );

    assert.deepEqual(withSystem.branches, ['Hetauda']);
    assert.deepEqual(withSystem.users, ['Admin', 'Legacy Operator']);

    const withoutSystem = buildReceiptFilterOptions(
      [
        createTestReceipt('1', { branchName: 'Hetauda', userName: 'admin' }),
        createTestReceipt('2', { branchName: 'Legacy Branch', userName: 'Legacy Operator' }),
      ],
      [],
      [{ name: 'Admin', email: 'admin@example.com' }],
    );
    assert.deepEqual(withoutSystem.branches, ['Hetauda', 'Legacy Branch']);
  });

  it('excludes empty strings and placeholder dashes from dropdown values', () => {
    const result = buildReceiptFilterOptions(
      [
        createTestReceipt('1', { branchName: '—', userName: '' }),
        createTestReceipt('2', { branchName: '   ', userName: '—' }),
      ],
      [{ name: '' }, { name: 'Valid Sakha' }],
      [{ name: '', email: '' }, { name: 'Valid User', email: 'valid@example.com' }],
    );

    assert.deepEqual(result.branches, ['Valid Sakha']);
    assert.deepEqual(result.users, ['Valid User']);
  });

  it('prevents duplicate email/name user options and matches receipts created with either display name or email', () => {
    const systemUsers = [
      { name: 'Sita Sharma', email: 'sita@narayanisangh.com' },
    ];
    const receiptWithEmail = createTestReceipt('1', { userName: 'sita@narayanisangh.com' });
    const receiptWithName = createTestReceipt('2', { userName: 'Sita Sharma' });

    const options = buildReceiptFilterOptions([receiptWithEmail, receiptWithName], [], systemUsers);
    assert.deepEqual(options.users, ['Sita Sharma']);

    assert.equal(matchesReceiptUserFilter(receiptWithEmail, 'Sita Sharma', systemUsers), true);
    assert.equal(matchesReceiptUserFilter(receiptWithName, 'Sita Sharma', systemUsers), true);
    assert.equal(matchesReceiptUserFilter(receiptWithEmail, 'all', systemUsers), true);
    assert.equal(matchesReceiptUserFilter(receiptWithEmail, 'Other User', systemUsers), false);
  });

  it('matches receipt branch filters case-insensitively and handles "all"', () => {
    assert.equal(matchesReceiptBranchFilter('चितवन शाखा', 'all'), true);
    assert.equal(matchesReceiptBranchFilter('Hetauda ', 'hetauda'), true);
    assert.equal(matchesReceiptBranchFilter('Chitwan', 'Pokhara'), false);
  });

  it('scopes receipt user options to the selected branch when a branch is selected and shows all users for all', () => {
    const systemBranches = [
      { id: 'b1', name: 'मुख्य कार्यालय' },
      { id: 'b2', name: 'चितवन शाखा' },
    ];
    const systemUsers = [
      { name: 'Admin', email: 'admin@sangh.com', branchId: 'b1', branchName: 'मुख्य कार्यालय' },
      { name: 'Chitwan Staff', email: 'chitwan@sangh.com', branchId: 'b2', branchName: 'चितवन शाखा' },
    ];
    const receipts = [
      createTestReceipt('1', { branchName: 'चितवन शाखा', userName: 'Chitwan Staff' }),
      createTestReceipt('2', { branchName: 'मुख्य कार्यालय', userName: 'Admin' }),
    ];

    const allOptions = buildReceiptFilterOptions(receipts, systemBranches, systemUsers, 'all');
    assert.deepEqual(allOptions.users, ['Admin', 'Chitwan Staff']);

    const chitwanOptions = buildReceiptFilterOptions(receipts, systemBranches, systemUsers, 'चितवन शाखा');
    assert.deepEqual(chitwanOptions.users, ['Chitwan Staff']);
  });

  it('includes server filterOptions branches/users across pages and resolves display names to email keys when filtering', () => {
    const systemBranches = [{ id: '1', name: 'Main Branch' }];
    const systemUsers = [
      { name: 'nabina', email: 'nabina@gmail.com' },
      { name: 'nikesh', email: 'nikesh@gmail.com' },
    ];
    const serverFilterOptions = {
      branches: ['Loadboard sthaniya', 'Main Branch', 'Checking Test'],
      users: ['nabina@gmail.com', 'nikesh', 'LODBOD', 'admin@narayanisangh.com'],
    };

    const options = buildReceiptFilterOptions([], systemBranches, systemUsers, 'all', serverFilterOptions);
    assert.deepEqual(options.branches, ['Main Branch']);
    assert.ok(options.users.includes('nabina@gmail.com'));
    assert.ok(options.users.includes('LODBOD'));
    assert.ok(options.users.includes('admin@narayanisangh.com'));
    assert.equal(options.users.includes('nabina'), true);

    assert.equal(resolveReceiptApiUserFilter('nabina@gmail.com', systemUsers, serverFilterOptions.users), 'nabina@gmail.com');
    assert.equal(resolveReceiptApiUserFilter('nabina', systemUsers, serverFilterOptions.users), 'nabina@gmail.com');
    assert.equal(resolveReceiptApiUserFilter('all', systemUsers, serverFilterOptions.users), undefined);
  });

  it('excludes INACTIVE system branches from dropdown options while formatting inactive labels cleanly', () => {
    const branches = [
      { id: '1', name: 'Main Branch', status: 'ACTIVE' as const },
      { id: '2', name: 'Checking Test', status: 'INACTIVE' as const },
    ];
    const options = buildReceiptFilterOptions([], branches, [], 'all', {
      branches: ['Main Branch', 'Checking Test'],
      users: [],
    });

    assert.deepEqual(options.branches, ['Main Branch']);
    assert.equal(formatReceiptBranchOptionLabel('Main Branch', branches), 'Main Branch');
    assert.equal(formatReceiptBranchOptionLabel('Checking Test', branches), 'Checking Test (निष्क्रिय)');
    assert.equal(formatReceiptBranchOptionLabel('checking test', branches), 'checking test (निष्क्रिय)');
  });

  it('filters inactive system branches without receipts and canonicalizes branch codes/IDs from server filterOptions (#68)', () => {
    const branches = [
      { id: '1', code: 'MAIN', name: 'Main Branch', status: 'ACTIVE' as const, isActive: true },
      { id: '2', code: 'CIT', name: 'Chitwan', status: 'ACTIVE' as const, isActive: true },
      { id: '3', code: 'OLD', name: 'Old Inactive', status: 'INACTIVE' as const, isActive: false },
    ];
    const options = buildReceiptFilterOptions(
      [createTestReceipt('1', { branchName: 'CIT' })],
      branches,
      [],
      'all',
      {
        branches: ['MAIN', '1', 'Main  Branch', '2'],
        users: [],
      },
    );

    assert.deepEqual(options.branches, ['Chitwan', 'Main Branch']);
  });
});
