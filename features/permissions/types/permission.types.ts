export type KnownPermissionResourceName =
  | 'BillResource'
  | 'MemberResource'
  | 'VehicleResource'
  | 'VehicleHistoryResource'
  | 'VehicleCategoryResource'
  | 'BillingRuleResource'
  | 'BillingEntityResource'
  | 'BranchResource'
  | 'SettingResource'
  | 'UserResource'
  | 'PermissionResource'
  | 'ReportResource'
  | 'ActionLogsResource'
  | 'AuditTrailResource'
  | 'FileResource'
  | '*';

export type PermissionResourceName = KnownPermissionResourceName | (string & {});

export type PermissionAction =
  | 'CREATE'
  | 'READ'
  | 'UPDATE'
  | 'DELETE'
  | 'CANCEL'
  | 'CORRECT'
  | 'REPAIR_INVOICE'
  | 'VOID'
  | 'PRINT'
  | 'REPRINT'
  | 'EXPORT'
  | 'ROLLBACK'
  | 'SYNC'
  | 'CONFIRM_NUMBER_CHANGE'
  | 'ASSIGN'
  | 'REPAIR_ACCESS_CONTROL'
  | 'MANAGE'
  | 'MANAGE_SMS'
  | 'MANAGE_FISCAL_YEAR'
  | 'AUDIT'
  | '*'
  | (string & {});

export type PermissionMap = Record<string, string[]>;

export type PermissionStatus = 'ACTIVE' | 'INACTIVE' | 'MISSING' | 'ERROR';

export type BranchAccessScope = 'INHERIT' | 'OWN_BRANCH' | 'SPECIFIC_BRANCHES' | 'ALL_BRANCHES';

export type PermissionScopeType = 'ROLE' | 'USER_OVERRIDE' | 'EFFECTIVE';

export interface RolePermissionPolicy {
  id?: string;
  schemaVersion: string;
  tenantId: string;
  role: string;
  userId?: string | null;
  scopeType?: PermissionScopeType;
  assignedBranchId?: string | null;
  branchScope?: BranchAccessScope;
  hasUserOverride?: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  branchIds: string[];
  allow: PermissionMap;
  deny: PermissionMap;
  requireAudit: string[];
  updatedAt?: string;
}

export interface UserPermissionOverride {
  id?: string;
  schemaVersion: string;
  tenantId: string;
  userId: string;
  role?: string;
  status: 'ACTIVE' | 'INACTIVE';
  branchScope: BranchAccessScope;
  branchIds: string[];
  allow: PermissionMap;
  deny: PermissionMap;
  requireAudit: string[];
  updatedAt?: string;
  updatedBy?: string | number;
}

export interface UserPermissionResolution {
  tenantId: string;
  userId: string;
  role: string;
  assignedBranchId: string | null;
  hasUserOverride: boolean;
  rolePolicy: RolePermissionPolicy | null;
  userOverride: UserPermissionOverride | null;
  effectivePolicy: RolePermissionPolicy | null;
}

export interface PermissionCatalogResource {
  resource: string;
  label?: string;
  description?: string;
  actions: string[];
  basicActions?: string[];
  domainActions?: string[];
  internalOnly?: boolean;
  immutableWriteBlocked?: boolean;
}

export interface PermissionCatalog {
  resources: PermissionCatalogResource[];
  branchScopes?: BranchAccessScope[];
}

export interface PermissionCheckRequest {
  resource: PermissionResourceName;
  action: PermissionAction;
  branchId?: string | number;
}

export interface PermissionCheckResponse {
  allowed: boolean;
  reason?: string;
  requireAudit?: boolean;
}

export interface NormalizedPermissions {
  loaded: boolean;
  source: 'v1' | 'legacy' | 'none';
  schemaVersion: string;
  tenantId: string | null;
  userId?: string | null;
  scopeType?: PermissionScopeType;
  assignedBranchId?: string | null;
  branchScope?: BranchAccessScope;
  hasUserOverride?: boolean;
  role: string | null;
  status: PermissionStatus;
  branchIds: string[];
  allow: PermissionMap;
  deny: PermissionMap;
  requireAudit: string[];
}

export interface PermissionRequirement {
  resource: PermissionResourceName;
  action: PermissionAction;
  branchId?: string | number | null;
}

export interface RoutePermissionRule {
  path: string;
  match: 'exact' | 'prefix';
  anyOf: readonly PermissionRequirement[];
  label: string;
}
