import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { AuditSummary, AuditTrailEntry } from '@/features/audit/types/audit.types';
import type { DashboardStatistics } from '@/features/dashboard/services/dashboard-statistics.service';
import type { RolePermissionPolicy } from '@/features/permissions/types/permission.types';
import type { GroupedSettingsContent } from '@/features/settings/api/grouped-settings.api';
import type {
  PlatformActivityItem,
  PlatformFeatureFlag,
  PlatformKpiSummary,
  PlatformOrganizationSummary,
} from '@/features/platform/types/platform.types';

function isUserActive(status: string | null | undefined): boolean {
  const normalized = (status ?? '').trim().toUpperCase();
  return normalized === 'ACTIVE' || normalized === '';
}

function buildIdentifier(entity: BillingEntityRecord): string {
  const pan = entity.panNumber.trim();
  if (pan) return `PAN: ${pan}`;
  const reg = entity.registrationNumber.trim();
  if (reg) return `REG: ${reg}`;
  return `ID-${entity.id}`;
}

export function derivePlatformFeatures(
  settings: GroupedSettingsContent | undefined,
): PlatformFeatureFlag[] {
  const sanghBranch = settings?.SanghBranch?.trim() ?? '';
  const smsProvider = settings?.smsSettings.provider ?? 'http';

  return [
    {
      id: 'vat',
      label: 'VAT Tax Engine',
      category: 'Billing',
      enabled: settings?.vat.enabled === true,
      description: 'Automated VAT calculation across eligible billing entities.',
      settingKey: 'vat',
      detail: settings ? `${settings.vat.rate}% rate` : undefined,
    },
    {
      id: 'linked-fee-rules',
      label: 'Linked Fee Automation',
      category: 'Billing',
      enabled: settings?.linkedFeeRules.enabled === true,
      description: 'Automatic inclusion of paired fee heads during membership billing.',
      settingKey: 'linkedFeeRules',
      detail: settings ? `${settings.linkedFeeRules.rules.length} rules` : undefined,
    },
    {
      id: 'general-billing',
      label: 'General Billing (सामान्य बिलिङ)',
      category: 'Billing',
      enabled: settings?.generalBilling?.enabled === true,
      description: 'Enable non-membership general cash billing tab inside the billing workspace.',
      settingKey: 'generalBilling',
    },
    {
      id: 'sms-gateway',
      label: 'SMS Notification Gateway',
      category: 'Notifications',
      enabled: settings?.smsSettings.enabled === true,
      description: 'Receipt confirmations and compliance alerts delivered via SMS.',
      settingKey: 'smsSettings',
      detail: smsProvider.toUpperCase(),
    },
    {
      id: 'insurance-eligibility',
      label: 'Insurance Eligibility Gate',
      category: 'Compliance',
      enabled: settings?.insuranceEligibility.enabled === true,
      description: 'Enforce rule-based insurance billing prerequisites per vehicle.',
      settingKey: 'insuranceEligibility',
      detail: settings ? `${settings.insuranceEligibility.minPaidRules} min rules` : undefined,
    },
    {
      id: 'receipt-cancel-window',
      label: 'Receipt Cancellation Window',
      category: 'Compliance',
      enabled: settings?.receiptCancelWindow.enabled === true,
      description: 'Time-bounded receipt voiding policy for branch cashiers.',
      settingKey: 'receiptCancelWindow',
      detail: settings ? `${settings.receiptCancelWindow.hours}h window` : undefined,
    },
    {
      id: 'displaced-tagging',
      label: 'Displaced Vehicle Tagging',
      category: 'Compliance',
      enabled: settings?.displacedTagging.enabled ?? true,
      description: 'Track displaced vehicles cleanly across membership cycles.',
      settingKey: 'displacedTagging',
    },
    {
      id: 'mahasang-report',
      label: 'Mahasang Reporting',
      category: 'Reports',
      enabled: Boolean(
        settings?.mahasangReport?.vehicleTypeGroups?.length
        || settings?.mahasangReport?.defaultVehicleTypes?.length,
      ),
      description: 'Vehicle-type group aggregation for Mahasang federation reports.',
      settingKey: 'mahasangReport',
      detail: settings ? `${settings.mahasangReport.vehicleTypeGroups.length} groups` : undefined,
    },
    {
      id: 'tqms-sync',
      label: 'TQMS Sangh Branch Sync',
      category: 'Integrations',
      enabled: Boolean(sanghBranch),
      description: 'Scoped vehicle registry lookup and streaming sync with TQMS.',
      settingKey: 'tqmsSync',
      detail: sanghBranch || 'Unscoped',
    },
  ];
}

