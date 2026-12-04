'use client';

import { useCallback, useEffect, useState } from 'react';
import { useOrganization } from '@/contexts/organization-context';

export interface UseColumnPreferencesOptions<TColumnId extends string> {
  storageKey: string;
  validIds: readonly TColumnId[];
  defaultColumns: readonly TColumnId[];
  requiredColumns: readonly TColumnId[];
  tenantScope?: string | null;
}

export function resolveColumnStorageKey(storageKey: string, tenantId?: string | null): string {
  const trimmedTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
  return trimmedTenantId ? `${storageKey}::tenant:${trimmedTenantId}` : storageKey;
}

export function validateColumnSelection<TColumnId extends string>(
  value: unknown,
  validIds: readonly TColumnId[],
  requiredColumns: readonly TColumnId[],
): TColumnId[] | null {
  if (!Array.isArray(value)) return null;
  const validSet = new Set<string>(validIds);
  const selected = value.filter(
    (item): item is TColumnId => typeof item === 'string' && validSet.has(item),
  );
  if (!requiredColumns.every((id) => selected.includes(id))) {
    return null;
  }
  return Array.from(new Set(selected));
}

export function useColumnPreferences<TColumnId extends string>({
  storageKey,
  validIds,
  defaultColumns,
  requiredColumns,
  tenantScope,
}: UseColumnPreferencesOptions<TColumnId>) {
  const { organizationId } = useOrganization();
  const scopedKey = resolveColumnStorageKey(storageKey, tenantScope ?? organizationId);
  const [visibleColumns, setVisibleColumns] = useState<TColumnId[]>(() => [...defaultColumns]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(scopedKey);
        if (!stored) {
          setVisibleColumns([...defaultColumns]);
          return;
        }
        const parsed = validateColumnSelection(
          JSON.parse(stored) as unknown,
          validIds,
          requiredColumns,
        );
        if (parsed) {
          setVisibleColumns(parsed);
        }
      } catch {
        try {
          window.localStorage.removeItem(scopedKey);
        } catch {
          // Ignore storage cleanup errors when storage is restricted.
        }
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [defaultColumns, requiredColumns, scopedKey, validIds]);

  const applyColumns = useCallback(
    (columns: TColumnId[]) => {
      const valid = validateColumnSelection(columns, validIds, requiredColumns);
      if (!valid) return;
      setVisibleColumns(valid);
      try {
        window.localStorage.setItem(scopedKey, JSON.stringify(valid));
      } catch {
        // Keep the applied columns for this session if storage is unavailable.
      }
    },
    [requiredColumns, scopedKey, validIds],
  );

  const resetColumns = useCallback(
    () => applyColumns([...defaultColumns]),
    [applyColumns, defaultColumns],
  );

  return { visibleColumns, applyColumns, resetColumns };
}
