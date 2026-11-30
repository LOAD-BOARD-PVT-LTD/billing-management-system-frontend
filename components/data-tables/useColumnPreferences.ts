'use client';

import { useCallback, useEffect, useState } from 'react';

export interface UseColumnPreferencesOptions<TColumnId extends string> {
  storageKey: string;
  validIds: readonly TColumnId[];
  defaultColumns: readonly TColumnId[];
  requiredColumns: readonly TColumnId[];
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
}: UseColumnPreferencesOptions<TColumnId>) {
  const [visibleColumns, setVisibleColumns] = useState<TColumnId[]>(() => [...defaultColumns]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(storageKey);
        if (!stored) return;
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
          window.localStorage.removeItem(storageKey);
        } catch {
          // Ignore storage cleanup errors when storage is restricted.
        }
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [requiredColumns, storageKey, validIds]);

  const applyColumns = useCallback(
    (columns: TColumnId[]) => {
      const valid = validateColumnSelection(columns, validIds, requiredColumns);
      if (!valid) return;
      setVisibleColumns(valid);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(valid));
      } catch {
        // Keep the applied columns for this session if storage is unavailable.
      }
    },
    [requiredColumns, storageKey, validIds],
  );

  const resetColumns = useCallback(
    () => applyColumns([...defaultColumns]),
    [applyColumns, defaultColumns],
  );

  return { visibleColumns, applyColumns, resetColumns };
}
