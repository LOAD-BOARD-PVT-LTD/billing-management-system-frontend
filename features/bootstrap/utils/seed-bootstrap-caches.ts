import type { QueryClient } from '@tanstack/react-query';

import type { BootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import {
  accessKeys,
  administrationKeys,
  permissionsKeys,
  settingsKeys,
} from '@/lib/query/query-keys';
import type { User } from '@/types/auth';

export function seedBootstrapCaches(
  queryClient: QueryClient,
  bootstrap: BootstrapPayload | null,
  user: Pick<User, 'id' | 'tenantId' | 'role'> | null | undefined,
): void {
  if (!bootstrap || !user) return;
  const updatedAt = Date.now();
  if (bootstrap.permissions?.loaded) {
    queryClient.setQueryData(
      permissionsKeys.me(user.id, user.tenantId, user.role),
      bootstrap.permissions,
      { updatedAt },
    );
  }
  if (bootstrap.access) {
    queryClient.setQueryData(accessKeys.selectableBranches(), bootstrap.access, { updatedAt });
  }
  if (bootstrap.hasCompleteBranchDetails && bootstrap.branches.length > 0) {
    queryClient.setQueryData(administrationKeys.branches(), bootstrap.branches, { updatedAt });
  }
  if (bootstrap.hasBillingEntities) {
    queryClient.setQueryData(administrationKeys.billingEntities(), bootstrap.billingEntities, { updatedAt });
  }
  if (bootstrap.settingsResolved) {
    queryClient.setQueryData(settingsKeys.resolved(), bootstrap.settingsResolved, { updatedAt });
    const resolvedGrouped = buildGroupedSettingsDocumentFromResolved(bootstrap.settingsResolved);
    if (resolvedGrouped) {
      queryClient.setQueryData(settingsKeys.resolvedGrouped(), resolvedGrouped, { updatedAt });
    }
  }
  if (bootstrap.fiscalYears) {
    queryClient.setQueryData(
      settingsKeys.fiscalYearSelector(),
      {
        currentFiscalYear: bootstrap.fiscalYears.currentFiscalYear,
        selectableYears: bootstrap.fiscalYears.selectableYears,
        archivedYears: bootstrap.fiscalYears.archivedYears,
        allWindowYears: bootstrap.fiscalYears.selectableYears,
        yearsBack: 4,
        yearsForward: 1,
      },
      { updatedAt },
    );
  }
}
