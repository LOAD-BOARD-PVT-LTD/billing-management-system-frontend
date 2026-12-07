export type {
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
  PermissionStatus,
  RolePermissionPolicy,
  RoutePermissionRule,
} from '@/features/permissions/types/permission.types';
export {
  legacyAccessResponseSchema,
  permissionCheckRequestSchema,
  permissionCheckResponseSchema,
  rolePermissionPolicyInputSchema,
  rolePermissionPolicySchema,
  seedDefaultPoliciesRequestSchema,
} from '@/features/permissions/schemas/permission.schema';
export {
  createDenyAllPermissions,
  EMPTY_DENY_ALL_PERMISSIONS,
  normalizePermissionCatalog,
  normalizePermissionMap,
  normalizePermissionsResponse,
  normalizeRolePolicy,
} from '@/features/permissions/utils/normalize-permissions';
export {
  canAll,
  canAny,
  evaluatePermission,
  filterAllowedBranches,
  hasBranchAccess,
  requiresAudit,
} from '@/features/permissions/utils/permission-helpers';
export {
  canAccessRoute,
  resolveRoutePermissionRule,
  ROUTE_PERMISSION_RULES,
} from '@/features/permissions/utils/route-permissions';
export {
  checkPermissionRemote,
  createRolePolicy,
  fetchMyPermissions,
  fetchPermissionCatalog,
  getRolePolicy,
  listRolePolicies,
  repairAccessControl,
  seedDefaultRolePolicies,
  updateRolePolicy,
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
} from '@/features/permissions/hooks/usePermissionResources';
export { Can } from '@/features/permissions/components/Can';
export { ForbiddenState } from '@/features/permissions/components/ForbiddenState';
export { RoutePermissionGuard } from '@/features/permissions/components/RoutePermissionGuard';
export { SessionPermissionsSummary } from '@/features/permissions/components/SessionPermissionsSummary';
export { PermissionManagementConsole } from '@/features/permissions/components/PermissionManagementConsole';
