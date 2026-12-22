import type { ReceiptRecord } from '@/features/receipts/model/receipt';

export interface RepairedReceiptMeta {
  reason: string;
  at: string;
}

const STORAGE_KEY_PREFIX = 'billing:repaired-receipts:';
const MAX_STORED_ENTRIES = 500;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeRepairedReceipts(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(STORAGE_KEY_PREFIX)) {
      listener();
    }
  };
  window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

export function readRepairedReceiptsSnapshot(tenantScope: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(getStorageKey(tenantScope)) ?? '';
  } catch {
    return '';
  }
}

export function parseRepairedReceiptsSnapshot(
  raw: string,
): Record<string, RepairedReceiptMeta> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: Record<string, RepairedReceiptMeta> = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (id.trim() && isValidEntry(entry)) {
        map[id] = { reason: entry.reason, at: entry.at };
      }
    }
    return map;
  } catch {
    return {};
  }
}

function normalizeScope(tenantScope: string): string {
  const cleaned = tenantScope.trim().toLowerCase();
  return cleaned || 'default';
}

function getStorageKey(tenantScope: string): string {
  return `${STORAGE_KEY_PREFIX}${normalizeScope(tenantScope)}`;
}

function isValidEntry(value: unknown): value is RepairedReceiptMeta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.reason === 'string' && typeof record.at === 'string';
}

export function readRepairedReceiptsMap(
  tenantScope: string,
): Record<string, RepairedReceiptMeta> {
  return parseRepairedReceiptsSnapshot(readRepairedReceiptsSnapshot(tenantScope));
}

export function recordRepairedReceipt(
  tenantScope: string,
  receiptId: string,
  entry: RepairedReceiptMeta,
): void {
  const normalizedId = receiptId.trim();
  if (!normalizedId || typeof window === 'undefined') return;
  try {
    const current = readRepairedReceiptsMap(tenantScope);
    current[normalizedId] = {
      reason: entry.reason.trim(),
      at: entry.at.trim() || new Date().toISOString(),
    };
    const entries = Object.entries(current);
    const trimmed = entries.length > MAX_STORED_ENTRIES
      ? entries
          .sort(([, a], [, b]) => Date.parse(b.at) - Date.parse(a.at))
          .slice(0, MAX_STORED_ENTRIES)
      : entries;
    window.localStorage.setItem(
      getStorageKey(tenantScope),
      JSON.stringify(Object.fromEntries(trimmed)),
    );
    notifyListeners();
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function applyRepairedReceiptOverlay(
  rows: readonly ReceiptRecord[],
  overlay: Record<string, RepairedReceiptMeta>,
): ReceiptRecord[] {
  const hasEntries = Object.keys(overlay).length > 0;
  if (!hasEntries) return [...rows];
  return rows.map((row) => {
    if (row.isRepaired || row.lastCorrection) {
      return row.isRepaired ? row : { ...row, isRepaired: true };
    }
    const meta = overlay[row.id];
    if (!meta) return row;
    return {
      ...row,
      isRepaired: true,
      lastCorrection: meta,
    };
  });
}
