import { organizationConfig } from '@/constants/organization';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { ReportHeaderDetails } from '@/features/reports/types/report-header';

export function resolveReportHeaderBranch(options: {
  branches: readonly BranchRecord[];
  activeBranch?: BranchRecord | null;
  branchId?: string | null;
  branchNameOverride?: string;
  authBranchName?: string;
  userBranchName?: string | null;
}): { branch: BranchRecord | undefined; branchName: string } {
  const {
    branches,
    activeBranch,
    branchId,
    branchNameOverride = '',
    authBranchName,
    userBranchName,
  } = options;
  const override = branchNameOverride.trim();
  const selectedBranch = override
    ? branches.find((item) => item.name.trim().toLowerCase() === override.toLowerCase())
    : undefined;
  const assignedBranch = branchId
    ? branches.find((item) => item.id.trim() === branchId.trim())
    : undefined;
  const branch = selectedBranch ?? activeBranch ?? assignedBranch;
  const branchName = branch?.name
    || override
    || authBranchName?.trim()
    || userBranchName?.trim()
    || '—';

  return { branch, branchName };
}

export function createReportHeaderDetails(
  details: Omit<ReportHeaderDetails, 'organizationName'>,
  organizationName: string = organizationConfig.nameNepali,
): ReportHeaderDetails {
  return {
    ...details,
    organizationName,
  };
}
