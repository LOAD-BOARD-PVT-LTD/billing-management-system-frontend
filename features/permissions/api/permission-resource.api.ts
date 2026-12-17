import { apiClient } from '@/lib/api/client';
import { endpoints, type ResourceId } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, unwrapResourceRows } from '@/lib/api/resource-utils';
import {
  permissionCheckRequestSchema,
  permissionCheckResponseSchema,
  rolePermissionPolicyInputSchema,
  seedDefaultPoliciesRequestSchema,
  userPermissionOverrideInputSchema,
  type RolePermissionPolicyInput,
  type SeedDefaultPoliciesInput,
  type UserPermissionOverrideInput,
} from '@/features/permissions/schemas/permission.schema';
import type {
  NormalizedPermissions,
  PermissionCatalog,
  PermissionCheckRequest,
  PermissionCheckResponse,
  RolePermissionPolicy,
  UserPermissionResolution,
} from '@/features/permissions/types/permission.types';
import {
  createDefaultUserPermissions,
  isStandardUserRole,
  normalizePermissionCatalog,
  normalizePermissionsResponse,
  normalizeRolePolicy,
  normalizeUserPermissionResolution,
} from '@/features/permissions/utils/normalize-permissions';
import type { User } from '@/types/auth';

const inFlightMyPermissions = new Map<string, Promise<NormalizedPermissions>>();
let inFlightPermissionCatalog: Promise<PermissionCatalog> | null = null;

function clearInFlightPermissionReads(): void {
  inFlightMyPermissions.clear();
  inFlightPermissionCatalog = null;
}

async function requestMyPermissions(
  user?: Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'> | null,
): Promise<NormalizedPermissions> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.me);
    return normalizePermissionsResponse(response, user);
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error;
    }
    try {
      const legacyResponse = await apiClient.get<unknown>(endpoints.access.me);
      return normalizePermissionsResponse(legacyResponse, user);
    } catch (legacyError) {
      if (isNotFoundError(legacyError) && user && isStandardUserRole(user.role)) {
        return createDefaultUserPermissions(user);
      }
      throw legacyError;
    }
  }
}

export async function fetchMyPermissions(
  user?: Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'> | null,
): Promise<NormalizedPermissions> {
  const key = `${user?.tenantId ?? ''}:${user?.role ?? ''}:${user?.branchId ?? ''}:${(user?.branchIds ?? []).join(',')}`;
  const existing = inFlightMyPermissions.get(key);
  if (existing) {
    return existing;
  }

  const request = requestMyPermissions(user).finally(() => {
    inFlightMyPermissions.delete(key);
  });
  inFlightMyPermissions.set(key, request);
  return request;
}

export async function fetchPermissionCatalog(): Promise<PermissionCatalog> {
  if (inFlightPermissionCatalog) {
    return inFlightPermissionCatalog;
  }

  inFlightPermissionCatalog = apiClient.get<unknown>(endpoints.permissions.catalog)
    .then(normalizePermissionCatalog)
    .finally(() => {
      inFlightPermissionCatalog = null;
    });
  return inFlightPermissionCatalog;
}

function extractRolePolicyRows(payload: unknown): unknown[] {
  const parsed = parseJsonIfString(payload);
  const record = asRecord(parsed);
  if (record) {
    const nested = record.policies ?? record.permissions;
    if (Array.isArray(nested)) {
      return nested;
    }
    if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
      const dataRecord = asRecord(record.data);
      const deepNested = dataRecord?.policies ?? dataRecord?.permissions;
      if (Array.isArray(deepNested)) {
        return deepNested;
      }
    }
  }
  return unwrapResourceRows(parsed);
}

export async function listRolePolicies(tenantId?: string): Promise<RolePermissionPolicy[]> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.list(tenantId));
    return extractRolePolicyRows(response)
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
  clearInFlightPermissionReads();
  const payload = rolePermissionPolicyInputSchema.parse(input);
  const response = await apiClient.post<unknown>(endpoints.permissions.create, payload);
  clearInFlightPermissionReads();
  return normalizeRolePolicy(response);
}

export async function updateRolePolicy(
  permissionId: string,
  input: Partial<RolePermissionPolicyInput>,
): Promise<RolePermissionPolicy | null> {
  clearInFlightPermissionReads();
  const response = await apiClient.put<unknown>(endpoints.permissions.update(permissionId), input);
  clearInFlightPermissionReads();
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
  clearInFlightPermissionReads();
  const payload = seedDefaultPoliciesRequestSchema.parse(input);
  const response = await apiClient.post<unknown>(endpoints.permissions.seedDefaults, payload);
  clearInFlightPermissionReads();
  return response;
}

export async function repairAccessControl(): Promise<unknown> {
  clearInFlightPermissionReads();
  const response = await apiClient.post<unknown>(endpoints.permissions.repair, {});
  clearInFlightPermissionReads();
  return response;
}

export async function getUserPermissions(
  userId: ResourceId,
): Promise<UserPermissionResolution | null> {
  try {
    const response = await apiClient.get<unknown>(endpoints.permissions.byUser(userId));
    return normalizeUserPermissionResolution(response);
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function upsertUserPermissions(
  userId: ResourceId,
  input: UserPermissionOverrideInput,
): Promise<UserPermissionResolution | null> {
  clearInFlightPermissionReads();
  const payload = userPermissionOverrideInputSchema.parse(input);
  const response = await apiClient.put<unknown>(endpoints.permissions.byUser(userId), payload);
  clearInFlightPermissionReads();
  return normalizeUserPermissionResolution(response);
}

export async function resetUserPermissions(
  userId: ResourceId,
): Promise<UserPermissionResolution | null> {
  clearInFlightPermissionReads();
  try {
    const response = await apiClient.delete<unknown>(endpoints.permissions.byUser(userId));
    clearInFlightPermissionReads();
    return normalizeUserPermissionResolution(response);
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}
