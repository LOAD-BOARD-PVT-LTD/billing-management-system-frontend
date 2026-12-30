import type {
  BillingEntityFields,
  BillingEntityRecord,
  BillingEntityStatus,
} from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { RolePermissionPolicy } from '@/features/permissions/types/permission.types';

export type PlatformOrganizationStatus = BillingEntityStatus;

export type PlatformFeatureCategory =
  | 'Billing'
  | 'Compliance'
  | 'Notifications'
  | 'Integrations'
  | 'Reports';

export type PlatformSettingKey =
  | 'vat'
  | 'linkedFeeRules'
  | 'generalBilling'
  | 'smsSettings'
  | 'insuranceEligibility'
  | 'receiptCancelWindow'
  | 'displacedTagging'
  | 'mahasangReport'
  | 'tqmsSync';

export interface PlatformFeatureFlag {
  id: string;
  label: string;
  category: PlatformFeatureCategory;
  enabled: boolean;
  description: string;
  settingKey: PlatformSettingKey;
  detail?: string;
}

export interface PlatformOrganizationSummary {
  id: string;
  name: string;
  identifier: string;
  status: PlatformOrganizationStatus;
  isDefault: boolean;
  registrationNumber: string;
  panNumber: string;
  contactPerson: string;
  email: string;
  phoneNumber: string;
  hotlineNumber: string;
  website: string;
  address: string;
  logoUrl: string;
  sanghBranch?: string;
  branches: BranchRecord[];
  branchCount: number;
  activeBranchCount: number;
  users: UserRecord[];
  userCount: number;
  activeUserCount: number;
  rolePolicies: RolePermissionPolicy[];
  enabledFeatureCount: number;
  rawEntity: BillingEntityRecord;
}

export interface PlatformActivityItem {
  id: string;
  action: string;
  resourceName: string;
  resourceId: string;
  actor: string;
  timestamp: string;
  summary: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose' | 'violet';
}

export interface PlatformKpiSummary {
  totalOrganizations: number;
  activeOrganizations: number;
  totalBranches: number;
  activeBranches: number;
  totalUsers: number;
  activeUsers: number;
  totalPolicies: number;
  activePolicies: number;
  enabledFeatures: number;
  totalFeatures: number;
  totalAuditEvents: number;
  activeMembers: number;
}

export type OrganizationFormValues = BillingEntityFields;
