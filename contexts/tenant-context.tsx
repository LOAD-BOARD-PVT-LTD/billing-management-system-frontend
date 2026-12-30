'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { QueryClientContext } from '@tanstack/react-query';

import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { BootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import { usePermissions } from '@/features/permissions/hooks/usePermissions';
import { useSelectableBranches } from '@/features/permissions/hooks/useSelectableBranches';
import { filterAllowedBranches } from '@/features/permissions/utils/permission-helpers';
import { mergeAvailableTenants } from '@/features/platform/utils/platform-access';
import {
  clearApiRequestContext,
  resolveTenantHeaderValue,
  setApiRequestContext,
} from '@/lib/api/request-context';
import { asRecord } from '@/lib/api/resource-utils';
import {
  clearStoredTenantSelections,
  readStoredBranchId,
  readStoredKnownTenantsRaw,
  readStoredSanghBranch,
  subscribeBranchSelection,
  subscribeSanghSelection,
  writeStoredBranchId,
  writeStoredKnownTenant,
  writeStoredSanghBranch,
} from '@/lib/tenant/tenant-storage';

export { clearStoredTenantSelections };

export interface TenantContextValue {
  tenantId: string | null;
  sanghBranch: string | null;
  activeBranchId: string | null;
  activeBranch: BranchRecord | null;
  allowedBranches: BranchRecord[];
  sthaniyaBranches: string[];
  availableTenants: string[];
  canSelectAllBranches: boolean;
  setActiveBranchId: (branchId: string | null) => void;
  setActiveSanghBranch: (branch: string | null) => void;
  registerKnownTenant: (branch: string) => void;
  isLoadingBranches: boolean;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export function resolveActiveBranchId(params: {
  isAuthenticated: boolean;
  allowedBranches: readonly Pick<BranchRecord, 'id'>[];
  storedBranchId: string | null;
  bootstrapUserBranchId: string | null;
  userBranchId: string | null;
  canSelectAllBranches: boolean;
}): string | null {
  if (!params.isAuthenticated) return null;
  const allowedIds = new Set(params.allowedBranches.map((branch) => branch.id));
  const isAllowed = (id: string | null | undefined): id is string => {
    const trimmed = id?.trim() ?? '';
    return Boolean(trimmed) && (allowedIds.size === 0 || allowedIds.has(trimmed));
  };

  const assignedBranchId = params.bootstrapUserBranchId?.trim() || params.userBranchId?.trim() || null;
  if (!params.canSelectAllBranches && isAllowed(assignedBranchId)) {
    return assignedBranchId;
  }
  if (isAllowed(params.storedBranchId)) {
    return params.storedBranchId.trim();
  }
  if (isAllowed(params.bootstrapUserBranchId)) {
    return params.bootstrapUserBranchId.trim();
  }
  if (isAllowed(params.userBranchId)) {
    return params.userBranchId.trim();
  }
  return params.allowedBranches[0]?.id ?? null;
}

function readNonEmptyString(
  record: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): string | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function extractBootstrapUserBranchId(bootstrap: BootstrapPayload | null): string | null {
  if (!bootstrap?.user) return null;
  return readNonEmptyString(bootstrap.user, ['branchId', 'branch_id', 'BranchId']);
}

function extractBootstrapSanghBranch(bootstrap: BootstrapPayload | null): string | null {
  if (!bootstrap) return null;
  const fromUser = readNonEmptyString(bootstrap.user, ['sanghBranch', 'SanghBranch', 'sangh_branch']);
  if (fromUser) return fromUser;

  const settingsResolved = asRecord(bootstrap.settingsResolved);
  const integrations = asRecord(settingsResolved?.integrations);
  const tqms = asRecord(integrations?.tqms);
  const fromTqms = readNonEmptyString(tqms, ['SanghBranch', 'sanghBranch', 'sangh_branch']);
  if (fromTqms) return fromTqms;

  return readNonEmptyString(settingsResolved, ['SanghBranch', 'sanghBranch', 'sangh_branch']);
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, authReady, user } = useAuth();
  const queryClient = useContext(QueryClientContext);
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { permissions } = usePermissions();
  const { organizationId } = useOrganization();
  const hasBootstrapBranches = Boolean(bootstrap?.hasCompleteBranchDetails && bootstrap.branches.length > 0);
  const hasBootstrapAccess = Boolean(bootstrap?.access);
  const { records: branchRecords, isLoading: isLoadingBranches } = useBranches({
    enabled: isAuthenticated && !bootstrapLoading && !hasBootstrapBranches,
  });
  const branches = useMemo(() => {
    const source = hasBootstrapBranches
      ? (bootstrap?.branches ?? [])
      : branchRecords.length > 0
        ? branchRecords
        : (bootstrap?.branches ?? []);
    return [...source].sort((left, right) => {
      const leftNum = Number(left.id);
      const rightNum = Number(right.id);
      if (Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum !== rightNum) {
        return leftNum - rightNum;
      }
      return left.id.localeCompare(right.id, 'en', { numeric: true });
    });
  }, [bootstrap?.branches, branchRecords, hasBootstrapBranches]);
  const selectableBranchesQuery = useSelectableBranches(
    isAuthenticated && !bootstrapLoading && !hasBootstrapAccess,
  );
  const selectableBranches = hasBootstrapAccess
    ? (bootstrap?.access ?? null)
    : selectableBranchesQuery.data;

  const tenantId = useMemo(() => {
    if (!isAuthenticated) return null;
    return (
      user?.tenantId?.trim()
      || permissions.tenantId?.trim()
      || organizationId?.trim()
      || null
    );
  }, [isAuthenticated, organizationId, permissions.tenantId, user?.tenantId]);

  const bootstrapSanghBranch = useMemo(
    () => (isAuthenticated ? extractBootstrapSanghBranch(bootstrap) : null),
    [bootstrap, isAuthenticated],
  );

  const storedSanghBranch = useSyncExternalStore(
    subscribeSanghSelection,
    () => (isAuthenticated ? readStoredSanghBranch() : null),
    () => null,
  );

  const storedKnownTenantsRaw = useSyncExternalStore(
    subscribeSanghSelection,
    () => (isAuthenticated ? readStoredKnownTenantsRaw() : '[]'),
    () => '[]',
  );

  const extraTenants = useMemo(() => {
    try {
      const parsed = JSON.parse(storedKnownTenantsRaw) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        : [];
    } catch {
      return [];
    }
  }, [storedKnownTenantsRaw]);

  useEffect(() => {
    if (authReady && !isAuthenticated) {
      clearStoredTenantSelections();
    }
  }, [authReady, isAuthenticated]);

  const sthaniyaBranches = useMemo(
    () => (isAuthenticated ? (selectableBranches?.sthaniyaBranches ?? []) : []),
    [isAuthenticated, selectableBranches?.sthaniyaBranches],
  );

  const defaultSanghBranch = useMemo(() => {
    if (!isAuthenticated) return null;
    return user?.sanghBranch?.trim()
      || bootstrapSanghBranch
      || sthaniyaBranches[0]?.trim()
      || null;
  }, [bootstrapSanghBranch, isAuthenticated, sthaniyaBranches, user?.sanghBranch]);

  const isSuperAdmin = user?.role?.trim().toLowerCase() === 'superadmin';

  const sanghBranch = useMemo(() => {
    if (!isAuthenticated) return null;
    const stored = storedSanghBranch?.trim() || null;
    if (stored && (isSuperAdmin || !defaultSanghBranch)) {
      return stored;
    }
    return defaultSanghBranch || stored || null;
  }, [defaultSanghBranch, isAuthenticated, isSuperAdmin, storedSanghBranch]);

  const requestTenantHeaderValue = useMemo(() => {
    if (!isAuthenticated) return null;
    return resolveTenantHeaderValue({
      sanghBranch,
      fallbackSanghBranch: bootstrapSanghBranch,
      tenantId,
    });
  }, [bootstrapSanghBranch, isAuthenticated, sanghBranch, tenantId]);

  const allowedBranches = useMemo(() => {
    if (!isAuthenticated) return [];
    if (selectableBranches) {
      if (selectableBranches.allBranches || selectableBranches.canSelectAllBranches) {
        return [...branches];
      }
      if (selectableBranches.sthaniyaBranches.length > 0) {
        const allowedKeys = new Set(
          selectableBranches.sthaniyaBranches.map((entry) => entry.trim().toLowerCase()),
        );
        const matched = branches.filter((branch) => {
          const candidates = [branch.id, branch.code, branch.name]
            .filter((value) => value !== undefined && value !== null)
            .map((value) => String(value).trim().toLowerCase());
          return candidates.some((candidate) => allowedKeys.has(candidate));
        });
        if (matched.length > 0) {
          return matched;
        }
      }
    }
    return filterAllowedBranches(branches, permissions);
  }, [branches, isAuthenticated, permissions, selectableBranches]);

  const availableTenants = useMemo(
    () => (isAuthenticated
      ? mergeAvailableTenants({
          sthaniyaBranches,
          currentSanghBranch: sanghBranch,
          fallbackSanghBranch: defaultSanghBranch,
          extraTenants,
        })
      : []),
    [defaultSanghBranch, extraTenants, isAuthenticated, sanghBranch, sthaniyaBranches],
  );
  const userStorageId = isAuthenticated
    ? (user?.id?.trim() || user?.email?.trim() || null)
    : null;

  const canSelectAllBranches = isAuthenticated
    ? Boolean(selectableBranches?.canSelectAllBranches)
    : false;

  const storedBranchId = useSyncExternalStore(
    subscribeBranchSelection,
    () => (isAuthenticated ? readStoredBranchId(tenantId, userStorageId) : null),
    () => null,
  );

  const bootstrapUserBranchId = useMemo(
    () => (isAuthenticated ? extractBootstrapUserBranchId(bootstrap) : null),
    [bootstrap, isAuthenticated],
  );

  const activeBranchId = useMemo(
    () => resolveActiveBranchId({
      isAuthenticated,
      allowedBranches,
      storedBranchId,
      bootstrapUserBranchId,
      userBranchId: user?.branchId?.trim() || null,
      canSelectAllBranches,
    }),
    [
      allowedBranches,
      bootstrapUserBranchId,
      canSelectAllBranches,
      isAuthenticated,
      storedBranchId,
      user?.branchId,
    ],
  );

  const activeBranch = useMemo(
    () => allowedBranches.find((branch) => branch.id === activeBranchId) ?? null,
    [activeBranchId, allowedBranches],
  );

  useEffect(() => {
    if (
      !isAuthenticated
      || !tenantId
      || !userStorageId
      || storedBranchId
      || !activeBranchId
      || allowedBranches.length === 0
    ) {
      return;
    }
    writeStoredBranchId(tenantId, userStorageId, activeBranchId);
  }, [activeBranchId, allowedBranches.length, isAuthenticated, storedBranchId, tenantId, userStorageId]);

  const setActiveBranchId = useCallback(
    (branchId: string | null) => {
      if (!isAuthenticated || !tenantId || !userStorageId) return;
      const trimmed = branchId?.trim() || null;
      if (trimmed && allowedBranches.length > 0 && !allowedBranches.some((b) => b.id === trimmed)) {
        return;
      }
      writeStoredBranchId(tenantId, userStorageId, trimmed);
    },
    [allowedBranches, isAuthenticated, tenantId, userStorageId],
  );

  const setActiveSanghBranch = useCallback(
    (branch: string | null) => {
      if (!isAuthenticated) return;
      const normalized = branch?.trim() || null;
      writeStoredSanghBranch(normalized);
      writeStoredBranchId(tenantId, userStorageId, null);

      const nextHeader = resolveTenantHeaderValue({
        sanghBranch: normalized ?? user?.sanghBranch,
        fallbackSanghBranch: bootstrapSanghBranch,
        tenantId,
      });
      setApiRequestContext({
        tenantId: nextHeader,
        branchId: null,
      });

      if (queryClient) {
        void queryClient.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== 'access',
        });
      }
    },
    [bootstrapSanghBranch, isAuthenticated, queryClient, tenantId, user?.sanghBranch, userStorageId],
  );

  const registerKnownTenant = useCallback(
    (branch: string) => {
      if (!isAuthenticated) return;
      const trimmed = branch.trim();
      if (!trimmed) return;
      writeStoredKnownTenant(trimmed);
      setActiveSanghBranch(trimmed);
    },
    [isAuthenticated, setActiveSanghBranch],
  );

  useEffect(() => {
    if (!isAuthenticated) {
      clearApiRequestContext();
      return;
    }
    setApiRequestContext({
      tenantId: requestTenantHeaderValue,
      branchId: activeBranchId,
    });
  }, [activeBranchId, isAuthenticated, requestTenantHeaderValue]);

  const value = useMemo<TenantContextValue>(
    () => ({
      tenantId,
      sanghBranch,
      activeBranchId,
      activeBranch,
      allowedBranches,
      sthaniyaBranches,
      availableTenants,
      canSelectAllBranches,
      setActiveBranchId,
      setActiveSanghBranch,
      registerKnownTenant,
      isLoadingBranches: (
        bootstrapLoading
        || (!hasBootstrapBranches && isLoadingBranches)
        || (!hasBootstrapAccess && selectableBranchesQuery.isLoading)
      ),
    }),
    [
      activeBranch,
      activeBranchId,
      allowedBranches,
      availableTenants,
      bootstrapLoading,
      canSelectAllBranches,
      hasBootstrapAccess,
      hasBootstrapBranches,
      isLoadingBranches,
      registerKnownTenant,
      sanghBranch,
      selectableBranchesQuery.isLoading,
      setActiveBranchId,
      setActiveSanghBranch,
      sthaniyaBranches,
      tenantId,
    ],
  );

  return (
    <TenantContext.Provider value={value}>
      {children}
    </TenantContext.Provider>
  );
}

export function useOptionalTenantContext(): TenantContextValue | null {
  return useContext(TenantContext);
}

export function useTenantContext(): TenantContextValue {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenantContext must be used inside TenantProvider');
  }
  return context;
}
