'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createRolePolicy,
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
import type {
  RolePermissionPolicyInput,
  SeedDefaultPoliciesInput,
  UserPermissionOverrideInput,
} from '@/features/permissions/schemas/permission.schema';
import { bootstrapKeys, permissionsKeys } from '@/lib/query/query-keys';

export function usePermissionResources(tenantId?: string) {
  const queryClient = useQueryClient();

  const catalogQuery = useQuery({
    queryKey: permissionsKeys.catalog(),
    queryFn: fetchPermissionCatalog,
  });

  const policiesQuery = useQuery({
    queryKey: permissionsKeys.policies(tenantId),
    queryFn: () => listRolePolicies(tenantId),
  });

  const invalidateAll = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: permissionsKeys.all }),
    queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
  ]);

  const createMutation = useMutation({
    mutationFn: (input: RolePermissionPolicyInput) => createRolePolicy(input),
    onSuccess: invalidateAll,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<RolePermissionPolicyInput> }) => (
      updateRolePolicy(id, input)
    ),
    onSuccess: invalidateAll,
  });

  const seedMutation = useMutation({
    mutationFn: (input: SeedDefaultPoliciesInput) => seedDefaultRolePolicies(input),
    onSuccess: invalidateAll,
  });

  const repairMutation = useMutation({
    mutationFn: () => repairAccessControl(),
    onSuccess: invalidateAll,
  });

  const upsertUserPermissionsMutation = useMutation({
    mutationFn: ({ userId, input }: { userId: string | number; input: UserPermissionOverrideInput }) => (
      upsertUserPermissions(userId, input)
    ),
    onSuccess: invalidateAll,
  });

  const resetUserPermissionsMutation = useMutation({
    mutationFn: (userId: string | number) => resetUserPermissions(userId),
    onSuccess: invalidateAll,
  });

  return {
    catalog: catalogQuery.data ?? { resources: [] },
    policies: policiesQuery.data ?? [],
    isLoading: catalogQuery.isLoading || policiesQuery.isLoading,
    isFetching: catalogQuery.isFetching || policiesQuery.isFetching,
    isMutating: (
      createMutation.isPending
      || updateMutation.isPending
      || seedMutation.isPending
      || repairMutation.isPending
      || upsertUserPermissionsMutation.isPending
      || resetUserPermissionsMutation.isPending
    ),
    error: (
      (policiesQuery.error instanceof Error ? policiesQuery.error.message : null)
      ?? (catalogQuery.error instanceof Error ? catalogQuery.error.message : null)
    ),
    reload: () => Promise.all([policiesQuery.refetch(), catalogQuery.refetch()]),
    createPolicy: createMutation.mutateAsync,
    updatePolicy: updateMutation.mutateAsync,
    seedDefaults: seedMutation.mutateAsync,
    repairAccess: repairMutation.mutateAsync,
    upsertUserPermissions: upsertUserPermissionsMutation.mutateAsync,
    resetUserPermissions: resetUserPermissionsMutation.mutateAsync,
  };
}

export function useRolePermissionPolicy(
  tenantId: string | undefined,
  role: string | undefined,
  enabled = true,
) {
  const normalizedTenant = tenantId?.trim() || 'default';
  const normalizedRole = role?.trim() || '';

  return useQuery({
    queryKey: permissionsKeys.byTenantRole(normalizedTenant, normalizedRole),
    queryFn: () => getRolePolicy(normalizedTenant, normalizedRole),
    enabled: enabled && Boolean(normalizedRole),
  });
}

export function useUserPermissionPolicy(
  userId: string | number | undefined,
  enabled = true,
) {
  const normalizedUserId = userId !== undefined && userId !== null ? String(userId).trim() : '';

  return useQuery({
    queryKey: permissionsKeys.byUser(normalizedUserId),
    queryFn: () => getUserPermissions(normalizedUserId),
    enabled: enabled && Boolean(normalizedUserId),
  });
}
