import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import { hasBranchAccess } from '@/features/permissions/utils/permission-helpers';
import { isAdminOrSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import { hasReceiptScopeAccess, resolveReceiptBranchTokens } from '@/features/receipts/utils/receipt-permissions';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { User } from '@/types/auth';

type BranchLookupEntry = Pick<BranchRecord, 'id' | 'code' | 'name'>;

export type ReportBranchScopeStatus = 'loading' | 'ready' | 'missing-assignment' | 'not-permitted';

export interface ReportBranchScope {
  status: ReportBranchScopeStatus;
  isAssignedBranchUser: boolean;
  branchId?: string;
  branchName?: string;
  message?: string;
  matchesReceipt: (receipt: ReceiptRecord) => boolean;
  matchesBranch: (branchId?: string, branchName?: string) => boolean;
}

function normalizeToken(value: string | number | null | undefined): string {
  return String(value ?? '').trim().toLocaleLowerCase();
}

function expandBranchTokens(
  candidates: ReadonlyArray<string | number | null | undefined>,
  branches: readonly BranchLookupEntry[],
): Set<string> {
  const tokens = new Set(candidates.map(normalizeToken).filter(Boolean));
  for (const branch of branches) {
    const branchTokens = [branch.id, branch.code, branch.name].map(normalizeToken).filter(Boolean);
    if (branchTokens.some((token) => tokens.has(token))) {
      branchTokens.forEach((token) => tokens.add(token));
    }
  }
  return tokens;
}

function tokensIntersect(first: ReadonlySet<string>, second: ReadonlySet<string>): boolean {
  for (const token of first) {
    if (second.has(token)) return true;
  }
  return false;
}

function createScope(
  status: ReportBranchScopeStatus,
  isAssignedBranchUser: boolean,
  branchId: string | undefined,
  branchName: string | undefined,
  assignedTokens: ReadonlySet<string>,
  permissions: NormalizedPermissions | null | undefined,
  branches: readonly BranchLookupEntry[],
  message?: string,
): ReportBranchScope {
  const ready = status === 'ready';
  return {
    status,
    isAssignedBranchUser,
    ...(branchId ? { branchId } : {}),
    ...(branchName ? { branchName } : {}),
    ...(message ? { message } : {}),
    matchesReceipt: (receipt) => {
      if (!ready) return false;
      if (!isAssignedBranchUser) return true;
      const scopedPermissions = permissions && !permissions.assignedBranchId && branchId
        ? { ...permissions, assignedBranchId: branchId }
        : permissions;
      if (!hasReceiptScopeAccess(receipt, scopedPermissions, branches)) return false;
      return tokensIntersect(resolveReceiptBranchTokens(receipt, branches), assignedTokens);
    },
    matchesBranch: (candidateBranchId, candidateBranchName) => {
      if (!ready) return false;
      if (!isAssignedBranchUser) return true;
      const candidateTokens = expandBranchTokens([candidateBranchId, candidateBranchName], branches);
      if (!tokensIntersect(candidateTokens, assignedTokens)) return false;
      if (!permissions || permissions.branchIds.length === 0 || permissions.branchIds.includes('*')) {
        return true;
      }
      return permissions.branchIds.some((allowed) => (
        hasBranchAccess(permissions, allowed)
        && tokensIntersect(expandBranchTokens([allowed], branches), candidateTokens)
      ));
    },
  };
}

export function resolveReportBranchScope(params: {
  user: User | null | undefined;
  permissions: NormalizedPermissions | null | undefined;
  branches: readonly BranchLookupEntry[];
  isReady: boolean;
}): ReportBranchScope {
  const { user, permissions, branches, isReady } = params;
  const isAssignedBranchUser = !isAdminOrSuperAdminRole(user?.role);
  if (!isReady || !user || !permissions?.loaded) {
    return createScope('loading', isAssignedBranchUser, undefined, undefined, new Set(), permissions, branches);
  }
  if (permissions.status !== 'ACTIVE') {
    return createScope(
      'not-permitted',
      isAssignedBranchUser,
      undefined,
      undefined,
      new Set(),
      permissions,
      branches,
      'तपाईंको अनुमति नीतिले रिपोर्ट हेर्न अनुमति दिएको छैन।',
    );
  }

  if (!isAssignedBranchUser) {
    return createScope('ready', false, undefined, undefined, new Set(), permissions, branches);
  }

  const assignedBranchId = user.branchId?.trim();
  if (!assignedBranchId) {
    return createScope(
      'missing-assignment',
      true,
      undefined,
      undefined,
      new Set(),
      permissions,
      branches,
      'तपाईंको खातामा शाखा तोकिएको छैन। प्रशासकसँग सम्पर्क गर्नुहोस्।',
    );
  }

  const assignedBranch = branches.find((branch) => (
    [branch.id, branch.code, branch.name].some((value) => normalizeToken(value) === normalizeToken(assignedBranchId))
  ));
  const assignedTokens = expandBranchTokens(
    [assignedBranchId, user.branchName, assignedBranch?.id, assignedBranch?.code, assignedBranch?.name],
    branches,
  );
  const policyAllowsBranch = permissions.branchIds.length === 0
    || permissions.branchIds.includes('*')
    || permissions.branchIds.some((allowed) => (
      tokensIntersect(expandBranchTokens([allowed], branches), assignedTokens)
    ));

  if (!policyAllowsBranch) {
    return createScope(
      'not-permitted',
      true,
      assignedBranch?.id ?? assignedBranchId,
      assignedBranch?.name ?? user.branchName ?? assignedBranchId,
      assignedTokens,
      permissions,
      branches,
      'तपाईंको अनुमति नीतिले तोकिएको शाखामा रिपोर्ट हेर्न अनुमति दिएको छैन।',
    );
  }

  return createScope(
    'ready',
    true,
    assignedBranch?.id ?? assignedBranchId,
    assignedBranch?.name ?? user.branchName ?? assignedBranchId,
    assignedTokens,
    permissions,
    branches,
  );
}

export interface IncomeReportBranchBehavior {
  showBranchFilter: boolean;
  effectiveFilterBranch: string;
  apiBranch: string | undefined;
  headerBranch: string;
  includeAllBranches: boolean;
}

/**
 * Computes branch visibility and effective API/UI scope for the Income Report page.
 */
export function resolveIncomeReportBranchBehavior(params: {
  branchScope: Pick<ReportBranchScope, 'isAssignedBranchUser' | 'branchId' | 'branchName'>;
  canShowCrossBranchFilter: boolean;
  selectedBranchFilter: string;
}): IncomeReportBranchBehavior {
  const { branchScope, canShowCrossBranchFilter, selectedBranchFilter } = params;
  if (branchScope.isAssignedBranchUser) {
    const assignedBranch = branchScope.branchName?.trim() || branchScope.branchId?.trim() || undefined;
    return {
      showBranchFilter: false,
      effectiveFilterBranch: 'all',
      apiBranch: assignedBranch,
      headerBranch: branchScope.branchName?.trim() ?? '',
      includeAllBranches: false,
    };
  }

  return {
    showBranchFilter: canShowCrossBranchFilter,
    effectiveFilterBranch: selectedBranchFilter,
    apiBranch: selectedBranchFilter !== 'all' ? selectedBranchFilter : undefined,
    headerBranch: selectedBranchFilter === 'all' ? '' : selectedBranchFilter,
    includeAllBranches: true,
  };
}
