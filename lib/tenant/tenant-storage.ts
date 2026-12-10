export const ACTIVE_SANGH_STORAGE_KEY = 'active_sangh_branch';
export const KNOWN_SANGH_STORAGE_KEY = 'known_sangh_branches';
export const ACTIVE_BRANCH_STORAGE_PREFIX = 'active_branch:';
export const RECONCILED_SNAPSHOT_STORAGE_KEY = 'billing:reconciled-vehicle-snapshots';

const branchStorageListeners = new Set<() => void>();
const sanghStorageListeners = new Set<() => void>();

function notifyListeners(listeners: Set<() => void>): void {
  for (const listener of listeners) {
    listener();
  }
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function branchStorageKey(tenantId: string | null, userId?: string | null): string {
  const tenant = tenantId?.trim() || 'default';
  const user = userId?.trim().toLowerCase() || 'anonymous';
  return `${ACTIVE_BRANCH_STORAGE_PREFIX}${tenant}:${user}`;
}

export function subscribeBranchSelection(listener: () => void): () => void {
  branchStorageListeners.add(listener);
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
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

export function subscribeSanghSelection(listener: () => void): () => void {
  sanghStorageListeners.add(listener);
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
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

export function readStoredBranchId(
  tenantId: string | null,
  userId?: string | null,
): string | null {
  const storage = getSessionStorage();
  if (!storage || !tenantId?.trim() || !userId?.trim()) return null;
  try {
    const raw = storage.getItem(branchStorageKey(tenantId, userId));
    return raw?.trim() || null;
  } catch {
    return null;
  }
}

export function writeStoredBranchId(
  tenantId: string | null,
  userId: string | null | undefined,
  branchId: string | null,
): void {
  const storage = getSessionStorage();
  const normalizedTenant = tenantId?.trim();
  const normalizedUser = userId?.trim();
  if (!storage || !normalizedTenant || !normalizedUser) return;
  try {
    const key = branchStorageKey(normalizedTenant, normalizedUser);
    if (branchId?.trim()) {
      storage.setItem(key, branchId.trim());
    } else {
      storage.removeItem(key);
    }
    // Remove any legacy unscoped tenant key so it cannot linger across users.
    storage.removeItem(`${ACTIVE_BRANCH_STORAGE_PREFIX}${normalizedTenant}`);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(branchStorageListeners);
}

export function readStoredSanghBranch(): string | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_SANGH_STORAGE_KEY);
    return raw?.trim() || null;
  } catch {
    return null;
  }
}

export function writeStoredSanghBranch(branch: string | null): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    if (branch?.trim()) {
      storage.setItem(ACTIVE_SANGH_STORAGE_KEY, branch.trim());
    } else {
      storage.removeItem(ACTIVE_SANGH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(sanghStorageListeners);
}

export function readStoredKnownTenantsRaw(): string {
  const storage = getSessionStorage();
  if (!storage) return '[]';
  try {
    return storage.getItem(KNOWN_SANGH_STORAGE_KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

export function writeStoredKnownTenant(branch: string): void {
  const storage = getSessionStorage();
  const trimmed = branch.trim();
  if (!storage || !trimmed) return;
  try {
    const existing = JSON.parse(readStoredKnownTenantsRaw()) as unknown;
    const seen = new Set<string>();
    const merged: string[] = [];
    for (const candidate of [
      ...(Array.isArray(existing) ? existing : []),
      trimmed,
    ]) {
      if (typeof candidate !== 'string') continue;
      const cleaned = candidate.trim();
      if (!cleaned) continue;
      const normalized = cleaned.toLocaleLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      merged.push(cleaned);
    }
    storage.setItem(KNOWN_SANGH_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  notifyListeners(sanghStorageListeners);
}

export function clearStoredTenantSelections(): void {
  const storage = getSessionStorage();
  if (storage) {
    try {
      storage.removeItem(ACTIVE_SANGH_STORAGE_KEY);
      storage.removeItem(KNOWN_SANGH_STORAGE_KEY);
      storage.removeItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
      if (typeof storage.length === 'number' && typeof storage.key === 'function') {
        const branchKeysToRemove: string[] = [];
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index);
          if (typeof key === 'string' && key.startsWith(ACTIVE_BRANCH_STORAGE_PREFIX)) {
            branchKeysToRemove.push(key);
          }
        }
        for (const key of branchKeysToRemove) {
          storage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage errors.
    }
  }
  notifyListeners(sanghStorageListeners);
  notifyListeners(branchStorageListeners);
}