export function derivePlatformOrganizations(input: {
  entities: readonly BillingEntityRecord[];
  branches: readonly BranchRecord[];
  users: readonly UserRecord[];
  policies: readonly RolePermissionPolicy[];
  settings?: GroupedSettingsContent;
}): PlatformOrganizationSummary[] {
  const { entities, branches, users, policies, settings } = input;
  const primaryEntityId = (
    entities.find((entity) => entity.status === 'ACTIVE' && entity.isDefault)?.id
    ?? entities.find((entity) => entity.status === 'ACTIVE')?.id
    ?? entities[0]?.id
  );
  const features = derivePlatformFeatures(settings);
  const enabledFeatureCount = features.filter((feature) => feature.enabled).length;

  return entities
    .map((entity): PlatformOrganizationSummary => {
      const entityBranches = branches.filter((branch) => {
        if (branch.billingEntityIds.length > 0) {
          return branch.billingEntityIds.includes(entity.id);
        }
        return entity.id === primaryEntityId;
      });
      const branchIdSet = new Set(entityBranches.map((branch) => branch.id));

      const entityUsers = users.filter((user) => {
        const branchId = user.branchId?.trim();
        if (branchId && branchIdSet.has(branchId)) return true;
        if (!branchId && entity.id === primaryEntityId) return true;
        return false;
      });

      const entityPolicies = policies.filter((policy) => {
        if (policy.branchIds.length === 0) return true;
        return policy.branchIds.some((branchId) => branchIdSet.has(branchId));
      });

      return {
        id: entity.id,
        name: entity.entity.trim() || `Organization #${entity.id}`,
        identifier: buildIdentifier(entity),
        status: entity.status,
        isDefault: entity.isDefault,
        registrationNumber: entity.registrationNumber.trim(),
        panNumber: entity.panNumber.trim(),
        contactPerson: entity.contactPerson.trim(),
        email: entity.email.trim(),
        phoneNumber: entity.phoneNumber.trim(),
        hotlineNumber: entity.hotlineNumber.trim(),
        website: entity.website.trim(),
        address: entity.address.trim(),
        logoUrl: entity.logoUrl?.trim() ?? '',
        sanghBranch: entity.sanghBranch?.trim() ?? '',
        branches: entityBranches,
        branchCount: entityBranches.length,
        activeBranchCount: entityBranches.filter((branch) => branch.status === 'ACTIVE').length,
        users: entityUsers,
        userCount: entityUsers.length,
        activeUserCount: entityUsers.filter((user) => isUserActive(user.status)).length,
        rolePolicies: entityPolicies,
        enabledFeatureCount,
        rawEntity: entity,
      };
    })
    .sort((left, right) => {
      if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
      if (left.status !== right.status) return left.status === 'ACTIVE' ? -1 : 1;
      return left.name.localeCompare(right.name, 'en');
    });
}

export function derivePlatformKpis(input: {
  organizations: readonly PlatformOrganizationSummary[];
  branches: readonly BranchRecord[];
  users: readonly UserRecord[];
  policies: readonly RolePermissionPolicy[];
  features: readonly PlatformFeatureFlag[];
  auditSummary?: AuditSummary | null;
  dashboardStats?: DashboardStatistics | null;
}): PlatformKpiSummary {
  const {
    organizations,
    branches,
    users,
    policies,
    features,
    auditSummary,
    dashboardStats,
  } = input;

  return {
    totalOrganizations: organizations.length,
    activeOrganizations: organizations.filter((org) => org.status === 'ACTIVE').length,
    totalBranches: branches.length,
    activeBranches: branches.filter((branch) => branch.status === 'ACTIVE').length,
    totalUsers: users.length,
    activeUsers: users.filter((user) => isUserActive(user.status)).length,
    totalPolicies: policies.length,
    activePolicies: policies.filter((policy) => policy.status === 'ACTIVE').length,
    enabledFeatures: features.filter((feature) => feature.enabled).length,
    totalFeatures: features.length,
    totalAuditEvents: auditSummary?.totalEvents ?? 0,
    activeMembers: dashboardStats?.activeMembers ?? dashboardStats?.members ?? 0,
  };
}

function toneForAction(action: string): PlatformActivityItem['tone'] {
  const normalized = action.trim().toUpperCase();
  if (normalized.includes('DELETE') || normalized.includes('ROLLBACK') || normalized.includes('REMOVE')) {
    return 'rose';
  }
  if (normalized.includes('CREATE') || normalized.includes('SEED') || normalized.includes('ADD')) {
    return 'emerald';
  }
  if (normalized.includes('UPDATE') || normalized.includes('MODIFY') || normalized.includes('REPAIR')) {
    return 'sky';
  }
  if (normalized.includes('LOGIN') || normalized.includes('AUTH') || normalized.includes('PERMISSION')) {
    return 'violet';
  }
  return 'amber';
}

export function deriveActivityTimeline(
  entries: readonly AuditTrailEntry[],
): PlatformActivityItem[] {
  return entries.map((entry, index) => {
    const action = entry.action.trim() || 'ACTIVITY';
    const resourceName = entry.resourceName.trim() || 'Resource';
    const resourceId = entry.resourceId.trim();
    const actor = entry.actorName.trim() || entry.actorEmail.trim() || 'System';
    const summary = entry.summary.trim()
      || (resourceId ? `${resourceName} #${resourceId}` : resourceName);

    return {
      id: entry.id || `${action}-${index}`,
      action,
      resourceName,
      resourceId,
      actor,
      timestamp: entry.timestamp,
      summary,
      tone: toneForAction(action),
    };
  });
}
