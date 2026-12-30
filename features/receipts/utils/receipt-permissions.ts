import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type {
  NormalizedPermissions,
  PermissionAction,
} from '@/features/permissions/types/permission.types';
import { isAdminOrSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import {
  canAny,
  evaluatePermission,
  isOrgWideBranchScope,
} from '@/features/permissions/utils/permission-helpers';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { User } from '@/types/auth';

const RECEIPT_UPDATE_ACTIONS: readonly PermissionAction[] = ['UPDATE', 'CORRECT', 'REPAIR_INVOICE'];
const RECEIPT_VOID_ACTIONS: readonly PermissionAction[] = ['VOID', 'CANCEL'];
const RECEIPT_DELETE_ACTIONS: readonly PermissionAction[] = ['DELETE'];

export type ReceiptActionAccess = {
  canRead: boolean;
  canUpdate: boolean;
  canVoid: boolean;
  canDelete: boolean;
  canSendSms: boolean;
  inActionBranch: boolean;
};

type BranchLookupEntry = Pick<BranchRecord, 'id' | 'code' | 'name'>;

function normalizeToken(value: string | number | null | undefined): string {
  return String(value ?? '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function addBranchEntryTokens(tokens: Set<string>, branch: Partial<BranchLookupEntry>): void {
  const candidates = [branch.id, branch.code, branch.name];
  for (const candidate of candidates) {
    const normalized = normalizeToken(candidate);
    if (normalized) tokens.add(normalized);
  }
}

function expandTokensWithBranches(
  rawCandidates: ReadonlyArray<string | number | null | undefined>,
  branches: readonly BranchLookupEntry[],
): Set<string> {
  const tokens = new Set<string>();
  for (const candidate of rawCandidates) {
    const normalized = normalizeToken(candidate);
    if (normalized) tokens.add(normalized);
  }
  if (tokens.size === 0 || branches.length === 0) {
    return tokens;
  }

  for (const branch of branches) {
    const branchCandidates = [branch.id, branch.code, branch.name]
      .map(normalizeToken)
      .filter(Boolean);
    if (branchCandidates.some((candidate) => tokens.has(candidate))) {
      addBranchEntryTokens(tokens, branch);
    }
  }
  return tokens;
}

/**
 * Collects all normalized branch identifiers (id, code, name) associated with a receipt.
 */
export function resolveReceiptBranchTokens(
  receipt: ReceiptRecord,
  branches: readonly BranchLookupEntry[] = [],
): Set<string> {
  const billBranch = receipt.bill?.content?.branch;
  return expandTokensWithBranches(
    [
      billBranch?.id,
      billBranch?.BranchCode,
      billBranch?.name,
      receipt.branchName,
    ],
    branches,
  );
}

/**
 * Collects all normalized branch identifiers assigned to the signed-in user.
 */
export function resolveUserAssignedBranchTokens(
  user: Pick<User, 'branchId' | 'branchIds' | 'branchName'> | null | undefined,
  branches: readonly BranchLookupEntry[] = [],
): Set<string> {
  if (!user) return new Set();
  return expandTokensWithBranches(
    [
      user.branchId,
      ...(Array.isArray(user.branchIds) ? user.branchIds : []),
      user.branchName,
    ],
    branches,
  );
}

/**
 * Returns whether the user's permission branch scope covers viewing the given receipt.
 */
export function hasReceiptScopeAccess(
  receipt: ReceiptRecord,
  permissions: NormalizedPermissions | null | undefined,
  branches: readonly BranchLookupEntry[] = [],
): boolean {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }
  if (isOrgWideBranchScope(permissions)) {
    return true;
  }
  if (!isAdminOrSuperAdminRole(permissions.role) && permissions.hasUserOverride !== true) {
    return true;
  }
  const effectiveBranchIds = permissions.branchIds.length > 0
    ? permissions.branchIds
    : (permissions.assignedBranchId ? [permissions.assignedBranchId] : []);
  if (effectiveBranchIds.length === 0) {
    return false;
  }
  const receiptTokens = resolveReceiptBranchTokens(receipt, branches);
  if (receiptTokens.size === 0) {
    return false;
  }
  return effectiveBranchIds.some((allowed) => receiptTokens.has(normalizeToken(allowed)));
}

/**
 * Checks both `BillResource:READ` and branch view scope for a receipt.
 */
export function canViewReceiptByScope(
  receipt: ReceiptRecord,
  permissions: NormalizedPermissions | null | undefined,
  branches: readonly BranchLookupEntry[] = [],
): boolean {
  if (!evaluatePermission(permissions, { resource: 'BillResource', action: 'READ' })) {
    return false;
  }
  return hasReceiptScopeAccess(receipt, permissions, branches);
}

/**
 * Returns the single locked branch name when `permissions.branchIds` restricts reads to one branch.
 */
export function resolveLockedReceiptBranchName(
  permissions: NormalizedPermissions | null | undefined,
  branches: readonly BranchLookupEntry[] = [],
  fallbackBranchId?: string | null,
): string | undefined {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return undefined;
  }
  if (isOrgWideBranchScope(permissions)) {
    return undefined;
  }
  if (!isAdminOrSuperAdminRole(permissions.role) && permissions.hasUserOverride !== true) {
    return undefined;
  }
  const fallbackId = typeof fallbackBranchId === 'string' ? fallbackBranchId.trim() : '';
  const effectiveIds = permissions.branchIds.length > 0
    ? permissions.branchIds
    : (permissions.assignedBranchId
      ? [permissions.assignedBranchId]
      : (fallbackId ? [fallbackId] : []));
  if (effectiveIds.length !== 1 || effectiveIds.includes('*')) {
    return undefined;
  }
  const singleBranchToken = effectiveIds[0]?.trim();
  if (!singleBranchToken) return undefined;

  const target = normalizeToken(singleBranchToken);
  const matched = branches.find((branch) => (
    normalizeToken(branch.id) === target
    || normalizeToken(branch.code) === target
    || normalizeToken(branch.name) === target
  ));
  return matched?.name?.trim() || singleBranchToken;
}

