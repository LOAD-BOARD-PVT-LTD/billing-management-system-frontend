import type {
  NormalizedPermissions,
  PermissionAction,
  PermissionMap,
  PermissionRequirement,
  PermissionResourceName,
} from '@/features/permissions/types/permission.types';

function findResourceActions(map: PermissionMap, resource: string): string[] {
  const target = resource.trim().toLowerCase();
  for (const [key, actions] of Object.entries(map)) {
    if (key.trim().toLowerCase() === target) {
      return actions;
    }
  }
  return [];
}

function matchesAction(actions: ReadonlyArray<string>, requestedAction: string): boolean {
  const normalizedTarget = requestedAction.trim().toUpperCase();
  if (!normalizedTarget) return false;
  return actions.some((action) => {
    const candidate = action.trim().toUpperCase();
    return candidate === '*' || candidate === normalizedTarget;
  });
}

function matchesResourceAndAction(
  map: PermissionMap,
  resource: PermissionResourceName,
  action: PermissionAction,
): boolean {
  const wildcardActions = findResourceActions(map, '*');
  if (matchesAction(wildcardActions, action)) {
    return true;
  }
  if (resource === '*') {
    return false;
  }
  const resourceActions = findResourceActions(map, resource);
  return matchesAction(resourceActions, action);
}

export function isOrgWideBranchScope(
  permissions: NormalizedPermissions | null | undefined,
): boolean {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }
  if (permissions.branchScope === 'ALL_BRANCHES' || permissions.branchIds.includes('*')) {
    return true;
  }
  if (permissions.branchScope === 'OWN_BRANCH' || permissions.branchScope === 'SPECIFIC_BRANCHES') {
    return false;
  }
  const normalizedRole = permissions.role?.trim().toLowerCase().replace(/[\s_-]+/gu, '') ?? '';
  return (normalizedRole === 'admin' || normalizedRole === 'superadmin') && permissions.branchIds.length === 0;
}

export function hasBranchAccess(
  permissions: NormalizedPermissions | null | undefined,
  branchId: string | number | null | undefined,
): boolean {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }
  if (isOrgWideBranchScope(permissions)) {
    return true;
  }
  if (branchId === undefined || branchId === null || String(branchId).trim() === '') {
    return true;
  }
  if (permissions.branchIds.length === 0) {
    return false;
  }
  const target = String(branchId).trim().toLowerCase();
  return permissions.branchIds.some((allowed) => allowed.trim().toLowerCase() === target);
}

export function filterAllowedBranches<T extends { id?: string | number; name?: string; code?: string }>(
  branches: readonly T[],
  permissions: NormalizedPermissions | null | undefined,
): T[] {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return [];
  }
  if (isOrgWideBranchScope(permissions)) {
    return [...branches];
  }
  if (permissions.branchIds.length === 0) {
    return [];
  }
  const allowedSet = new Set(permissions.branchIds.map((id) => id.trim().toLowerCase()));
  return branches.filter((branch) => {
    const candidates = [branch.id, branch.code, branch.name]
      .filter((value) => value !== undefined && value !== null)
      .map((value) => String(value).trim().toLowerCase());
    return candidates.some((candidate) => allowedSet.has(candidate));
  });
}

export function evaluatePermission(
  permissions: NormalizedPermissions | null | undefined,
  requirement: PermissionRequirement,
): boolean {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }

  if (
    requirement.branchId !== undefined
    && requirement.branchId !== null
    && String(requirement.branchId).trim() !== ''
    && !hasBranchAccess(permissions, requirement.branchId)
  ) {
    return false;
  }

  if (matchesResourceAndAction(permissions.deny, requirement.resource, requirement.action)) {
    return false;
  }

  return matchesResourceAndAction(permissions.allow, requirement.resource, requirement.action);
}

export function canAny(
  permissions: NormalizedPermissions | null | undefined,
  requirements: readonly PermissionRequirement[],
): boolean {
  if (requirements.length === 0) return false;
  return requirements.some((requirement) => evaluatePermission(permissions, requirement));
}

export function canAll(
  permissions: NormalizedPermissions | null | undefined,
  requirements: readonly PermissionRequirement[],
): boolean {
  if (requirements.length === 0) return false;
  return requirements.every((requirement) => evaluatePermission(permissions, requirement));
}

export function requiresAudit(
  permissions: NormalizedPermissions | null | undefined,
  resource: PermissionResourceName,
  action: PermissionAction,
): boolean {
  if (!permissions || !permissions.loaded || permissions.requireAudit.length === 0) {
    return false;
  }
  const normalizedResource = resource.trim().toLowerCase();
  const normalizedAction = action.trim().toUpperCase();
  return permissions.requireAudit.some((entry) => {
    const token = entry.trim();
    if (!token) return false;
    if (token === '*') return true;
    const [resPart, actPart] = token.split(/[:.]/u);
    if (!actPart) {
      return resPart.trim().toLowerCase() === normalizedResource || resPart.trim().toUpperCase() === normalizedAction;
    }
    const resMatches = resPart.trim() === '*' || resPart.trim().toLowerCase() === normalizedResource;
    const actMatches = actPart.trim() === '*' || actPart.trim().toUpperCase() === normalizedAction;
    return resMatches && actMatches;
  });
}
