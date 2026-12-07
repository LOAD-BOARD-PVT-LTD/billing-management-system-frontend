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

const ACTIVE_SANGH_STORAGE_KEY = 'active_sangh_branch';
const KNOWN_SANGH_STORAGE_KEY = 'known_sangh_branches';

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

const TenantContext = createContext<TenantContextValue | null>(null);
const branchStorageListeners = new Set<() => void>();
const sanghStorageListeners = new Set<() => void>();

function notifyListeners(listeners: Set<() => void>) {
  for (const listener of listeners) {
    listener();
  }
}

function branchStorageKey(tenantId: string | null): string {
  return `active_branch:${tenantId ?? 'default'}`;
}

function subscribeBranchSelection(listener: () => void): () => void {
  branchStorageListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      branchStorageListeners.delete(listener);
    };
  }
  const onStorage = () => listener();
  window.addEventListener('storage', onStorage);
  return () => {
    branchStorageListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function subscribeSanghSelection(listener: () => void): () => void {
  sanghStorageListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      sanghStorageListeners.delete(listener);
    };
  }
  const onStorage = () => listener();
  window.addEventListener('storage', onStorage);
  return () => {
    sanghStorageListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function readStoredBranchId(tenantId: string | null): string | null {
  if (typeof window === 'undefined' || !tenantId) return null;
  try {
    const raw = window.sessionStorage.getItem(branchStorageKey(tenantId));
    return raw?.trim() || null;
  } catch {
    return null;
  }
}

function writeStoredBranchId(tenantId: string | null, branchId: string | null): void {
  if (typeof window === 'undefined' || !tenantId) return;
  try {
    const key = branchStorageKey(tenantId);
    if (branchId?.trim()) {
      window.sessionStorage.setItem(key, branchId.trim());
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(branchStorageListeners);
}

function readStoredSanghBranch(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_SANGH_STORAGE_KEY);
    return raw?.trim() || null;
  } catch {
    return null;
  }
}

function writeStoredSanghBranch(branch: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (branch?.trim()) {
      window.sessionStorage.setItem(ACTIVE_SANGH_STORAGE_KEY, branch.trim());
    } else {
      window.sessionStorage.removeItem(ACTIVE_SANGH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(sanghStorageListeners);
}

function readStoredKnownTenantsRaw(): string {
  if (typeof window === 'undefined') return '[]';
  try {
    return window.sessionStorage.getItem(KNOWN_SANGH_STORAGE_KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

function writeStoredKnownTenant(branch: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = branch.trim();
  if (!trimmed) return;
  try {
    const existing = JSON.parse(readStoredKnownTenantsRaw()) as unknown;
    const list = Array.isArray(existing)
      ? existing.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      : [];
    const merged = mergeAvailableTenants({ extraTenants: [...list, trimmed] });
    window.sessionStorage.setItem(KNOWN_SANGH_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(sanghStorageListeners);
}

function clearStoredTenantSelections(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ACTIVE_SANGH_STORAGE_KEY);
    window.sessionStorage.removeItem(KNOWN_SANGH_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  notifyListeners(sanghStorageListeners);
}

export function TenantProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, authReady, user } = useAuth();
  const queryClient = useContext(QueryClientContext);
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { permissions } = usePermissions();
  const { organizationId } = useOrganization();
  const { records: branchRecords, isLoading: isLoadingBranches } = useBranches({
    enabled: isAuthenticated && !bootstrapLoading,
  });
  const branches = useMemo(() => {
    const source = branchRecords.length > 0 ? branchRecords : (bootstrap?.branches ?? []);
    return [...source].sort((left, right) => {
      const leftNum = Number(left.id);
      const rightNum = Number(right.id);
      if (Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum !== rightNum) {
        return leftNum - rightNum;
      }
      return left.id.localeCompare(right.id, 'en', { numeric: true });
    });
  }, [bootstrap?.branches, branchRecords]);
  const selectableBranchesQuery = useSelectableBranches(isAuthenticated && !bootstrapLoading);
  const selectableBranches = selectableBranchesQuery.data;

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

  const defaultSanghBranch = useMemo(() => {
    if (!isAuthenticated) return null;
    return user?.sanghBranch?.trim() || bootstrapSanghBranch || null;
  }, [bootstrapSanghBranch, isAuthenticated, user?.sanghBranch]);

  const sanghBranch = useMemo(() => {
    if (!isAuthenticated) return null;
    return storedSanghBranch?.trim() || defaultSanghBranch || null;
  }, [defaultSanghBranch, isAuthenticated, storedSanghBranch]);

  const requestTenantHeaderValue = useMemo(() => {
    if (!isAuthenticated) return null;
    return resolveTenantHeaderValue({
      sanghBranch: storedSanghBranch?.trim() || user?.sanghBranch,
      fallbackSanghBranch: bootstrapSanghBranch,
      tenantId,
    });
  }, [bootstrapSanghBranch, isAuthenticated, storedSanghBranch, tenantId, user?.sanghBranch]);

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

  const sthaniyaBranches = useMemo(
    () => (isAuthenticated ? (selectableBranches?.sthaniyaBranches ?? []) : []),
    [isAuthenticated, selectableBranches?.sthaniyaBranches],
  );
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
  const canSelectAllBranches = isAuthenticated
    ? Boolean(selectableBranches?.canSelectAllBranches)
    : false;

  const storedBranchId = useSyncExternalStore(
    subscribeBranchSelection,
    () => (isAuthenticated ? readStoredBranchId(tenantId) : null),
    () => null,
  );

  const bootstrapUserBranchId = useMemo(
    () => (isAuthenticated ? extractBootstrapUserBranchId(bootstrap) : null),
    [bootstrap, isAuthenticated],
  );

  const activeBranchId = useMemo(() => {
    if (!isAuthenticated) return null;
    const allowedIds = new Set(allowedBranches.map((branch) => branch.id));

    if (storedBranchId && (allowedIds.size === 0 || allowedIds.has(storedBranchId))) {
      return storedBranchId;
    }

    if (bootstrapUserBranchId && (allowedIds.size === 0 || allowedIds.has(bootstrapUserBranchId))) {
      return bootstrapUserBranchId;
    }

    const userBranchId = user?.branchId?.trim() || null;
    if (userBranchId && (allowedIds.size === 0 || allowedIds.has(userBranchId))) {
      return userBranchId;
    }

    return allowedBranches[0]?.id ?? null;
  }, [allowedBranches, bootstrapUserBranchId, isAuthenticated, storedBranchId, user?.branchId]);

  const activeBranch = useMemo(
    () => allowedBranches.find((branch) => branch.id === activeBranchId) ?? null,
    [activeBranchId, allowedBranches],
  );

  useEffect(() => {
    if (!isAuthenticated || !tenantId || storedBranchId || !activeBranchId || allowedBranches.length === 0) {
      return;
    }
    writeStoredBranchId(tenantId, activeBranchId);
  }, [activeBranchId, allowedBranches.length, isAuthenticated, storedBranchId, tenantId]);

  const setActiveBranchId = useCallback(
    (branchId: string | null) => {
      if (!isAuthenticated || !tenantId) return;
      const trimmed = branchId?.trim() || null;
      if (trimmed && allowedBranches.length > 0 && !allowedBranches.some((b) => b.id === trimmed)) {
        return;
      }
      writeStoredBranchId(tenantId, trimmed);
    },
    [allowedBranches, isAuthenticated, tenantId],
  );

  const setActiveSanghBranch = useCallback(
    (branch: string | null) => {
      if (!isAuthenticated) return;
      const normalized = branch?.trim() || null;
      writeStoredSanghBranch(normalized);
      writeStoredBranchId(tenantId, null);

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
    [bootstrapSanghBranch, isAuthenticated, queryClient, tenantId, user?.sanghBranch],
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
      isLoadingBranches: isLoadingBranches || selectableBranchesQuery.isLoading,
    }),
    [
      activeBranch,
      activeBranchId,
      allowedBranches,
      availableTenants,
      canSelectAllBranches,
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
