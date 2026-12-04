'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createRolePolicy,
  fetchPermissionCatalog,
  getRolePolicy,
  listRolePolicies,
  repairAccessControl,
  seedDefaultRolePolicies,
  updateRolePolicy,
} from '@/features/permissions/api/permission-resource.api';
import type {
  RolePermissionPolicyInput,
  SeedDefaultPoliciesInput,
} from '@/features/permissions/schemas/permission.schema';
import { permissionsKeys } from '@/lib/query/query-keys';

export function usePermissionResources(tenantId?: string) {
  const queryClient = useQueryClient();

  const catalogQuery = useQuery({
    queryKey: permissionsKeys.catalog(),
    queryFn: fetchPermissionCatalog,
    staleTime: 10 * 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 30 * 60 * 1000,
  });

  const policiesQuery = useQuery({
    queryKey: permissionsKeys.policies(tenantId),
    queryFn: () => listRolePolicies(tenantId),
    staleTime: 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 10 * 60 * 1000,
  });

  const invalidateAll = () => queryClient.invalidateQueries({ queryKey: permissionsKeys.all });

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

  return {
    catalog: catalogQuery.data ?? { resources: [] },
    policies: policiesQuery.data ?? [],
    isLoading: catalogQuery.isLoading || policiesQuery.isLoading,
    isMutating: (
      createMutation.isPending
      || updateMutation.isPending
      || seedMutation.isPending
      || repairMutation.isPending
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
    staleTime: 60 * 1000,
    gcTime: typeof window === 'undefined' ? Infinity : 10 * 60 * 1000,
  });
}
