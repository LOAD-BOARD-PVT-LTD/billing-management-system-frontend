import type { OrganizationBranch } from '@/constants/organization';

export function resolveOrganizationBranch(
  branchName: string | undefined,
  branches: readonly OrganizationBranch[],
): OrganizationBranch | undefined {
  const normalizedName = branchName?.trim().toLocaleLowerCase();
  if (!normalizedName) return undefined;

  return branches.find((branch) => branch.name.trim().toLocaleLowerCase() === normalizedName);
}