/**
 * Checks whether the current user is allowed to mutate (update/void/delete) this receipt's branch.
 * Standard `User` roles may view org-wide receipts when configured, but mutations remain locked to their own branch.
 */
export function canMutateReceiptInBranch(
  receipt: ReceiptRecord,
  permissions: NormalizedPermissions | null | undefined,
  user: Pick<User, 'role' | 'branchId' | 'branchIds' | 'branchName'> | null | undefined,
  branches: readonly BranchLookupEntry[] = [],
): boolean {
  if (!hasReceiptScopeAccess(receipt, permissions, branches)) {
    return false;
  }
  const role = user?.role ?? permissions?.role;
  if (isAdminOrSuperAdminRole(role)) {
    return true;
  }

  const userBranchTokens = resolveUserAssignedBranchTokens(user, branches);
  if (userBranchTokens.size === 0) {
    // Fallback when user profile lacks branch metadata: only permit if policy explicitly pins a branch.
    return Boolean(permissions && permissions.branchIds.length > 0 && !permissions.branchIds.includes('*'));
  }

  const receiptTokens = resolveReceiptBranchTokens(receipt, branches);
  for (const token of receiptTokens) {
    if (userBranchTokens.has(token)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns whether the receipt was created by the given user (used to restrict standard `User` mutations
 * so a user cannot edit, cancel, or delete receipts created by other users or admins).
 */
export function isReceiptCreatedByUser(
  receipt: ReceiptRecord,
  user: Pick<User, 'id' | 'userId' | 'name' | 'email'> | null | undefined,
): boolean {
  if (!user) return false;
  const userIds = new Set(
    [user.id, user.userId].map(normalizeToken).filter(Boolean),
  );
  const userEmail = normalizeToken(user.email);
  const userName = normalizeToken(user.name);
  const userIdentifiers = new Set([userEmail, userName].filter(Boolean));

  const createdBy = receipt.bill?.content?.createdBy;
  const creatorId = normalizeToken(createdBy?.id);
  const creatorUsername = normalizeToken(createdBy?.username);
  const creatorName = normalizeToken(createdBy?.name);
  const fallbackUserName = normalizeToken(
    receipt.userName && receipt.userName !== '—' ? receipt.userName : '',
  );

  if (creatorUsername && userEmail) {
    if (creatorUsername !== userEmail) return false;
    if (creatorId && userIds.size > 0 && !userIds.has(creatorId)) return false;
    return true;
  }
  if (creatorId && userIds.size > 0) {
    return userIds.has(creatorId);
  }
  if (creatorUsername) {
    return userIdentifiers.has(creatorUsername);
  }
  // Fail closed when user has strong identity (id or email) but receipt only carries a display name
  // that could collide across users or belong to an Admin when backend omits createdBy.id/username.
  if (userIds.size > 0 || userEmail) {
    if (fallbackUserName && userEmail && fallbackUserName === userEmail) {
      return true;
    }
    return false;
  }
  if (creatorName) {
    return userIdentifiers.has(creatorName);
  }
  if (fallbackUserName) {
    return userIdentifiers.has(fallbackUserName);
  }
  return false;
}

/**
 * Resolves effective read, update, void/cancel, and delete access for a specific receipt.
 */
export function resolveReceiptActionPermissions(params: {
  receipt: ReceiptRecord;
  permissions: NormalizedPermissions | null | undefined;
  user: Pick<User, 'id' | 'userId' | 'name' | 'email' | 'role' | 'branchId' | 'branchIds' | 'branchName'> | null | undefined;
  branches?: readonly BranchLookupEntry[];
}): ReceiptActionAccess {
  const { receipt, permissions, user, branches = [] } = params;
  const canRead = canViewReceiptByScope(receipt, permissions, branches);
  const inActionBranch = canMutateReceiptInBranch(receipt, permissions, user, branches);
  const role = user?.role ?? permissions?.role;
  const isNonAdmin = !isAdminOrSuperAdminRole(role);

  if (!canRead || !inActionBranch || (isNonAdmin && isOrgWideBranchScope(permissions))) {
    return {
      canRead,
      canUpdate: false,
      canVoid: false,
      canDelete: false,
      canSendSms: false,
      inActionBranch,
    };
  }

  const canSendSms = evaluatePermission(permissions, {
    resource: 'SettingResource',
    action: 'MANAGE_SMS',
  });

  if (isNonAdmin && !isReceiptCreatedByUser(receipt, user)) {
    return {
      canRead,
      canUpdate: false,
      canVoid: false,
      canDelete: false,
      canSendSms,
      inActionBranch,
    };
  }

  const canUpdate = canAny(
    permissions,
    RECEIPT_UPDATE_ACTIONS.map((action) => ({ resource: 'BillResource', action })),
  );
  const canVoid = canAny(
    permissions,
    RECEIPT_VOID_ACTIONS.map((action) => ({ resource: 'BillResource', action })),
  );
  const canDelete = canAny(
    permissions,
    RECEIPT_DELETE_ACTIONS.map((action) => ({ resource: 'BillResource', action })),
  );

  return { canRead, canUpdate, canVoid, canDelete, canSendSms, inActionBranch };
}
