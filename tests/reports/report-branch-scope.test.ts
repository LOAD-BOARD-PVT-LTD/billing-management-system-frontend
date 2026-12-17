import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { resolveIncomeReportBranchBehavior, resolveReportBranchScope } from '@/features/reports/utils/report-branch-scope';

const branches = [
  { id: 'branch-1', code: 'NPL', name: 'मुख्य शाखा' },
  { id: 'branch-2', code: 'CHT', name: 'चितवन शाखा' },
];

function permissions(branchIds: string[] = []): NormalizedPermissions {
  return {
    loaded: true,
    source: 'v1',
    schemaVersion: '1.0',
    tenantId: 'tenant-1',
    role: 'User',
    status: 'ACTIVE',
    branchIds,
    allow: { ReportResource: ['READ'] },
    deny: {},
    requireAudit: [],
  };
}

describe('report branch scope', () => {
  it('restricts a User to the assigned branch using branch ids, codes, or names', () => {
    const scope = resolveReportBranchScope({
      user: { id: 'user-1', email: 'user@example.com', role: 'User', branchId: 'branch-1' },
      permissions: permissions(),
      branches,
      isReady: true,
    });
    const assignedReceipt = createTestReceipt('1', { branchName: 'NPL' });
    const otherReceipt = createTestReceipt('2', { branchName: 'चितवन शाखा' });

    assert.equal(scope.status, 'ready');
    assert.equal(scope.branchId, 'branch-1');
    assert.equal(scope.matchesReceipt(assignedReceipt), true);
    assert.equal(scope.matchesReceipt(otherReceipt), false);
    assert.equal(scope.matchesBranch('branch-1'), true);
    assert.equal(scope.matchesBranch(undefined, 'चितवन शाखा'), false);
  });

  it('fails closed when the User has no assigned branch or policy excludes it', () => {
    const missingAssignment = resolveReportBranchScope({
      user: { id: 'user-1', email: 'user@example.com', role: 'User' },
      permissions: permissions(),
      branches,
      isReady: true,
    });
    const excludedByPolicy = resolveReportBranchScope({
      user: { id: 'user-1', email: 'user@example.com', role: 'User', branchId: 'branch-1' },
      permissions: permissions(['branch-2']),
      branches,
      isReady: true,
    });

    assert.equal(missingAssignment.status, 'missing-assignment');
    assert.equal(missingAssignment.matchesReceipt(createTestReceipt('1')), false);
    assert.equal(excludedByPolicy.status, 'not-permitted');
    assert.equal(excludedByPolicy.matchesBranch('branch-1'), false);
  });

  it('does not narrow non-User roles to their profile branch', () => {
    const scope = resolveReportBranchScope({
      user: { id: 'admin-1', email: 'admin@example.com', role: 'Admin', branchId: 'branch-1' },
      permissions: { ...permissions(), role: 'Admin', branchIds: ['*'] },
      branches,
      isReady: true,
    });

    assert.equal(scope.status, 'ready');
    assert.equal(scope.isAssignedBranchUser, false);
    assert.equal(scope.matchesReceipt(createTestReceipt('1', { branchName: 'चितवन शाखा' })), true);
  });

  it('locks income report scope and hides the branch filter for assigned-branch User accounts even if cross-branch filter or URL branch is passed', () => {
    const scope = resolveReportBranchScope({
      user: { id: 'user-1', email: 'user@example.com', role: 'User', branchId: 'branch-2' },
      permissions: permissions(),
      branches,
      isReady: true,
    });

    const behavior = resolveIncomeReportBranchBehavior({
      branchScope: scope,
      canShowCrossBranchFilter: true,
      selectedBranchFilter: 'मुख्य शाखा',
    });

    assert.equal(behavior.showBranchFilter, false);
    assert.equal(behavior.effectiveFilterBranch, 'all');
    assert.equal(behavior.apiBranch, 'चितवन शाखा');
    assert.equal(behavior.headerBranch, 'चितवन शाखा');
    assert.equal(behavior.includeAllBranches, false);
  });

  it('allows Admin cross-branch filtering in income report when policy permits', () => {
    const scope = resolveReportBranchScope({
      user: { id: 'admin-1', email: 'admin@example.com', role: 'Admin', branchId: 'branch-1' },
      permissions: { ...permissions(), role: 'Admin', branchIds: ['*'] },
      branches,
      isReady: true,
    });

    const allBranchesBehavior = resolveIncomeReportBranchBehavior({
      branchScope: scope,
      canShowCrossBranchFilter: true,
      selectedBranchFilter: 'all',
    });
    assert.equal(allBranchesBehavior.showBranchFilter, true);
    assert.equal(allBranchesBehavior.apiBranch, undefined);
    assert.equal(allBranchesBehavior.headerBranch, '');
    assert.equal(allBranchesBehavior.includeAllBranches, true);

    const selectedBehavior = resolveIncomeReportBranchBehavior({
      branchScope: scope,
      canShowCrossBranchFilter: true,
      selectedBranchFilter: 'चितवन शाखा',
    });
    assert.equal(selectedBehavior.apiBranch, 'चितवन शाखा');
    assert.equal(selectedBehavior.headerBranch, 'चितवन शाखा');

    const restrictedAdminBehavior = resolveIncomeReportBranchBehavior({
      branchScope: scope,
      canShowCrossBranchFilter: false,
      selectedBranchFilter: 'all',
    });
    assert.equal(restrictedAdminBehavior.showBranchFilter, false);
  });
});
