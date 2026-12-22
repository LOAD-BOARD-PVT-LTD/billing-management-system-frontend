import { isAdminOrSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';

export function canBillAllTenantBranches(userRole?: string | null): boolean {
  return isAdminOrSuperAdminRole(userRole);
}

export function resolveBillingAssignedBranchRestriction(
  assignedBranchId?: string | null,
  userRole?: string | null,
): string | undefined {
  if (canBillAllTenantBranches(userRole)) return undefined;
  const normalizedAssignedBranchId = assignedBranchId?.trim();
  return normalizedAssignedBranchId || undefined;
}

export function filterBranchesByAssignedBranch<T extends { id: string }>(
  branches: readonly T[],
  assignedBranchId?: string | null,
  userRole?: string | null,
): T[] {
  const normalizedAssignedBranchId = resolveBillingAssignedBranchRestriction(assignedBranchId, userRole);
  if (!normalizedAssignedBranchId) return [...branches];

  return branches.filter((branch) => branch.id.trim() === normalizedAssignedBranchId);
}

export function isBillingBranchAllowed(
  branchId: string | null | undefined,
  assignedBranchId?: string | null,
  userRole?: string | null,
): boolean {
  const normalizedAssignedBranchId = resolveBillingAssignedBranchRestriction(assignedBranchId, userRole);
  return !normalizedAssignedBranchId || branchId?.trim() === normalizedAssignedBranchId;
}
