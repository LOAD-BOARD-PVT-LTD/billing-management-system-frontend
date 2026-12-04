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
  | 'AUDIT'
  | '*'
  | (string & {});

export type PermissionMap = Record<string, string[]>;

export type PermissionStatus = 'ACTIVE' | 'INACTIVE' | 'MISSING' | 'ERROR';

export interface RolePermissionPolicy {
  id?: string;
  schemaVersion: string;
  tenantId: string;
  role: string;
  status: 'ACTIVE' | 'INACTIVE';
  branchIds: string[];
  allow: PermissionMap;
  deny: PermissionMap;
  requireAudit: string[];
  updatedAt?: string;
}

export interface PermissionCatalogResource {
  resource: string;
  label?: string;
  description?: string;
  actions: string[];
}

export interface PermissionCatalog {
  resources: PermissionCatalogResource[];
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
