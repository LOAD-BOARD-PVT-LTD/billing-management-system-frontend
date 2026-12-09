export function filterBranchesByAssignedBranch<T extends { id: string }>(
  branches: readonly T[],
  assignedBranchId?: string | null,
): T[] {
  const normalizedAssignedBranchId = assignedBranchId?.trim();
  if (!normalizedAssignedBranchId) return [...branches];

  return branches.filter((branch) => branch.id.trim() === normalizedAssignedBranchId);
}

export function isBillingBranchAllowed(
  branchId: string | null | undefined,
  assignedBranchId?: string | null,
): boolean {
  const normalizedAssignedBranchId = assignedBranchId?.trim();
  return !normalizedAssignedBranchId || branchId?.trim() === normalizedAssignedBranchId;
}
