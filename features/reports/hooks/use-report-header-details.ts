'use client';

import { useMemo } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { createReportHeaderDetails, resolveReportHeaderBranch } from '@/features/reports/utils/report-header';
import { formatReportDate } from '@/features/reports/utils/report-format';
import { useTenantContext } from '@/contexts/tenant-context';

function readBootstrapText(record: Record<string, unknown> | null | undefined, keys: readonly string[]): string {
  if (!record) return '';
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

export function formatReportOfficeAddress(
  branch?: Pick<BranchRecord, 'name' | 'address'>,
  fallbackOfficeAddress?: string,
  fallbackAddressLabel?: string,
): string {
  const branchName = branch?.name.trim() ?? '';
  const branchAddress = branch?.address.trim() ?? '';
  if (branchAddress) {
    const addressParts = branchAddress.split(',').map((part) => part.trim());
    if (!branchName || addressParts[0]?.toLowerCase() === branchName.toLowerCase()) {
      return branchAddress;
    }
    return `${branchName}, ${branchAddress}`;
  }
  const addressParts = fallbackOfficeAddress?.split(',').map((part) => part.trim()).filter(Boolean) ?? [];
  const leadingLabels = [branchName, fallbackAddressLabel?.trim()]
    .filter((label): label is string => Boolean(label))
    .map((label) => label.toLowerCase());
  while (addressParts.length > 0 && leadingLabels.includes(addressParts[0].toLowerCase())) {
    addressParts.shift();
  }
  const officeAddress = addressParts.join(', ');
  if (officeAddress) {
    return branchName ? `${branchName}, ${officeAddress}` : officeAddress;
  }
  return branchName || '—';
}

export function useReportHeaderDetails(
  reportTitle: string,
  dateFrom = '',
  dateTo = '',
  branchNameOverride = '',
) {
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { organization } = useOrganization();
  const { activeBranch } = useTenantContext();
  const bootstrapBranchId = readBootstrapText(bootstrap?.user, ['branchId', 'branch_id']);
  const bootstrapBranchName = readBootstrapText(bootstrap?.user, ['branchName', 'branch_name']);
  const hasKnownBranch = Boolean(
    branchNameOverride.trim()
    || activeBranch
    || authUser?.branchId?.trim()
    || authUser?.branchName?.trim()
    || bootstrapBranchId
    || bootstrapBranchName,
  );
  const { records: users, error: userError } = useUsers({
    enabled: !bootstrapLoading && !bootstrap && !hasKnownBranch,
  });
  const { records: branches, loadError: branchError } = useBranches();

  return useMemo(() => {
    const user = authUser?.email
      ? users.find((record) => record.email.trim().toLowerCase() === authUser.email.trim().toLowerCase())
      : undefined;
    const { branch, branchName } = resolveReportHeaderBranch({
      branches,
      activeBranch,
      branchId: user?.branchId || authUser?.branchId || bootstrapBranchId,
      branchNameOverride,
      authBranchName: authUser?.branchName,
      userBranchName: user?.branchName || bootstrapBranchName,
    });
    const fallbackOfficeAddress = organization.officeAddress;
    const dateFromText = dateFrom ? formatReportDate(dateFrom) : '';
    const dateToText = dateTo ? formatReportDate(dateTo) : '';
    const reportDateRange = dateFromText && dateToText
      ? `${dateFromText} - ${dateToText}`
      : dateFromText || dateToText || 'सबै मिति';
    const reportDateLine = dateFromText && dateToText
      ? `${dateFromText} देखि ${dateToText} सम्म`
      : dateFromText
        ? `${dateFromText} देखि हालसम्म`
        : dateToText
          ? `सुरुदेखि ${dateToText} सम्म`
          : 'सबै मिति';

    return {
      details: createReportHeaderDetails({
        branchName,
        officeAddress: formatReportOfficeAddress(branch, fallbackOfficeAddress, branchNameOverride),
        reportTitle,
        reportDateRange,
        reportDateLine,
      }, organization.nameNepali),
      error: userError || branchError ? 'प्रयोगकर्ताको शाखा विवरण लोड हुन सकेन।' : undefined,
    };
  }, [activeBranch, authUser, bootstrapBranchId, bootstrapBranchName, branches, branchError, branchNameOverride, dateFrom, dateTo, organization.nameNepali, organization.officeAddress, reportTitle, userError, users]);
}
