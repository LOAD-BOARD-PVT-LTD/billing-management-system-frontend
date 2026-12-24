export type {
  BranchAccessScope,
  KnownPermissionResourceName,
  NormalizedPermissions,
  PermissionAction,
  PermissionCatalog,
  PermissionCatalogResource,
  PermissionCheckRequest,
  PermissionCheckResponse,
  PermissionMap,
  PermissionRequirement,
  PermissionResourceName,
  PermissionScopeType,
  PermissionStatus,
  RolePermissionPolicy,
  RoutePermissionRule,
  UserPermissionOverride,
  UserPermissionResolution,
} from '@/features/permissions/types/permission.types';
export {
  branchAccessScopeSchema,
  legacyAccessResponseSchema,
  permissionCheckRequestSchema,
  permissionCheckResponseSchema,
  permissionScopeTypeSchema,
  rolePermissionPolicyInputSchema,
  rolePermissionPolicySchema,
  seedDefaultPoliciesRequestSchema,
  userPermissionOverrideInputSchema,
  type UserPermissionOverrideInput,
} from '@/features/permissions/schemas/permission.schema';
export {
  createDenyAllPermissions,
  EMPTY_DENY_ALL_PERMISSIONS,
  normalizePermissionCatalog,
  normalizePermissionMap,
  normalizePermissionsResponse,
  normalizeRolePolicy,
  normalizeUserPermissionResolution,
} from '@/features/permissions/utils/normalize-permissions';
export {
  canAll,
  canAny,
  evaluatePermission,
  filterAllowedBranches,
  hasBranchAccess,
  isOrgWideBranchScope,
  requiresAudit,
} from '@/features/permissions/utils/permission-helpers';
export {
  canAccessRoute,
  isSuperAdminOnlyDashboardPath,
  resolveRoutePermissionRule,
  ROUTE_PERMISSION_RULES,
  SUPER_ADMIN_ONLY_DASHBOARD_ROUTES,
} from '@/features/permissions/utils/route-permissions';
export {
  checkPermissionRemote,
  createRolePolicy,
  fetchMyPermissions,
  fetchPermissionCatalog,
  getRolePolicy,
  getUserPermissions,
  listRolePolicies,
  repairAccessControl,
  resetUserPermissions,
  seedDefaultRolePolicies,
  updateRolePolicy,
  upsertUserPermissions,
} from '@/features/permissions/api/permission-resource.api';
export { PermissionsProvider } from '@/contexts/permissions-context';
export { usePermissions } from '@/features/permissions/hooks/usePermissions';
export { useCan, useCanAll, useCanAny } from '@/features/permissions/hooks/useCan';
export { useBranchAccess } from '@/features/permissions/hooks/useBranchAccess';
export {
  resolveFilterVisibility,
  useFilterVisibility,
  type FilterVisibility,
} from '@/features/permissions/hooks/useFilterVisibility';
export {
  usePermissionResources,
  useRolePermissionPolicy,
  useUserPermissionPolicy,
} from '@/features/permissions/hooks/usePermissionResources';
export { Can } from '@/features/permissions/components/Can';
export { ForbiddenState } from '@/features/permissions/components/ForbiddenState';
export { RoutePermissionGuard } from '@/features/permissions/components/RoutePermissionGuard';
export { SessionPermissionsSummary } from '@/features/permissions/components/SessionPermissionsSummary';
export { PermissionManagementConsole } from '@/features/permissions/components/PermissionManagementConsole';
