import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import { unwrapResourceRows } from '@/lib/api/resource-utils';
import {
  permissionCheckRequestSchema,
  permissionCheckResponseSchema,
  rolePermissionPolicyInputSchema,
  seedDefaultPoliciesRequestSchema,
  type RolePermissionPolicyInput,
  type SeedDefaultPoliciesInput,
} from '@/features/permissions/schemas/permission.schema';
import type {
  NormalizedPermissions,
  PermissionCatalog,
  PermissionCheckRequest,
  PermissionCheckResponse,
  RolePermissionPolicy,
} from '@/features/permissions/types/permission.types';
import {
  normalizePermissionCatalog,
  normalizePermissionsResponse,
  normalizeRolePolicy,
} from '@/features/permissions/utils/normalize-permissions';
import type { User } from '@/types/auth';

export async function fetchMyPermissions(
  user?: Pick<User, 'tenantId' | 'role' | 'branchIds'> | null,
): Promise<NormalizedPermissions> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.me);
    return normalizePermissionsResponse(response, user);
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error;
    }
    const legacyResponse = await apiClient.get<unknown>(endpoints.access.me);
    return normalizePermissionsResponse(legacyResponse, user);
  }
}

export async function fetchPermissionCatalog(): Promise<PermissionCatalog> {
  const response = await apiClient.get<unknown>(endpoints.permissions.catalog);
  return normalizePermissionCatalog(response);
}

export async function listRolePolicies(tenantId?: string): Promise<RolePermissionPolicy[]> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.list(tenantId));
    return unwrapResourceRows(response)
      .map(normalizeRolePolicy)
      .filter((policy): policy is RolePermissionPolicy => policy !== null);
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}

export async function getRolePolicy(
  tenantId: string,
  role: string,
): Promise<RolePermissionPolicy | null> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.byTenantRole(tenantId, role));
    return normalizeRolePolicy(response);
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function createRolePolicy(
  input: RolePermissionPolicyInput,
): Promise<RolePermissionPolicy | null> {
  const payload = rolePermissionPolicyInputSchema.parse(input);
  const response = await apiClient.post<unknown>(endpoints.permissions.create, payload);
  return normalizeRolePolicy(response);
}

export async function updateRolePolicy(
  permissionId: string,
  input: Partial<RolePermissionPolicyInput>,
): Promise<RolePermissionPolicy | null> {
  const response = await apiClient.put<unknown>(endpoints.permissions.update(permissionId), input);
  return normalizeRolePolicy(response);
}

export async function checkPermissionRemote(
  input: PermissionCheckRequest,
): Promise<PermissionCheckResponse> {
  const payload = permissionCheckRequestSchema.parse(input);
  const response = await apiClient.post<unknown>(endpoints.permissions.check, payload);
  const parsed = permissionCheckResponseSchema.safeParse(response);
  if (!parsed.success) {
    return { allowed: false, reason: 'Invalid permission check response.' };
  }
  return parsed.data;
}

export async function seedDefaultRolePolicies(
  input: SeedDefaultPoliciesInput,
): Promise<unknown> {
  const payload = seedDefaultPoliciesRequestSchema.parse(input);
  return apiClient.post<unknown>(endpoints.permissions.seedDefaults, payload);
}

export async function repairAccessControl(): Promise<unknown> {
  return apiClient.post<unknown>(endpoints.permissions.repair, {});
}
